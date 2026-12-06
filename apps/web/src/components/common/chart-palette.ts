/** Categorical chart colours (azure-led, same set as the sales reports). Shared by ErpChart and report legends. */
export const CHART_PALETTE = ['#1664C0', '#B45F06', '#1B7048', '#0E7C86', '#A8385F', '#5B6985', '#6FA3E6', '#8A5A00'];

export function chartColor(index: number): string {
  return CHART_PALETTE[index % CHART_PALETTE.length] ?? '#1664C0';
}
