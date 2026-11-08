/** Sort keys of the sales order / quotation lists -> database column (the screens send `customerName`). */
export const SALES_SORT: Record<string, string> = {
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  documentNumber: 'documentNumber',
  customerName: 'customerNameSnapshot',
  quotationDate: 'quotationDate',
  confirmedAt: 'confirmedAt',
  deliveryDate: 'deliveryDate',
  totalAmount: 'totalAmount',
  status: 'status',
};
