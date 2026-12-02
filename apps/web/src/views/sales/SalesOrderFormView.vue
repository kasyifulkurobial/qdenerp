<script setup lang="ts">
import { useAnalyticAccounts } from '@/composables/useAnalyticAccounts';
import { useTabBack } from '@/composables/useTabNavigation';
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSalesStore } from '@/stores/sales';
import { useContactsStore } from '@/stores/contacts';
import { useProductsStore } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import { contactsApiService } from '@/features/contacts/contacts.service';
import { useCrmStore } from '@/stores/crm';
import { useWorkspaceStore } from '@/stores/workspace';
import SalesOrderLines, { type EditableOrderLine } from './SalesOrderLines.vue';
import { useCompanyTaxes } from '@/features/taxes/useCompanyTaxes';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { commercialApi } from '@/features/commercial/api';
import { paymentTermsApi } from '@/features/invoicing/payment-terms.api';
import { retailApi } from '@/features/retail/retail.service';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { salesApiService } from '@/features/sales/api/sales.service';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import type { ContactInvoicingSummaryDto } from '@nusa-erp/core-manifest';
import type {
  SalesTeamDto,
  TagDto,
  PaymentTermDto,
  PriceListDto,
  WarehouseDto,
  UtmCampaignDto,
  UtmMediumDto,
  UtmSourceDto,
  QuotationTemplateDto,
  CreateSalesOrderInput,
  UpdateSalesOrderInput,
  SubscriptionPlanDto,
} from '@nusa-erp/core-manifest';

const route = useRoute();
const router = useRouter();
const salesStore = useSalesStore();
const contactsStore = useContactsStore();
const productsStore = useProductsStore();
const authStore = useAuthStore();
const crmStore = useCrmStore();
const workspaceStore = useWorkspaceStore();

const isEditMode = computed(() => !!route.params.id);
const orderId = computed(() => route.params.id as string);

// Active Tab
const activeTab = ref<'lines' | 'other' | 'notes'>('lines');

// Form state - Header
const customerId = ref<string>('');
const opportunityId = ref<string | null>(null);
const quotationDate = ref<string>(new Date().toISOString().substring(0, 10));
const expirationDate = ref<string>(
  new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().substring(0, 10),
);
const currencyCode = ref<string>('IDR');
const priceListId = ref<string | null>(null);
const templateId = ref<string | null>(null);
const quotationTemplates = ref<QuotationTemplateDto[]>([]);
// Form state - Subscription (Odoo 19 sale_subscription)
const isSubscription = ref(false);
const subscriptionPlanId = ref<string | null>(null);
const subscriptionPlans = ref<SubscriptionPlanDto[]>([]);


// Form state - Other Info
const salespersonId = ref<string | null>(null);
const teamId = ref<string | null>(null);
const customerReference = ref<string>('');
const tagIds = ref<string[]>([]);
const paymentTermId = ref<string | null>(null);
const warehouseId = ref<string | null>(null);
const deliveryDate = ref<string>('');
const invoiceAddressSnapshot = ref<string>('');
const deliveryAddressSnapshot = ref<string>('');
const sourceDocument = ref<string>('');
const utmCampaignId = ref<string | null>(null);
const utmMediumId = ref<string | null>(null);
const utmSourceId = ref<string | null>(null);

// Form state - Notes & Terms
const notes = ref<string>('');
const termsAndConditions = ref<string>(
  'Payment is due within 30 days of the document date. Purchased goods with a manufacturing defect can be exchanged within 7 days.',
);

// Form state - Lines
const lines = ref<EditableOrderLine[]>([]);
const companyTaxes = useCompanyTaxes();
const analytic = useAnalyticAccounts();

// Commercial & System metadata
const companyUsers = ref<Array<{ id: string; fullName: string }>>([]);
const salesTeams = ref<SalesTeamDto[]>([]);
const availableTags = ref<TagDto[]>([]);
const paymentTerms = ref<PaymentTermDto[]>([]);
const priceLists = ref<PriceListDto[]>([]);
const warehouses = ref<WarehouseDto[]>([]);
const campaigns = ref<UtmCampaignDto[]>([]);
const mediums = ref<UtmMediumDto[]>([]);
const utmSources = ref<UtmSourceDto[]>([]);

const formError = ref<string | null>(null);
const isSubmitting = ref(false);
const isLoadingOrder = ref(false);
const isHydratingOrder = ref(false);
const documentNumber = ref('');
/** Version of the document as loaded: sent back on save so an edit made on an older copy is refused */
const loadedVersion = ref<number | null>(null);
// A confirmed order can still be edited (lines, notes); the customer, currency, price list, payment term and warehouse are fixed
const loadedStatus = ref<string | null>(null);
const isConfirmedOrder = computed(() => loadedStatus.value === 'CONFIRMED');
const isDirty = ref(false);
const isDiscardConfirmOpen = ref(false);
// Menu, tab and route changes ask before unsaved changes are lost
const leaveGuard = useLeaveGuard(isDirty, isDiscardConfirmOpen);

onMounted(async () => {
  isLoadingOrder.value = isEditMode.value;
  await Promise.all([companyTaxes.load('SALE'), analytic.load()]);

  // 1. Fetch contacts
  if (contactsStore.contacts.length === 0) {
    await contactsStore.fetchContacts({ isActive: true, limit: 100 });
  }

  // 2. Fetch CRM opportunities if available
  try {
    if (crmStore.opportunities.length === 0) {
      await crmStore.fetchOpportunities({ limit: 100 });
    }
  } catch {
    // CRM might be inactive or restricted - that's optional
  }

  // 3. Load commercial dropdown metadata in parallel
  const [usersRes, teamsRes, tagsRes, termsRes, pricesRes, whRes, campRes, medRes, srcRes] =
    await Promise.allSettled([
      commercialApi.getCompanyUsers(),
      commercialApi.listSalesTeams(),
      commercialApi.listTags(),
      paymentTermsApi.list(),
      retailApi.getPriceLists(),
      inventoryApi.getWarehouses(),
      commercialApi.listCampaigns(),
      commercialApi.listMediums(),
      commercialApi.listSources(),
    ]);

  if (usersRes.status === 'fulfilled') companyUsers.value = usersRes.value;
  if (teamsRes.status === 'fulfilled') salesTeams.value = teamsRes.value;
  if (tagsRes.status === 'fulfilled') availableTags.value = tagsRes.value;
  if (termsRes.status === 'fulfilled') paymentTerms.value = termsRes.value;
  if (pricesRes.status === 'fulfilled') priceLists.value = pricesRes.value;
  if (whRes.status === 'fulfilled') warehouses.value = whRes.value;
  if (campRes.status === 'fulfilled') campaigns.value = campRes.value;
  if (medRes.status === 'fulfilled') mediums.value = medRes.value;
  if (srcRes.status === 'fulfilled') utmSources.value = srcRes.value;

  try {
    const tpls = await salesApiService.getQuotationTemplates();
    quotationTemplates.value = tpls.filter((t: any) => t.isActive);
  } catch {
    // Quotation templates optional
  }

  try {
    const plans = await salesApiService.getSubscriptionPlans();
    subscriptionPlans.value = plans.filter((p) => p.isActive);
  } catch (err) {
    console.error('Failed to load subscription plans:', err);
  }

  // 4. If edit mode, load existing order
  if (isEditMode.value) {
    isHydratingOrder.value = true;
    try {
      const existing = await salesStore.fetchOrderById(orderId.value);
      if (existing) {
        documentNumber.value = existing.documentNumber;
        loadedVersion.value = existing.version;
        loadedStatus.value = existing.status;
        customerId.value = existing.customerId;
        currentCustomer.value = { id: existing.customerId, name: existing.customerName };
        opportunityId.value = existing.opportunityId || null;
        quotationDate.value = existing.quotationDate ? existing.quotationDate.substring(0, 10) : '';
        expirationDate.value = existing.expirationDate ? existing.expirationDate.substring(0, 10) : '';
        currencyCode.value = existing.currencyCode || 'IDR';
        priceListId.value = existing.priceListId || null;
        templateId.value = (existing as any).templateId || null;
        isSubscription.value = Boolean(existing.isSubscription);
        subscriptionPlanId.value = existing.subscriptionPlanId || null;

        salespersonId.value = existing.salespersonId || null;
        teamId.value = existing.teamId || null;
        customerReference.value = existing.customerReference || '';
        tagIds.value = existing.tags ? existing.tags.map((t) => t.id) : [];
        paymentTermId.value = existing.paymentTermId || null;
        warehouseId.value = existing.warehouseId || null;
        deliveryDate.value = existing.deliveryDate ? existing.deliveryDate.substring(0, 10) : '';
        invoiceAddressSnapshot.value = existing.invoiceAddressSnapshot || '';
        deliveryAddressSnapshot.value = existing.deliveryAddressSnapshot || '';
        sourceDocument.value = existing.sourceDocument || '';
        utmCampaignId.value = existing.utmCampaignId || null;
        utmMediumId.value = existing.utmMediumId || null;
        utmSourceId.value = existing.utmSourceId || null;

        notes.value = existing.notes || '';
        termsAndConditions.value = existing.termsAndConditions || '';
        lines.value = existing.lines.map((l) => ({
          id: l.id,
          lineType: l.lineType || 'PRODUCT',
          isOptional: Boolean(l.isOptional),
          productId: l.productId,
          productNameSnapshot: l.productNameSnapshot,
          productSkuSnapshot: l.productSkuSnapshot,
          description: l.description || l.productNameSnapshot || '',
          quantity: Number(l.quantity),
          uomId: l.uomId || '',
          uomNameSnapshot: l.uomNameSnapshot,
          unitPrice: Number(l.unitPrice),
          discountPercent: Number(l.discountPercent),
          costPrice: l.costPrice !== undefined && l.costPrice !== null ? Number(l.costPrice) : undefined,
          taxCodeId: l.taxCodeId,
          analyticDistribution: l.analyticDistribution ?? null,
        }));
      }
    } catch (err: any) {
      formError.value = err.message || 'The order could not be loaded for editing.';
    } finally {
      isLoadingOrder.value = false;
      setTimeout(() => {
        isHydratingOrder.value = false;
        isDirty.value = false;
      }, 50);
    }
  } else {
    // "New quotation" from a CRM opportunity: customer and opportunity come preset
    const q = route.query;
    if (typeof q.opportunityId === 'string') opportunityId.value = q.opportunityId;
    if (q.subscription === 'true' || q.isSubscription === 'true') isSubscription.value = true;
    if (typeof q.planId === 'string') subscriptionPlanId.value = q.planId;
    if (typeof q.customerId === 'string') {
      customerId.value = q.customerId;
      if (typeof q.customerName === 'string') currentCustomer.value = { id: q.customerId, name: q.customerName };
    } else if (typeof q.customerName === 'string' && q.customerName.trim()) {
      // The opportunity names its customer without a linked contact: use the contact with that exact name
      await matchCustomerByName(q.customerName.trim());
    }
    // Seed one empty line for convenience
    lines.value = [
      {
        lineType: 'PRODUCT',
        isOptional: false,
        productId: null,
        description: '',
        quantity: 1,
        uomId: '',
        unitPrice: 0,
        discountPercent: 0,
      },
    ];
  }
  setTimeout(() => (isDirty.value = false));
});

/** Customer named on the CRM opportunity but not linked to a contact; offered as a new customer when no contact matches. */
const unmatchedCustomer = ref<string | null>(null);
const creatingCustomer = ref(false);

function pickContactAddress(
  addresses: Array<{
    type?: string;
    isPrimary?: boolean;
    street?: string | null;
    street2?: string | null;
    city?: string | null;
    province?: string | null;
    postalCode?: string | null;
  }>,
  kind: 'INVOICE' | 'DELIVERY',
): string {
  const typed = addresses.find((a) => a.type === kind);
  const contact =
    addresses.find((a) => a.type === 'CONTACT' && a.isPrimary) ||
    addresses.find((a) => a.type === 'CONTACT');
  const primary = addresses.find((a) => a.isPrimary);
  const chosen = typed || contact || primary || addresses[0];
  if (!chosen) return '';
  return [
    chosen.street,
    chosen.street2,
    [chosen.city, chosen.postalCode].filter(Boolean).join(' '),
    chosen.province,
  ]
    .filter(Boolean)
    .join('\n');
}

// Auto-fill typed INVOICE/DELIVERY addresses & check credit limit when customer is selected or changed
const customerCreditSummary = ref<ContactInvoicingSummaryDto | null>(null);
watch(
  customerId,
  async (newId, oldId) => {
    unmatchedCustomer.value = null;
    customerCreditSummary.value = null;
    if (!newId) return;
    try {
      customerCreditSummary.value = await invoicingApi.getContactSummary(newId);
    } catch {
      customerCreditSummary.value = null;
    }
    // Skip overwriting saved snapshots during initial edit hydration; refresh whenever customer is chosen/changed
    const isInitialEditLoad = isHydratingOrder.value || (isEditMode.value && !oldId);
    if (!isInitialEditLoad) {
      try {
        const detail = await contactsApiService.getContactById(newId);
        const addrs = detail?.addresses ?? [];
        invoiceAddressSnapshot.value = pickContactAddress(addrs, 'INVOICE');
        deliveryAddressSnapshot.value = pickContactAddress(addrs, 'DELIVERY');
      } catch {
        // Non-blocking
      }
    }
  },
  { immediate: true },
);

watch(
  [
    customerId,
    opportunityId,
    quotationDate,
    expirationDate,
    priceListId,
    salespersonId,
    teamId,
    customerReference,
    tagIds,
    paymentTermId,
    warehouseId,
    deliveryDate,
    invoiceAddressSnapshot,
    deliveryAddressSnapshot,
    sourceDocument,
    utmCampaignId,
    utmMediumId,
    utmSourceId,
    notes,
    termsAndConditions,
    lines,
  ],
  () => {
    if (!isHydratingOrder.value && !isLoadingOrder.value) {
      isDirty.value = true;
    }
  },
  { deep: true },
);

// Dropdown item maps. The loaded contact page may not include the order's customer, so it is added from the order
const currentCustomer = ref<{ id: string; name: string } | null>(null);
const customerOptions = computed(() => {
  const options = contactsStore.contacts.map((c) => ({
    id: c.id,
    name: c.name,
    displayName: c.email ? `${c.name} (${c.email})` : c.name,
  }));
  const current = currentCustomer.value;
  if (current && !options.some((o) => o.id === current.id)) {
    options.unshift({ id: current.id, name: current.name, displayName: current.name });
  }
  return options;
});


async function matchCustomerByName(name: string) {
  try {
    const res = await contactsApiService.getContacts({ search: name, isActive: true, limit: 20 });
    const exact = res.data.filter((c) => c.name.trim().toLowerCase() === name.toLowerCase());
    if (exact.length === 1) {
      customerId.value = exact[0]!.id;
      currentCustomer.value = { id: exact[0]!.id, name: exact[0]!.name };
    } else {
      unmatchedCustomer.value = name;
    }
  } catch {
    unmatchedCustomer.value = name;
  }
}

async function createUnmatchedCustomer() {
  const name = unmatchedCustomer.value;
  if (!name) return;
  creatingCustomer.value = true;
  const res = await contactsStore.createContact({ type: 'COMPANY', name, isCustomer: true });
  creatingCustomer.value = false;
  if (res.success && res.contact) {
    customerId.value = res.contact.id;
    currentCustomer.value = { id: res.contact.id, name: res.contact.name };
    unmatchedCustomer.value = null;
  } else {
    formError.value = res.message || 'The customer could not be created.';
  }
}
const canCreateCustomer = computed(() => authStore.hasPermission('contacts.create'));

const opportunityOptions = computed(() => {
  return [
    { id: null, displayName: 'No CRM opportunity' },
    ...crmStore.opportunities.map((opp) => ({
      id: opp.id,
      displayName: `[${opp.status}] ${opp.title} — ${opp.contactName || 'Customer'}`,
    })),
  ];
});

// Live totals with the server's calculation (lines, DPP nilai lain, PPN)
const totals = computed(() => companyTaxes.previewTotals(lines.value));

// Gross Profit Margin computation (Odoo 19 sale_margin parity)
const orderMargin = computed(() => {
  let totalCost = 0;
  let totalSubtotal = 0;
  for (const line of lines.value) {
    if (line.lineType === 'SECTION' || line.lineType === 'NOTE' || line.isOptional) continue;
    const qty = Number(line.quantity) || 0;
    const unitPrice = Number(line.unitPrice) || 0;
    const discountPercent = Number(line.discountPercent) || 0;
    const subtotal = qty * unitPrice * (1 - discountPercent / 100);
    totalSubtotal += subtotal;

    let cost = 0;
    if (line.costPrice !== undefined && line.costPrice !== null && line.costPrice !== '') {
      cost = Number(line.costPrice) || 0;
    } else if (line.productId) {
      const prod = productsStore.products.find((p) => p.id === line.productId);
      if (prod) {
        cost = Number(prod.averageCost) > 0 ? Number(prod.averageCost) : (Number(prod.purchasePrice) || 0);
      }
    }
    totalCost += cost * qty;
  }
  const margin = totalSubtotal - totalCost;
  const marginPercent = totalSubtotal > 0 ? (margin / totalSubtotal) * 100 : 0;
  return { margin, marginPercent, isNegative: margin < 0 && totalSubtotal > 0 };
});

const creditLimitWarning = computed(() => {
  const s = customerCreditSummary.value;
  if (!s) return null;
  const limit = Number(s.creditLimit ?? 0);
  if (!Number.isFinite(limit) || limit <= 0) return null;
  const due = Number(s.receivableDue ?? 0);
  const currentTotal = Number(totals.value.totalAmount ?? 0);
  const projected = due + currentTotal;
  if (projected <= limit) return null;
  return {
    limit,
    due,
    currentTotal,
    projected,
  };
});

function formatIdr(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

async function handleTemplateSelected(val: string | null) {
  if (!val) return;
  const tpl = quotationTemplates.value.find((t) => t.id === val);
  if (!tpl) return;

  if (tpl.validityDays && tpl.validityDays > 0) {
    const baseDate = quotationDate.value ? new Date(quotationDate.value) : new Date();
    baseDate.setDate(baseDate.getDate() + tpl.validityDays);
    expirationDate.value = baseDate.toISOString().substring(0, 10);
  }

  if (tpl.notes) notes.value = tpl.notes;
  if (tpl.termsAndConditions) termsAndConditions.value = tpl.termsAndConditions;

  try {
    const fullTpl = await salesApiService.getQuotationTemplateById(val);
    if (fullTpl?.lines && fullTpl.lines.length > 0) {
      lines.value = fullTpl.lines.map((l: any) => ({
        lineType: l.lineType || 'PRODUCT',
        isOptional: Boolean(l.isOptional),
        productId: l.productId,
        productNameSnapshot: l.productName || l.name,
        productSkuSnapshot: l.productSku,
        description: l.name,
        quantity: Number(l.quantity) || 1,
        uomId: l.uomId || '',
        uomNameSnapshot: l.uomName,
        unitPrice: l.unitPrice ? Number(l.unitPrice) : 0,
        discountPercent: Number(l.discountPercent) || 0,
      }));
    }
  } catch (err) {
    console.error('Failed to load full template details:', err);
  }
}

function validateForm(): boolean {
  formError.value = null;

  if (isSubscription.value && !subscriptionPlanId.value) {
    formError.value = 'Please select a subscription plan for recurring orders.';
    return false;
  }

  if (!customerId.value) {
    formError.value = 'Select a customer.';
    return false;
  }

  if (lines.value.length === 0) {
    formError.value = 'Add at least one order line.';
    return false;
  }

  for (const [i, line] of lines.value.entries()) {
    if (line.lineType === 'SECTION' || line.lineType === 'NOTE') {
      if (!line.description?.trim()) {
        formError.value = `Line ${i + 1}: ${line.lineType === 'SECTION' ? 'section title' : 'note'} cannot be empty.`;
        return false;
      }
      continue;
    }
    if (Number(line.quantity) <= 0) {
      formError.value = `Line ${i + 1}: the quantity must be greater than 0.`;
      return false;
    }
    if (Number(line.unitPrice) < 0) {
      formError.value = `Line ${i + 1}: the unit price cannot be negative.`;
      return false;
    }
    if (Number(line.discountPercent) < 0 || Number(line.discountPercent) > 100) {
      formError.value = `Line ${i + 1}: the discount must be between 0% and 100%.`;
      return false;
    }
  }

  return true;
}

async function handleSave(sendAfterSave = false) {
  if (!validateForm()) return;

  isSubmitting.value = true;
  formError.value = null;

  try {
    const lineInputs = lines.value.map((l, index) => ({
      // The id of an existing line: a confirmed order is edited line by line
      ...(isConfirmedOrder.value && l.id ? { id: l.id } : {}),
      sequence: index + 1,
      lineType: l.lineType || 'PRODUCT',
      isOptional: Boolean(l.isOptional),
      productId: l.productId || null,
      description:
        l.description ||
        l.productNameSnapshot ||
        (l.lineType === 'SECTION' ? 'Section' : l.lineType === 'NOTE' ? 'Note' : 'Sales item'),
      quantity: l.quantity,
      uomId: l.uomId || null,
      unitPrice: l.unitPrice,
      discountPercent: l.discountPercent,
      ...(l.costPrice !== undefined && l.costPrice !== null && l.costPrice !== ''
        ? { costPrice: Number(l.costPrice) }
        : {}),
      taxCodeId: l.taxCodeId ?? null,
      analyticDistribution: l.analyticDistribution ?? null,
    }));

    const commonPayload = {
      customerId: customerId.value,
      opportunityId: opportunityId.value || null,
      salespersonId: salespersonId.value || null,
      teamId: teamId.value || null,
      customerReference: customerReference.value?.trim() || null,
      tagIds: tagIds.value,
      paymentTermId: paymentTermId.value || null,
      priceListId: priceListId.value || null,
      warehouseId: warehouseId.value || null,
      deliveryDate: deliveryDate.value ? new Date(deliveryDate.value).toISOString() : null,
      invoiceAddressSnapshot: invoiceAddressSnapshot.value?.trim() || null,
      deliveryAddressSnapshot: deliveryAddressSnapshot.value?.trim() || null,
      sourceDocument: sourceDocument.value?.trim() || null,
      utmCampaignId: utmCampaignId.value || null,
      utmMediumId: utmMediumId.value || null,
      utmSourceId: utmSourceId.value || null,
      quotationDate: quotationDate.value,
      expirationDate: expirationDate.value || null,
      currencyCode: currencyCode.value,
      templateId: templateId.value || null,
      isSubscription: isSubscription.value,
      subscriptionPlanId: isSubscription.value ? (subscriptionPlanId.value || null) : null,
      notes: notes.value,
      termsAndConditions: termsAndConditions.value,
      lines: lineInputs,
    };

    let result;
    if (isEditMode.value) {
      const updatePayload: UpdateSalesOrderInput = { ...commonPayload, ...(loadedVersion.value ? { version: loadedVersion.value } : {}) };
      result = await salesStore.updateOrder(orderId.value, updatePayload);
    } else {
      const createPayload: CreateSalesOrderInput = commonPayload;
      result = await salesStore.createOrder(createPayload);
    }

    isDirty.value = false;
    if (sendAfterSave && result?.id && !isConfirmedOrder.value) {
      await salesStore.markAsSent(result.id);
    }

    // Open detail tab
    workspaceStore.openTab({
      moduleId: 'sales',
      viewId: 'order-detail',
      recordId: result.id,
      title: result.documentNumber,
      icon: 'mdi-file-document-outline',
      path: `/sales/orders/${result.id}`,
      closable: true,
    });
    router.push(`/sales/orders/${result.id}`);
  } catch (err: any) {
    formError.value = err.message || 'The sales document could not be saved.';
  } finally {
    isSubmitting.value = false;
  }
}

function handleCancel() {
  if (isDirty.value) isDiscardConfirmOpen.value = true;
  else navigateBack();
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  isDiscardConfirmOpen.value = false;
  navigateBack();
}

// Discard returns where the form was opened from (an opportunity, the list); otherwise to the record or the list
const tabBack = useTabBack();
function navigateBack() {
  tabBack(() => router.push(isEditMode.value ? `/sales/orders/${orderId.value}` : '/sales/quotations'));
}

function openCustomerContact(id: string | null) {
  if (!id) return;
  workspaceStore.openTab(
    {
      moduleId: 'contacts',
      viewId: 'contact-detail',
      recordId: id,
      title: currentCustomer.value?.name || 'Contact',
      icon: 'mdi-card-account-phone-outline',
      path: `/contacts/${id}`,
      closable: true,
    },
    { root: false },
  );
  router.push(`/contacts/${id}`);
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      :title="isEditMode ? `Edit ${documentNumber || 'sales document'}` : 'New quotation'"
      :subtitle="isConfirmedOrder ? 'A confirmed order can still change: quantities, lines and notes.' : 'Customer, validity and order lines of the quotation. A draft can be edited until it is confirmed.'"
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="isSubmitting" @click="handleCancel">Discard</v-btn>
        <v-btn
          :variant="isConfirmedOrder ? 'flat' : 'outlined'"
          :color="isConfirmedOrder ? 'primary' : undefined"
          class="text-none"
          prepend-icon="mdi-content-save-outline"
          :loading="isSubmitting"
          :disabled="isLoadingOrder"
          @click="handleSave(false)"
        >
          {{ isConfirmedOrder ? 'Save changes' : 'Save draft' }}
        </v-btn>
        <v-btn v-if="!isConfirmedOrder" color="primary" elevation="0" class="text-none" prepend-icon="mdi-send-outline" :loading="isSubmitting" :disabled="isLoadingOrder" @click="handleSave(true)">
          Save and mark as sent
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="isConfirmedOrder" type="info" variant="tonal" density="compact" class="mb-4">
      This order is confirmed. Changing a quantity or adding a line updates the open delivery and what is left to invoice; a quantity cannot go below what is
      already delivered or invoiced, and such a line cannot be removed.
    </v-alert>
    <v-alert v-if="formError" type="error" variant="tonal" density="compact" closable class="mb-4" @click:close="formError = null">
      {{ formError }}
    </v-alert>

    <v-alert v-if="creditLimitWarning" type="warning" variant="tonal" density="compact" class="mb-4">
      <strong>Credit limit warning:</strong> Customer credit limit is {{ formatIdr(creditLimitWarning.limit) }}. Current receivable due is {{ formatIdr(creditLimitWarning.due) }}; with this order ({{ formatIdr(creditLimitWarning.currentTotal) }}), total exposure will be {{ formatIdr(creditLimitWarning.projected) }}.
    </v-alert>

    <LoadingState v-if="isLoadingOrder" :rows="4" :columns="3" />

    <div v-else class="wp-card">
      <!-- Customer and Main Dates Section (Gambar 2 Equal Width Grid) -->
      <section class="wp-doc-section" aria-labelledby="so-partner">
        <h2 id="so-partner" class="wp-doc-section-title">Customer and dates</h2>
        <v-alert v-if="unmatchedCustomer && !customerId" type="info" variant="tonal" density="compact" class="mb-4">
          The opportunity names "{{ unmatchedCustomer }}" as the customer, but no contact with that name exists.
          <template v-if="canCreateCustomer" #append>
            <v-btn variant="outlined" color="primary" size="small" class="text-none" :loading="creatingCustomer" @click="createUnmatchedCustomer">
              Create customer
            </v-btn>
          </template>
        </v-alert>

        <div class="so-customer-dates-grid">
          <!-- Left Column: Customer, Quotation template, Currency -->
          <div class="so-grid-col">
            <v-autocomplete
              v-model="customerId"
              :disabled="isConfirmedOrder"
              :items="customerOptions"
              item-title="displayName"
              item-value="id"
              label="Customer *"
              variant="outlined"
              density="comfortable"
              hide-details="auto"
              class="w-100"
            >
              <template v-if="customerId" #append-inner>
                <v-tooltip text="Open master contact" location="top">
                  <template #activator="{ props: tip }">
                    <v-btn
                      v-bind="tip"
                      icon="mdi-arrow-top-right"
                      variant="text"
                      size="x-small"
                      density="comfortable"
                      color="primary"
                      class="field-arrow-btn"
                      aria-label="Open master contact"
                      @click.stop="openCustomerContact(customerId)"
                    />
                  </template>
                </v-tooltip>
              </template>
            </v-autocomplete>

            <v-autocomplete
              v-model="templateId"
              :items="quotationTemplates"
              item-title="name"
              item-value="id"
              label="Quotation template"
              placeholder="Select a template..."
              variant="outlined"
              density="comfortable"
              hide-details="auto"
              clearable
              @update:model-value="handleTemplateSelected"
            />

            <v-text-field
              v-model="currencyCode"
              label="Currency"
              variant="outlined"
              density="comfortable"
              disabled
              hide-details="auto"
            />
          </div>

          <!-- Right Column: Quotation date, Expiration, Pricelist -->
          <div class="so-grid-col">
            <AppDatePicker
              v-model="quotationDate"
              label="Quotation date *"
              density="comfortable"
              hide-details="auto"
              required
            />
            <AppDatePicker
              v-model="expirationDate"
              label="Expiration"
              density="comfortable"
              hide-details="auto"
            />
            <v-autocomplete
              v-model="priceListId"
              :disabled="isConfirmedOrder"
              :items="priceLists"
              item-title="name"
              item-value="id"
              label="Pricelist"
              placeholder="Default catalog prices"
              variant="outlined"
              density="comfortable"
              hide-details="auto"
              clearable
            />
          </div>
        </div>
      </section>

      <!-- Tab Navigation -->
      <div class="px-4 pt-2">
        <v-tabs v-model="activeTab" density="compact" color="primary">
          <v-tab value="lines" prepend-icon="mdi-format-list-bulleted">
            Order Lines ({{ lines.length }})
          </v-tab>
          <v-tab value="other" prepend-icon="mdi-information-outline">
            Other Info
          </v-tab>
          <v-tab value="notes" prepend-icon="mdi-text-box-outline">
            Notes & Terms
          </v-tab>
        </v-tabs>
      </div>

      <v-divider />

      <v-window v-model="activeTab">
        <!-- Tab 1: Order Lines -->
        <v-window-item value="lines">
          <section class="wp-doc-section" aria-labelledby="so-lines">
            <SalesOrderLines v-model="lines" :tax-codes="companyTaxes.codes.value" :analytic-accounts="analytic.accounts.value" :price-list-id="priceListId" />
            <dl class="doc-totals">
              <div><dt>Subtotal</dt><dd>{{ formatIdr(Number(totals.subtotal)) }}</dd></div>
              <div v-if="Number(totals.discountTotal)"><dt>Discount</dt><dd>− {{ formatIdr(Number(totals.discountTotal)) }}</dd></div>
              <template v-if="Number(totals.taxTotal)">
                <div><dt>Untaxed amount</dt><dd>{{ formatIdr(Number(totals.untaxedTotal)) }}</dd></div>
                <div><dt>VAT</dt><dd>{{ formatIdr(Number(totals.taxTotal)) }}</dd></div>
              </template>
              <div class="grand"><dt>Total</dt><dd>{{ formatIdr(Number(totals.totalAmount)) }}</dd></div>
              <div class="border-t pt-2 mt-2">
                <dt>Gross Margin</dt>
                <dd>
                  <v-chip
                    v-if="orderMargin.isNegative"
                    size="x-small"
                    color="error"
                    variant="flat"
                    prepend-icon="mdi-alert-circle"
                  >
                    {{ formatIdr(orderMargin.margin) }} ({{ orderMargin.marginPercent.toFixed(1) }}%)
                  </v-chip>
                  <span
                    v-else
                    class="wp-num font-weight-medium"
                    :class="orderMargin.margin > 0 ? 'text-success' : 'wp-muted'"
                  >
                    {{ formatIdr(orderMargin.margin) }}
                    <span v-if="orderMargin.margin > 0" class="text-caption wp-muted">
                      ({{ orderMargin.marginPercent.toFixed(1) }}%)
                    </span>
                  </span>
                </dd>
              </div>
            </dl>
          </section>
        </v-window-item>

        <!-- Tab 2: Other Info -->
        <v-window-item value="other">
          <div class="pa-4">
            <!-- Sales Information Section -->
            <section class="wp-doc-section mb-6">
              <h2 class="wp-doc-section-title">Sales Information</h2>
              <div class="wp-form-grid mb-4">
                <v-autocomplete
                  v-model="salespersonId"
                  :items="companyUsers"
                  item-title="fullName"
                  item-value="id"
                  label="Salesperson"
                  placeholder="Select salesperson"
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                  clearable
                />
                <v-autocomplete
                  v-model="teamId"
                  :items="salesTeams"
                  item-title="name"
                  item-value="id"
                  label="Sales Team"
                  placeholder="Select sales team"
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                  clearable
                />
                <v-autocomplete
                  v-model="opportunityId"
                  :items="opportunityOptions"
                  item-title="displayName"
                  item-value="id"
                  label="CRM Opportunity"
                  placeholder="Select linked opportunity"
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                  clearable
                />
                <v-text-field
                  v-model="customerReference"
                  label="Customer Reference"
                  placeholder="e.g. PO/2026/089"
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                />
                <v-select
                  v-model="tagIds"
                  :items="availableTags"
                  item-title="name"
                  item-value="id"
                  label="Tags"
                  placeholder="Assign tags"
                  multiple
                  chips
                  closable-chips
                  clearable
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                >
                  <template #chip="{ item, props: chipProps }">
                    <v-chip
                      v-bind="chipProps"
                      size="small"
                      :style="item.raw?.colorHex ? { backgroundColor: item.raw.colorHex + '22', color: item.raw.colorHex, borderColor: item.raw.colorHex } : undefined"
                    >
                      {{ item.raw.name }}
                    </v-chip>
                  </template>
                </v-select>
              </div>
            </section>

            
            <!-- Subscription & Recurring Billing Section -->
            <section class="wp-doc-section mb-6">
              <div class="d-flex align-center justify-space-between mb-3">
                <div>
                  <h2 class="wp-doc-section-title mb-0">Subscription & Recurring Billing</h2>
                  <p class="text-caption text-medium-emphasis mb-0">Turn this quotation into a recurring subscription contract (Odoo 19 sale_subscription parity)</p>
                </div>
                <v-switch
                  v-model="isSubscription"
                  color="primary"
                  density="compact"
                  hide-details
                  label="Recurring Subscription"
                />
              </div>
              <div v-if="isSubscription" class="wp-form-grid">
                <v-autocomplete
                  v-model="subscriptionPlanId"
                  :items="subscriptionPlans"
                  item-title="name"
                  item-value="id"
                  label="Subscription Plan *"
                  placeholder="Select recurring billing plan (e.g. Monthly, Annually)"
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                  clearable
                >
                  <template #item="{ props: itemProps, item }">
                    <v-list-item v-bind="itemProps" :subtitle="`Billed every ${item.raw.billingPeriodValue} ${item.raw.billingPeriodUnit.toLowerCase()}`" />
                  </template>
                </v-autocomplete>
              </div>
            </section>
            <!-- Invoicing & Delivery Section -->
            <section class="wp-doc-section mb-6">
              <h2 class="wp-doc-section-title">Invoicing & Delivery</h2>
              <div class="wp-form-grid mb-4">
                <v-autocomplete
                  v-model="paymentTermId"
                  :disabled="isConfirmedOrder"
                  :items="paymentTerms"
                  item-title="name"
                  item-value="id"
                  label="Payment Terms"
                  placeholder="e.g. Net 30 Days"
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                  clearable
                />
                <v-autocomplete
                  v-model="warehouseId"
                  :disabled="isConfirmedOrder"
                  :items="warehouses"
                  item-title="name"
                  item-value="id"
                  label="Warehouse"
                  placeholder="Select shipping warehouse"
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                  clearable
                />
                <AppDatePicker
                  v-model="deliveryDate"
                  label="Expected Delivery Date"
                />
              </div>
              <div class="wp-form-grid">
                <v-textarea
                  v-model="invoiceAddressSnapshot"
                  label="Invoice Address"
                  placeholder="Street, City, Postal Code"
                  variant="outlined"
                  density="comfortable"
                  rows="3"
                  auto-grow
                  hide-details="auto"
                />
                <v-textarea
                  v-model="deliveryAddressSnapshot"
                  label="Delivery Address"
                  placeholder="Street, City, Postal Code"
                  variant="outlined"
                  density="comfortable"
                  rows="3"
                  auto-grow
                  hide-details="auto"
                />
              </div>
            </section>

            <!-- Tracking & UTM Section -->
            <section class="wp-doc-section">
              <h2 class="wp-doc-section-title">Tracking & UTM</h2>
              <div class="wp-form-grid">
                <v-text-field
                  v-model="sourceDocument"
                  label="Source Document"
                  placeholder="e.g. CRM Lead, Website, S0001"
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                />
                <v-autocomplete
                  v-model="utmCampaignId"
                  :items="campaigns"
                  item-title="name"
                  item-value="id"
                  label="Campaign"
                  placeholder="Select campaign"
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                  clearable
                />
                <v-autocomplete
                  v-model="utmMediumId"
                  :items="mediums"
                  item-title="name"
                  item-value="id"
                  label="Medium"
                  placeholder="Select medium"
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                  clearable
                />
                <v-autocomplete
                  v-model="utmSourceId"
                  :items="utmSources"
                  item-title="name"
                  item-value="id"
                  label="Source"
                  placeholder="Select source"
                  variant="outlined"
                  density="comfortable"
                  hide-details="auto"
                  clearable
                />
              </div>
            </section>
          </div>
        </v-window-item>

        <!-- Tab 3: Notes & Terms -->
        <v-window-item value="notes">
          <section class="wp-doc-section" aria-labelledby="so-notes">
            <h2 id="so-notes" class="wp-doc-section-title">Notes and terms</h2>
            <div class="wp-form-grid">
              <v-textarea v-model="notes" label="Notes" variant="outlined" density="comfortable" rows="4" auto-grow hide-details="auto" />
              <v-textarea v-model="termsAndConditions" label="Terms and conditions" variant="outlined" density="comfortable" rows="4" auto-grow hide-details="auto" />
            </div>
          </section>
        </v-window-item>
      </v-window>
    </div>

    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Discard changes?"
      message="Changes to this sales document are not saved and will be lost."
      confirm-text="Discard changes"
      cancel-text="Keep editing"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.so-customer-dates-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px 32px;
  width: 100%;
  align-items: start;
}

.so-grid-col {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
}

.so-grid-col > * {
  width: 100%;
  flex: 0 0 auto !important;
}

.field-with-arrow {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
}

.field-arrow-btn {
  flex-shrink: 0;
}

@media (max-width: 840px) {
  .so-customer-dates-grid {
    grid-template-columns: 1fr;
    gap: 16px;
  }
}

.wp-form-grid {
  gap: 16px;
}

.doc-totals {
  margin: 16px 0 0 auto;
  max-width: 360px;
}

.doc-totals div {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 4px 0;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.doc-totals dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
}

.doc-totals .grand {
  border-top: 1px solid var(--erp-divider);
  padding-top: 8px;
  font-size: 14px;
  font-weight: 700;
}
</style>
