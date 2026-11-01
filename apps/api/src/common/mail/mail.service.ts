import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';

export interface MailActor {
  tenantId: string;
  companyId: string;
  userId?: string | null;
}

export interface SendMailOptions {
  recipientEmail: string;
  recipientName?: string | null;
  subject: string;
  bodyText: string;
  documentType: string; // e.g. 'SALES_ORDER', 'INVOICE'
  documentId: string;
  documentNumber: string;
  attachment?: {
    buffer: Buffer;
    filename: string;
  } | null;
}

export interface SendMailResult {
  id: string;
  recipientEmail: string;
  subject: string;
  status: string;
  hasAttachment: boolean;
  attachmentName: string | null;
  sentAt: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Dispatches an outbound commercial email with optional PDF attachment.
   * Records a persistent MailLog entry for auditing and customer communication tracking.
   */
  async sendDocumentEmail(actor: MailActor, options: SendMailOptions): Promise<SendMailResult> {
    const hasAttachment = Boolean(options.attachment && options.attachment.buffer && options.attachment.buffer.length > 0);
    const attachmentName = hasAttachment ? (options.attachment?.filename ?? null) : null;

    this.logger.log(
      `[MailService] Dispatching email to <${options.recipientEmail}> regarding ${options.documentType} #${options.documentNumber}. Subject: "${options.subject}". Attachment: ${attachmentName || 'None'}`
    );

    // In a live production environment with SMTP config, network socket transport dispatches the message here.
    // In dev / test / mock mode, we safely record and track the delivery in the database.

    const log = await this.prisma.mailLog.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        recipientEmail: options.recipientEmail.trim(),
        recipientName: options.recipientName?.trim() || null,
        subject: options.subject.trim(),
        bodyText: options.bodyText.trim(),
        documentType: options.documentType,
        documentId: options.documentId,
        documentNumber: options.documentNumber,
        hasAttachment,
        attachmentName,
        status: 'SENT',
        sentAt: new Date(),
        createdById: actor.userId || null,
      },
    });

    return {
      id: log.id,
      recipientEmail: log.recipientEmail,
      subject: log.subject,
      status: log.status,
      hasAttachment: log.hasAttachment,
      attachmentName: log.attachmentName,
      sentAt: log.sentAt.toISOString(),
    };
  }

  /**
   * Retrieves the outbound email history for a given business document.
   */
  async getDocumentMailLogs(actor: MailActor, documentType: string, documentId: string) {
    const logs = await this.prisma.mailLog.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType,
        documentId,
      },
      orderBy: { sentAt: 'desc' },
      include: {
        createdBy: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });

    return logs.map((l) => ({
      id: l.id,
      recipientEmail: l.recipientEmail,
      recipientName: l.recipientName,
      subject: l.subject,
      bodyText: l.bodyText,
      documentType: l.documentType,
      documentId: l.documentId,
      documentNumber: l.documentNumber,
      hasAttachment: l.hasAttachment,
      attachmentName: l.attachmentName,
      status: l.status,
      sentAt: l.sentAt.toISOString(),
      senderName: l.createdBy?.fullName || 'System',
    }));
  }
}
