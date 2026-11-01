/**
 * Payment Terms Foundation (Phase 18.1a)
 * Shared contracts and calculation logic for customer/vendor payment terms.
 */

export type PaymentTermValueType = 'PERCENT' | 'FIXED' | 'BALANCE';

export interface PaymentTermLineDto {
  id: string;
  paymentTermId?: string;
  valueType: PaymentTermValueType;
  value: string; // Decimal string e.g. "50.00"
  days: number;
  endOfMonth: boolean;
  sequence: number;
}

export interface PaymentTermDto {
  id: string;
  companyId: string;
  name: string;
  note: string | null;
  sequence: number;
  isActive: boolean;
  lines: PaymentTermLineDto[];
  createdAt: string;
  updatedAt: string;
}

export interface CreatePaymentTermLineDto {
  valueType: PaymentTermValueType;
  value: number | string;
  days: number;
  endOfMonth?: boolean;
  sequence?: number;
}

export interface CreatePaymentTermDto {
  name: string;
  note?: string | null;
  sequence?: number;
  isActive?: boolean;
  lines: CreatePaymentTermLineDto[];
}

export interface UpdatePaymentTermDto extends Partial<CreatePaymentTermDto> {}

export interface PaymentScheduleItem {
  sequence: number;
  dueDate: string; // ISO YYYY-MM-DD
  amount: number;
  percentage: number;
  lineValueType: PaymentTermValueType;
}

/**
 * Computes an array of payment due dates and amounts based on payment term lines.
 */
export function computePaymentSchedule(
  term: { lines: Array<{ valueType: PaymentTermValueType; value: number | string; days: number; endOfMonth: boolean; sequence: number }> },
  totalAmount: number,
  invoiceDate: Date | string,
): PaymentScheduleItem[] {
  if (!term.lines || term.lines.length === 0 || totalAmount <= 0) {
    const baseDate = new Date(invoiceDate);
    const dateStr = isNaN(baseDate.getTime()) ? new Date().toISOString().split('T')[0]! : baseDate.toISOString().split('T')[0]!;
    return [
      {
        sequence: 1,
        dueDate: dateStr,
        amount: Math.round(totalAmount * 100) / 100,
        percentage: 100,
        lineValueType: 'BALANCE',
      },
    ];
  }

  const sortedLines = [...term.lines].sort((a, b) => a.sequence - b.sequence);
  const schedule: PaymentScheduleItem[] = [];
  let remainingAmount = Math.round(totalAmount * 100) / 100;

  for (let i = 0; i < sortedLines.length; i++) {
    const line = sortedLines[i]!;
    const lineVal = typeof line.value === 'string' ? parseFloat(line.value) : line.value;

    // Calculate due date
    const d = new Date(invoiceDate);
    if (isNaN(d.getTime())) {
      d.setTime(Date.now());
    }
    d.setDate(d.getDate() + (line.days || 0));
    if (line.endOfMonth) {
      // Go to last day of the resulting month
      d.setFullYear(d.getFullYear(), d.getMonth() + 1, 0);
    }
    const dueDateStr = d.toISOString().split('T')[0]!;

    let amount = 0;
    let percentage = 0;

    if (line.valueType === 'PERCENT') {
      percentage = lineVal;
      amount = Math.round((totalAmount * (lineVal / 100)) * 100) / 100;
      if (amount > remainingAmount) amount = remainingAmount;
    } else if (line.valueType === 'FIXED') {
      amount = Math.min(Math.round(lineVal * 100) / 100, remainingAmount);
      percentage = totalAmount > 0 ? Math.round((amount / totalAmount) * 10000) / 100 : 0;
    } else {
      // BALANCE
      amount = remainingAmount;
      percentage = totalAmount > 0 ? Math.round((remainingAmount / totalAmount) * 10000) / 100 : 100;
    }

    // On the last line, ensure exact balancing
    if (i === sortedLines.length - 1) {
      amount = remainingAmount;
      percentage = totalAmount > 0 ? Math.round((amount / totalAmount) * 10000) / 100 : 100;
    }

    remainingAmount = Math.round((remainingAmount - amount) * 100) / 100;

    schedule.push({
      sequence: line.sequence || i + 1,
      dueDate: dueDateStr,
      amount,
      percentage,
      lineValueType: line.valueType,
    });
  }

  return schedule;
}
