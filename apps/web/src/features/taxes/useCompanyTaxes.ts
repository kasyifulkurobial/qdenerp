import { ref } from 'vue';
import {
  computeTaxedLine,
  sumLineAmounts,
  type DocumentAmounts,
  type TaxCodeDto,
  type TaxScope,
  type WithholdingTaxCodeDto,
} from '@nusa-erp/core-manifest';
import { useAuthStore } from '@/stores/auth';
import { companiesApi } from '@/features/companies/companies.service';
import { taxesApi } from './taxes.service';

/**
 * Tax codes a document of the active company may use. Only PKP companies charge or credit PPN, so a non-PKP company gets
 * no VAT codes and the forms hide their VAT column. Withholding taxes (PPh 23/4(2)/21/22) are available to all companies.
 */
export function useCompanyTaxes() {
  const auth = useAuthStore();
  const isPkp = ref(false);
  const codes = ref<TaxCodeDto[]>([]);
  const withholdingCodes = ref<WithholdingTaxCodeDto[]>([]);

  /** `scope`: SALE for customer documents, PURCHASE for vendor documents. */
  async function load(scope: TaxScope) {
    const companyId = auth.activeCompanyId;
    if (!companyId) return;
    const [company, wht] = await Promise.all([
      companiesApi.get(companyId),
      taxesApi.listWithholding({ scope, includeInactive: true }),
    ]);
    isPkp.value = company.isPkp;
    codes.value = company.isPkp ? await taxesApi.list({ scope, includeInactive: true }) : [];
    withholdingCodes.value = wht;
  }

  /** Active codes, plus the given ids even if archived (documents keep their code). */
  function optionsFor(keepIds: Array<string | null> = []) {
    return codes.value.filter((c) => c.isActive || keepIds.includes(c.id));
  }

  /** Active withholding codes, plus the given ids even if archived. */
  function withholdingOptionsFor(keepIds: Array<string | null> = []) {
    return withholdingCodes.value.filter((c) => c.isActive || keepIds.includes(c.id));
  }

  /** Document totals as the server will compute them (subtotal, discount, untaxed, PPN, PPh, total). */
  function previewTotals(
    lines: Array<{
      quantity: number | null;
      unitPrice: number | null;
      discountPercent: number | null;
      taxCodeId?: string | null;
      withholdingTaxCodeId?: string | null;
    }>,
  ): DocumentAmounts {
    const byId = new Map(codes.value.map((c) => [c.id, c]));
    const whtById = new Map(withholdingCodes.value.map((c) => [c.id, c]));
    return sumLineAmounts(
      lines.map((l) =>
        computeTaxedLine({
          quantity: Number(l.quantity) || 0,
          unitPrice: Number(l.unitPrice) || 0,
          discountPercent: Math.min(100, Math.max(0, Number(l.discountPercent) || 0)),
          tax: (l.taxCodeId && byId.get(l.taxCodeId)) || null,
          withholdingTax: (l.withholdingTaxCodeId && whtById.get(l.withholdingTaxCodeId)) || null,
        }),
      ),
    );
  }

  return { isPkp, codes, withholdingCodes, load, optionsFor, withholdingOptionsFor, previewTotals };
}
