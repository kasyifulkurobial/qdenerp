import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../../common/mail/mail.service';
import { ActivitiesService, CollaborationActor } from './activities.service';
import { assertDocumentAccess } from './collaboration-access';
import type {
  ChatterMessageDto,
  CreateChatterMessageDto,
  ChatterAttachmentDto,
  CreateChatterAttachmentDto,
  DocumentChatterFeedDto,
  TrackingChangeItem,
} from '@nusa-erp/core-manifest';

/** Most rows of one kind a document feed returns */
const FEED_LIMIT = 200;
/** Most files one document keeps, and the largest stored file (the base64 text of a data URI) */
const MAX_ATTACHMENTS_PER_DOCUMENT = 100;
const MAX_FILE_DATA_LENGTH = 7_000_000;
const DATA_URI = /^data:[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*(;[a-z0-9-]+=[^;,]+)*;base64,[A-Za-z0-9+/]*={0,2}$/i;

@Injectable()
export class ChatterService {
  private readonly logger = new Logger(ChatterService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly activitiesService: ActivitiesService,
  ) {}

  // -------------------------------------------------------------
  // CHATTER FEED (AGGREGATED TIMELINE)
  // -------------------------------------------------------------

  async getDocumentFeed(
    actor: CollaborationActor,
    documentType: string,
    documentId: string,
  ): Promise<DocumentChatterFeedDto> {
    if (!documentType || !documentId) {
      throw new BadRequestException('documentType and documentId are required');
    }
    assertDocumentAccess(actor, documentType);

    // 1. Fetch pending & completed activities for this document
    const activities = await this.activitiesService.listActivities(actor, {
      documentType,
      documentId,
    });

    // 2. Fetch chatter messages (notes, messages, tracking changes)
    const rawMessages = await this.prisma.chatterMessage.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType,
        documentId,
      },
      orderBy: { createdAt: 'desc' },
      take: FEED_LIMIT,
      include: {
        author: { select: { id: true, fullName: true, email: true } },
        attachments: {
          select: {
            id: true,
            fileName: true,
            fileSize: true,
            mimeType: true,
            createdAt: true,
            uploadedById: true,
            uploadedBy: { select: { fullName: true } },
          },
        },
      },
    });

    const messages: ChatterMessageDto[] = rawMessages.map((m) => {
      const authorName = m.author?.fullName || 'System';
      const authorInitials = authorName
        .split(/\s+/)
        .map((w) => w[0]?.toUpperCase())
        .slice(0, 2)
        .join('') || 'SY';

      return {
        id: m.id,
        companyId: m.companyId,
        documentType: m.documentType,
        documentId: m.documentId,
        messageType: m.messageType as any,
        body: m.body,
        trackingData: (m.trackingData as any) ?? null,
        authorId: m.authorId,
        authorName,
        authorInitials,
        attachments: m.attachments?.map((a) => ({
          id: a.id,
          companyId: m.companyId,
          documentType: m.documentType,
          documentId: m.documentId,
          messageId: m.id,
          fileName: a.fileName,
          fileSize: a.fileSize,
          mimeType: a.mimeType,
          uploadedById: a.uploadedById,
          uploadedByName: a.uploadedBy?.fullName || 'User',
          createdAt: a.createdAt.toISOString(),
        })),
        createdAt: m.createdAt.toISOString(),
      };
    });

    // 3. Fetch all document attachments
    const rawAttachments = await this.prisma.chatterAttachment.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType,
        documentId,
      },
      orderBy: { createdAt: 'desc' },
      take: FEED_LIMIT,
      // The listing carries the metadata only: the file itself (fileData) is read one at a time through getAttachment
      select: {
        id: true,
        companyId: true,
        documentType: true,
        documentId: true,
        messageId: true,
        fileName: true,
        fileSize: true,
        mimeType: true,
        uploadedById: true,
        createdAt: true,
        uploadedBy: { select: { fullName: true } },
      },
    });

    const attachments: ChatterAttachmentDto[] = rawAttachments.map((a) => ({
      id: a.id,
      companyId: a.companyId,
      documentType: a.documentType,
      documentId: a.documentId,
      messageId: a.messageId,
      fileName: a.fileName,
      fileSize: a.fileSize,
      mimeType: a.mimeType,
      uploadedById: a.uploadedById,
      uploadedByName: a.uploadedBy?.fullName || 'User',
      createdAt: a.createdAt.toISOString(),
    }));

    // 4. Fetch outbound mail history from MailLog
    const mailLogs = await this.mailService.getDocumentMailLogs(actor, documentType, documentId);

    return {
      documentType,
      documentId,
      activities,
      messages,
      attachments,
      mailLogs: mailLogs.map((ml) => ({
        id: ml.id,
        subject: ml.subject,
        recipientEmail: ml.recipientEmail,
        recipientName: ml.recipientName,
        sentAt: ml.sentAt,
        hasAttachment: ml.hasAttachment,
        attachmentName: ml.attachmentName,
      })),
    };
  }

  // -------------------------------------------------------------
  // CHATTER MESSAGES (LOG NOTES & DISCUSSIONS)
  // -------------------------------------------------------------

  async createMessage(actor: CollaborationActor, dto: CreateChatterMessageDto): Promise<ChatterMessageDto> {
    if (!dto.documentType || !dto.documentId) {
      throw new BadRequestException('documentType and documentId are required');
    }
    assertDocumentAccess(actor, dto.documentType);
    if (!dto.body?.trim()) {
      throw new BadRequestException('body is required');
    }
    // A request writes a note or a message. TRACKING rows (the audit trail of field changes) are written by the services only,
    // through trackChanges, so a client can neither forge one nor attach tracking data to its own note.
    const messageType = dto.messageType === 'MESSAGE' ? 'MESSAGE' : 'NOTE';
    const attachmentIds = Array.from(new Set((dto.attachmentIds ?? []).filter((v) => typeof v === 'string')));
    if (attachmentIds.length > 0) {
      // Only files of this very document that no message holds yet can be linked
      const own = await this.prisma.chatterAttachment.count({
        where: { id: { in: attachmentIds }, tenantId: actor.tenantId, companyId: actor.companyId, documentType: dto.documentType, documentId: dto.documentId, messageId: null },
      });
      if (own !== attachmentIds.length) throw new BadRequestException('An attachment does not belong to this document or is already linked to a message');
    }

    const created = await this.prisma.chatterMessage.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType: dto.documentType,
        documentId: dto.documentId,
        messageType,
        body: dto.body.trim(),
        authorId: actor.userId,
      },
      include: {
        author: { select: { id: true, fullName: true, email: true } },
      },
    });

    // Link attachments if provided
    if (attachmentIds.length > 0) {
      await this.prisma.chatterAttachment.updateMany({
        where: {
          id: { in: attachmentIds },
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          documentType: dto.documentType,
          documentId: dto.documentId,
          messageId: null,
        },
        data: { messageId: created.id },
      });
    }

    const authorName = created.author?.fullName || 'User';
    const authorInitials = authorName
      .split(/\s+/)
      .map((w) => w[0]?.toUpperCase())
      .slice(0, 2)
      .join('') || 'U';

    return {
      id: created.id,
      companyId: created.companyId,
      documentType: created.documentType,
      documentId: created.documentId,
      messageType: created.messageType as any,
      body: created.body,
      trackingData: null,
      authorId: created.authorId,
      authorName,
      authorInitials,
      createdAt: created.createdAt.toISOString(),
    };
  }

  // -------------------------------------------------------------
  // TRACKING CHANGES (SYSTEM AUDIT TRAIL)
  // -------------------------------------------------------------

  async trackChanges(
    actor: CollaborationActor,
    documentType: string,
    documentId: string,
    trackingItems: TrackingChangeItem[],
    summaryText?: string,
  ): Promise<ChatterMessageDto | null> {
    if (!trackingItems || trackingItems.length === 0) return null;

    const body = summaryText || 'Field changes recorded';
    const created = await this.prisma.chatterMessage.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType,
        documentId,
        messageType: 'TRACKING',
        body,
        trackingData: trackingItems as any,
        authorId: actor.userId,
      },
      include: {
        author: { select: { id: true, fullName: true, email: true } },
      },
    });

    const authorName = created.author?.fullName || 'System';
    return {
      id: created.id,
      companyId: created.companyId,
      documentType: created.documentType,
      documentId: created.documentId,
      messageType: 'TRACKING',
      body: created.body,
      trackingData: trackingItems,
      authorId: created.authorId,
      authorName,
      authorInitials: 'SY',
      createdAt: created.createdAt.toISOString(),
    };
  }

  // -------------------------------------------------------------
  // ATTACHMENTS
  // -------------------------------------------------------------

  async createAttachment(actor: CollaborationActor, dto: CreateChatterAttachmentDto): Promise<ChatterAttachmentDto> {
    if (!dto.documentType || !dto.documentId) {
      throw new BadRequestException('documentType and documentId are required');
    }
    assertDocumentAccess(actor, dto.documentType);
    if (!dto.fileName?.trim()) {
      throw new BadRequestException('fileName is required');
    }
    if (!dto.fileData) {
      throw new BadRequestException('fileData is required');
    }
    // The file is kept as a base64 data URI and the browser downloads it through that text: nothing else (a javascript: or http: URL)
    // may be stored, and the size is that of the stored text, not what the client says
    if (typeof dto.fileData !== 'string' || dto.fileData.length > MAX_FILE_DATA_LENGTH || !DATA_URI.test(dto.fileData)) {
      throw new BadRequestException('The file has to be a base64 data URI of at most about 5 MB');
    }
    const heldFiles = await this.prisma.chatterAttachment.count({ where: { tenantId: actor.tenantId, companyId: actor.companyId, documentType: dto.documentType, documentId: dto.documentId } });
    if (heldFiles >= MAX_ATTACHMENTS_PER_DOCUMENT) throw new BadRequestException(`A document keeps at most ${MAX_ATTACHMENTS_PER_DOCUMENT} files`);
    if (dto.messageId) {
      const message = await this.prisma.chatterMessage.count({ where: { id: dto.messageId, tenantId: actor.tenantId, companyId: actor.companyId, documentType: dto.documentType, documentId: dto.documentId } });
      if (!message) throw new BadRequestException('The message does not belong to this document');
    }

    const created = await this.prisma.chatterAttachment.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType: dto.documentType,
        documentId: dto.documentId,
        messageId: dto.messageId || null,
        fileName: dto.fileName.trim().slice(0, 255),
        fileSize: Math.max(0, Math.min(Math.floor(Number(dto.fileSize) || 0), MAX_FILE_DATA_LENGTH)),
        mimeType: dto.mimeType || 'application/octet-stream',
        fileData: dto.fileData,
        uploadedById: actor.userId,
      },
      include: {
        uploadedBy: { select: { fullName: true } },
      },
    });

    return {
      id: created.id,
      companyId: created.companyId,
      documentType: created.documentType,
      documentId: created.documentId,
      messageId: created.messageId,
      fileName: created.fileName,
      fileSize: created.fileSize,
      mimeType: created.mimeType,
      uploadedById: created.uploadedById,
      uploadedByName: created.uploadedBy?.fullName || 'User',
      createdAt: created.createdAt.toISOString(),
    };
  }

  async getAttachment(actor: CollaborationActor, id: string): Promise<ChatterAttachmentDto & { fileData: string }> {
    const a = await this.prisma.chatterAttachment.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { uploadedBy: { select: { fullName: true } } },
    });
    if (!a) throw new NotFoundException(`Attachment ${id} not found`);
    assertDocumentAccess(actor, a.documentType);

    return {
      id: a.id,
      companyId: a.companyId,
      documentType: a.documentType,
      documentId: a.documentId,
      messageId: a.messageId,
      fileName: a.fileName,
      fileSize: a.fileSize,
      mimeType: a.mimeType,
      fileData: a.fileData,
      uploadedById: a.uploadedById,
      uploadedByName: a.uploadedBy?.fullName || 'User',
      createdAt: a.createdAt.toISOString(),
    };
  }

  async deleteAttachment(actor: CollaborationActor, id: string): Promise<{ success: boolean }> {
    const existing = await this.prisma.chatterAttachment.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
    });
    if (!existing) throw new NotFoundException(`Attachment ${id} not found`);
    assertDocumentAccess(actor, existing.documentType);
    // A file is removed by who uploaded it or by a system administrator, not by anyone who can merely read the document
    if (actor.permissions && !actor.isSystemAdmin && existing.uploadedById !== actor.userId) {
      throw new ForbiddenException('Only the person who uploaded a file or a system administrator can delete it');
    }

    await this.prisma.chatterAttachment.delete({ where: { id } });
    return { success: true };
  }
}
