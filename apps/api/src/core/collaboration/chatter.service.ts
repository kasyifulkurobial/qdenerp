import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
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
      include: {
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

    const created = await this.prisma.chatterMessage.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType: dto.documentType,
        documentId: dto.documentId,
        messageType: dto.messageType || 'NOTE',
        body: dto.body.trim(),
        trackingData: (dto.trackingData as any) ?? undefined,
        authorId: actor.userId,
      },
      include: {
        author: { select: { id: true, fullName: true, email: true } },
      },
    });

    // Link attachments if provided
    if (dto.attachmentIds && dto.attachmentIds.length > 0) {
      await this.prisma.chatterAttachment.updateMany({
        where: {
          id: { in: dto.attachmentIds },
          tenantId: actor.tenantId,
          companyId: actor.companyId,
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
      trackingData: (created.trackingData as any) ?? null,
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

    const created = await this.prisma.chatterAttachment.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType: dto.documentType,
        documentId: dto.documentId,
        messageId: dto.messageId || null,
        fileName: dto.fileName.trim(),
        fileSize: dto.fileSize || 0,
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

    await this.prisma.chatterAttachment.delete({ where: { id } });
    return { success: true };
  }
}
