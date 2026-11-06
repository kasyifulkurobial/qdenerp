/**
 * Sales Subscriptions & Recurring Billing Types & DTO Contracts (Odoo 19 sale_subscription Parity)
 * Shared between NestJS backend and Vue 3 frontend.
 */

export type BillingPeriodUnit = 'WEEK' | 'MONTH' | 'YEAR';

export type SubscriptionState = 'DRAFT' | 'IN_PROGRESS' | 'PAUSED' | 'CLOSED' | 'RENEWED';

export interface SubscriptionPlanDto {
  id: string;
  companyId: string;
  name: string;
  billingPeriodValue: number;
  billingPeriodUnit: BillingPeriodUnit;
  autoCloseLimit: number;
  sequence: number;
  isActive: boolean;
  subscriptionsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSubscriptionPlanPayload {
  name: string;
  billingPeriodValue?: number;
  billingPeriodUnit?: BillingPeriodUnit;
  autoCloseLimit?: number;
  sequence?: number;
  isActive?: boolean;
}

export interface UpdateSubscriptionPlanPayload {
  name?: string;
  billingPeriodValue?: number;
  billingPeriodUnit?: BillingPeriodUnit;
  autoCloseLimit?: number;
  sequence?: number;
  isActive?: boolean;
}

export interface SubscriptionCloseReasonDto {
  id: string;
  companyId: string;
  name: string;
  sequence: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSubscriptionCloseReasonPayload {
  name: string;
  sequence?: number;
  isActive?: boolean;
}

export interface UpdateSubscriptionCloseReasonPayload {
  name?: string;
  sequence?: number;
  isActive?: boolean;
}

export interface SubscriptionListItemDto {
  id: string;
  documentNumber: string;
  customerId: string;
  customerName: string;
  planId: string | null;
  planName: string | null;
  billingPeriodValue: number;
  billingPeriodUnit: BillingPeriodUnit;
  subscriptionState: SubscriptionState;
  subscriptionStartDate: string | null;
  nextInvoiceDate: string | null;
  subscriptionEndDate: string | null;
  recurringMonthly: string; // MRR in IDR e.g. "1500000.00"
  totalAmount: string; // Contract amount per cycle
  currencyCode: string;
  salespersonName?: string | null;
  invoicesCount: number;
  createdAt: string;
}

export interface SubscriptionSummaryKpiDto {
  activeSubscriptionsCount: number;
  totalMrr: string; // IDR Monthly Recurring Revenue e.g. "45000000.00"
  totalArr: string; // IDR Annual Run Rate e.g. "540000000.00"
  churnedSubscriptionsCount: number;
  pausedSubscriptionsCount: number;
}

export interface ProcessRecurringInvoicesResultDto {
  processedCount: number;
  generatedInvoiceIds: string[];
  skippedCount: number;
}

/**
 * Calculates Monthly Recurring Revenue (MRR) normalized to 1 month.
 */
export function calculateMrr(amount: number, billingPeriodValue: number, billingPeriodUnit: BillingPeriodUnit): number {
  if (!amount || amount <= 0 || !billingPeriodValue || billingPeriodValue <= 0) return 0;
  switch (billingPeriodUnit) {
    case 'WEEK':
      // 52 weeks / 12 months = 4.333333 weeks per month
      return Math.round((amount / billingPeriodValue) * (52 / 12));
    case 'MONTH':
      return Math.round(amount / billingPeriodValue);
    case 'YEAR':
      return Math.round(amount / (billingPeriodValue * 12));
    default:
      return Math.round(amount);
  }
}

/**
 * Computes next recurring invoice date from a given base date.
 */
export function computeNextInvoiceDate(fromDate: Date, value: number, unit: BillingPeriodUnit): Date {
  const d = new Date(fromDate);
  if (unit === 'WEEK') {
    d.setDate(d.getDate() + value * 7);
  } else if (unit === 'MONTH') {
    d.setMonth(d.getMonth() + value);
  } else if (unit === 'YEAR') {
    d.setFullYear(d.getFullYear() + value);
  }
  return d;
}

