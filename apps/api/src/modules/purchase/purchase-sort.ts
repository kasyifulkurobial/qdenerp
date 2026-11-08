/** Sort keys of the purchase order list -> database column (the screen sends `vendorName`). */
export const PURCHASE_SORT: Record<string, string> = {
  orderDate: 'orderDate',
  createdAt: 'createdAt',
  documentNumber: 'documentNumber',
  vendorName: 'vendorNameSnapshot',
  expectedArrivalDate: 'expectedArrivalDate',
  totalAmount: 'totalAmount',
  status: 'status',
};
