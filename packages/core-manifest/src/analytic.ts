/** Analytic accounting and customer follow-ups (Phase 18.8). */

/** { analyticAccountId: percent }; the percentages of one plan add up to at most 100 */
export type AnalyticDistribution = Record<string, number>;

export interface AnalyticPlanDto {
  id: string;
  name: string;
  isActive: boolean;
  accountCount: number;
}

export interface AnalyticAccountDto {
  id: string;
  planId: string;
  planName: string;
  code: string | null;
  name: string;
  partnerId: string | null;
  partnerName: string | null;
  isActive: boolean;
  /** Sum of analytic lines: income minus expense */
  balance: number;
}

export interface AnalyticAccountPayload {
  planId: string;
  code?: string | null;
  name: string;
  partnerId?: string | null;
  isActive?: boolean;
}

export interface AnalyticPlanPayload {
  name: string;
  isActive?: boolean;
}

export interface AnalyticReportRowDto {
  accountId: string;
  accountName: string;
  accountCode: string | null;
  planId: string;
  planName: string;
  income: number;
  expense: number;
  /** income minus expense */
  balance: number;
}

/** Profit and loss per analytic account (Odoo "Analytic Items" grouped): income, expense, balance */
export interface AnalyticReportDto {
  startDate: string | null;
  endDate: string | null;
  planId: string | null;
  rows: AnalyticReportRowDto[];
  totals: { income: number; expense: number; balance: number };
}

export interface DunningLevelDto {
  id: string;
  sequence: number;
  name: string;
  delayDays: number;
  subject: string;
  body: string;
  isActive: boolean;
}

export interface DunningLevelPayload {
  name: string;
  delayDays: number;
  subject: string;
  body: string;
  isActive?: boolean;
}

export interface FollowUpInvoiceDto {
  id: string;
  documentNumber: string;
  dueDate: string;
  daysOverdue: number;
  amountDue: number;
}

export interface FollowUpPartnerDto {
  partnerId: string;
  partnerName: string;
  email: string | null;
  overdueAmount: number;
  oldestDaysOverdue: number;
  invoiceCount: number;
  /** Level the customer reached by the oldest overdue invoice; null when nothing is old enough yet */
  suggestedLevel: { id: string; name: string; sequence: number } | null;
  lastReminder: { levelName: string; sentAt: string } | null;
  invoices: FollowUpInvoiceDto[];
}

export interface SendFollowUpPayload {
  /** Send a level again although it was already sent to this customer in the last 7 days */
  sendAgain?: boolean;
  /** Defaults to the suggested level */
  levelId?: string;
  /** Record the reminder without sending an email */
  recordOnly?: boolean;
}

export interface FollowUpLogDto {
  id: string;
  partnerId: string;
  partnerName: string;
  levelName: string;
  overdueAmount: number;
  invoiceCount: number;
  invoiceNumbers: string;
  channel: 'EMAIL' | 'MANUAL';
  recipientEmail: string | null;
  sentAt: string;
}
