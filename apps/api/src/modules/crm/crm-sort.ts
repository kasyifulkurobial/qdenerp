/** Sort keys of the lead / opportunity lists -> database column. */
export const CRM_SORT: Record<string, string> = {
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  title: 'title',
  contactName: 'contactName',
  expectedRevenue: 'expectedRevenue',
  probability: 'probability',
  priority: 'priorityStars',
  expectedClosingDate: 'expectedClosingDate',
};
