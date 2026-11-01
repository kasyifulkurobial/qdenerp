<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type {
  CrmRecordType,
  CrmPriority,
  SalesTeamDto,
  TagDto,
  UtmCampaignDto,
  UtmMediumDto,
  UtmSourceDto,
} from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useContactsStore } from '@/stores/contacts';
import { useWorkspaceStore } from '@/stores/workspace';
import { commercialApi } from '@/features/commercial/api';
import { crmApiService } from '@/features/crm/api/crm.service';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PriorityStars from '@/components/erp/PriorityStars.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';

/** Full-page create/edit of a lead (/crm/leads/…) or an opportunity (/crm/opportunities/…). */
const route = useRoute();
const crmStore = useCrmStore();
const contactsStore = useContactsStore();
const workspaceStore = useWorkspaceStore();
const open = useTabNavigation('crm');

const isOpportunity = computed(() => route.path.includes('/opportunities'));
const isEditMode = computed(() => !!route.params.id && route.params.id !== 'new');
const recordId = computed(() => (isEditMode.value ? (route.params.id as string) : ''));
const noun = computed(() => (isOpportunity.value ? 'opportunity' : 'lead'));

const title = ref('');
const contactId = ref<string | null>(null);
const contactName = ref('');
const contactTitle = ref('');
const email = ref('');
const phone = ref('');
const website = ref('');
const street = ref('');
const street2 = ref('');
const city = ref('');
const province = ref('');
const postalCode = ref('');

const stageId = ref<string | null>(null);
const expectedRevenue = ref<number | string>(0);
const probability = ref<number | string>(isOpportunity.value ? 50 : 20);
const expectedClosingDate = ref<string>('');
const priority = ref<CrmPriority>('MEDIUM');
const priorityStars = ref<number>(2);
const teamId = ref<string | null>(null);
const tagIds = ref<string[]>([]);
const source = ref('Website');
const description = ref('');
const loadedTitle = ref('');

// Marketing / UTM
const utmCampaignId = ref<string | null>(null);
const utmMediumId = ref<string | null>(null);
const utmSourceId = ref<string | null>(null);

// Auxiliary lists
const salesTeams = ref<SalesTeamDto[]>([]);
const availableTags = ref<TagDto[]>([]);
const campaigns = ref<UtmCampaignDto[]>([]);
const mediums = ref<UtmMediumDto[]>([]);
const utmSources = ref<UtmSourceDto[]>([]);

// Duplicate detection
const duplicateRecords = ref<any[]>([]);
let duplicateCheckTimer: ReturnType<typeof setTimeout> | null = null;

const loading = ref(true);
const isSubmitting = ref(false);
const formErrors = ref<Record<string, string>>({});
const submitError = ref<string | null>(null);
const isDirty = ref(false);
const isDiscardConfirmOpen = ref(false);
// Menu, tab and route changes ask before unsaved changes are lost
const leaveGuard = useLeaveGuard(isDirty, isDiscardConfirmOpen);

const sources = ['Website', 'Referral', 'Exhibition', 'Cold Call', 'Social Media', 'Partner', 'Other'];

const priorityOptions = [
  { value: 'LOW', title: 'Low' },
  { value: 'MEDIUM', title: 'Medium' },
  { value: 'HIGH', title: 'High' },
  { value: 'URGENT', title: 'Urgent' },
];

function syncPriorityFromStars(stars: number) {
  priorityStars.value = stars;
  if (stars === 0 || stars === 1) priority.value = 'LOW';
  else if (stars === 2) priority.value = 'MEDIUM';
  else if (stars === 3) priority.value = 'HIGH';
}

function syncStarsFromPriority(p: CrmPriority) {
  if (p === 'LOW') priorityStars.value = 1;
  else if (p === 'MEDIUM') priorityStars.value = 2;
  else if (p === 'HIGH' || p === 'URGENT') priorityStars.value = 3;
}

function triggerDuplicateCheck() {
  if (duplicateCheckTimer) clearTimeout(duplicateCheckTimer);
  duplicateCheckTimer = setTimeout(async () => {
    const e = email.value.trim();
    const p = phone.value.trim();
    const t = title.value.trim();
    if (!e && !p && !t) {
      duplicateRecords.value = [];
      return;
    }
    try {
      const res = await crmApiService.checkDuplicates({
        email: e || undefined,
        phone: p || undefined,
        name: t || undefined,
        excludeRecordId: isEditMode.value ? recordId.value : undefined,
      });
      duplicateRecords.value = Array.isArray(res) ? res : [];
    } catch {
      // Non-blocking duplicate detection
    }
  }, 450);
}

onMounted(async () => {
  try {
    if (contactsStore.contacts.length === 0) await contactsStore.fetchContacts({ limit: 100 });
    if (crmStore.stages.length === 0) await crmStore.fetchStages();

    // Load commercial dropdown metadata in parallel
    const [teamsRes, tagsRes, campaignsRes, mediumsRes, sourcesRes] = await Promise.allSettled([
      commercialApi.listSalesTeams(),
      commercialApi.listTags(),
      commercialApi.listCampaigns(),
      commercialApi.listMediums(),
      commercialApi.listSources(),
    ]);
    if (teamsRes.status === 'fulfilled') salesTeams.value = teamsRes.value;
    if (tagsRes.status === 'fulfilled') availableTags.value = tagsRes.value;
    if (campaignsRes.status === 'fulfilled') campaigns.value = campaignsRes.value;
    if (mediumsRes.status === 'fulfilled') mediums.value = mediumsRes.value;
    if (sourcesRes.status === 'fulfilled') utmSources.value = sourcesRes.value;

    if (isOpportunity.value && !stageId.value && crmStore.stages.length > 0) {
      // A new opportunity opened from a pipeline column starts in that column
      const preset = typeof route.query.stageId === 'string' ? route.query.stageId : '';
      stageId.value = crmStore.stages.some((s) => s.id === preset) ? preset : crmStore.stages[0]?.id || '';
    }

    if (isEditMode.value) {
      const record = isOpportunity.value
        ? await crmStore.fetchOpportunityById(recordId.value)
        : await crmStore.fetchLeadById(recordId.value);
      if (record) {
        title.value = record.title;
        loadedTitle.value = record.title;
        contactId.value = record.contactId || null;
        contactName.value = record.contactName || '';
        contactTitle.value = record.contactTitle || '';
        email.value = record.email || '';
        phone.value = record.phone || '';
        website.value = record.website || '';
        street.value = record.street || '';
        street2.value = record.street2 || '';
        city.value = record.city || '';
        province.value = record.province || '';
        postalCode.value = record.postalCode || '';
        stageId.value = record.stageId || null;
        expectedRevenue.value = parseFloat(record.expectedRevenue) || 0;
        probability.value = record.probability;
        expectedClosingDate.value = record.expectedClosingDate ? record.expectedClosingDate.substring(0, 10) : '';
        priority.value = record.priority;
        priorityStars.value = typeof record.priorityStars === 'number'
          ? record.priorityStars
          : (record.priority === 'HIGH' || record.priority === 'URGENT' ? 3 : record.priority === 'MEDIUM' ? 2 : 1);
        teamId.value = record.teamId || null;
        tagIds.value = (record.tags || []).map((t: any) => t.id);
        utmCampaignId.value = record.utmCampaignId || null;
        utmMediumId.value = record.utmMediumId || null;
        utmSourceId.value = record.utmSourceId || null;
        source.value = record.source || 'Website';
        description.value = record.description || '';

        const tab = workspaceStore.tabs.find((t) => t.path === route.fullPath);
        if (tab) workspaceStore.updateTabTitle(tab.id, `Edit ${record.title}`);
      }
    }
  } catch (err) {
    submitError.value = err instanceof Error ? err.message : `Could not load the ${noun.value} for editing.`;
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch(
  [
    title,
    contactId,
    contactName,
    contactTitle,
    email,
    phone,
    website,
    street,
    street2,
    city,
    province,
    postalCode,
    stageId,
    expectedRevenue,
    probability,
    expectedClosingDate,
    priority,
    priorityStars,
    teamId,
    tagIds,
    utmCampaignId,
    utmMediumId,
    utmSourceId,
    source,
    description,
  ],
  () => {
    isDirty.value = true;
  },
);

watch([email, phone, title], () => {
  triggerDuplicateCheck();
});

const contactOptions = computed(() =>
  (contactsStore.contacts || []).map((c) => ({
    value: c.id,
    title: `${c.name} (${c.type === 'COMPANY' ? 'Company' : 'Individual'})`,
  })),
);

const stageOptions = computed(() => crmStore.stages.map((s) => ({ value: s.id, title: s.name })));
const teamOptions = computed(() => salesTeams.value.map((t) => ({ value: t.id, title: t.name })));
const campaignOptions = computed(() => campaigns.value.map((c) => ({ value: c.id, title: c.name })));
const mediumOptions = computed(() => mediums.value.map((m) => ({ value: m.id, title: m.name })));
const utmSourceOptions = computed(() => utmSources.value.map((s) => ({ value: s.id, title: s.name })));

function onContactSelected(val: string | null) {
  if (!val) return;
  const matched = contactsStore.contacts.find((c) => c.id === val);
  if (matched) {
    contactName.value = matched.name;
    if (matched.email && !email.value) email.value = matched.email;
    if (matched.phone && !phone.value) phone.value = matched.phone;
    if ((matched as any).website && !website.value) website.value = (matched as any).website;
    if ((matched as any).street && !street.value) street.value = (matched as any).street;
    if ((matched as any).city && !city.value) city.value = (matched as any).city;
    if ((matched as any).province && !province.value) province.value = (matched as any).province;
    if ((matched as any).postalCode && !postalCode.value) postalCode.value = (matched as any).postalCode;
  }
}

const tabBack = useTabBack();
function navigateBack() {
  tabBack(leaveToList);
}

function leaveToList() {
  if (isEditMode.value) openDetail(recordId.value, loadedTitle.value || title.value, isOpportunity.value ? 'OPPORTUNITY' : 'LEAD');
  else if (isOpportunity.value) open('/crm/pipeline/list', 'Pipeline', 'mdi-view-column-outline', 'pipeline');
  else open('/crm/leads', 'Leads', 'mdi-account-filter-outline', 'leads');
}

function openDetail(id: string, recordTitle: string, type: 'OPPORTUNITY' | 'LEAD') {
  if (type === 'OPPORTUNITY') open(`/crm/opportunities/${id}`, recordTitle, 'mdi-handshake-outline', 'opportunity-detail', id);
  else open(`/crm/leads/${id}`, recordTitle, 'mdi-account-filter-outline', 'lead-detail', id);
}

function handleDiscard() {
  if (isDirty.value) isDiscardConfirmOpen.value = true;
  else navigateBack();
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  isDiscardConfirmOpen.value = false;
  navigateBack();
}

async function handleSave() {
  formErrors.value = {};
  submitError.value = null;

  const revenue = Number(expectedRevenue.value) || 0;
  const prob = Number(probability.value);
  if (!title.value.trim()) formErrors.value.title = isOpportunity.value ? 'Enter the opportunity name' : 'Enter the lead title';
  if (email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) formErrors.value.email = 'Enter a valid email address';
  if (revenue < 0) formErrors.value.expectedRevenue = 'Expected revenue cannot be negative';
  if (!Number.isFinite(prob) || prob < 0 || prob > 100) formErrors.value.probability = 'Probability must be between 0 and 100%';
  if (Object.keys(formErrors.value).length > 0) return;

  isSubmitting.value = true;
  try {
    const recordType: CrmRecordType = isOpportunity.value ? 'OPPORTUNITY' : 'LEAD';
    const payload: any = {
      title: title.value.trim(),
      contactId: contactId.value || undefined,
      contactName: contactName.value.trim() || undefined,
      contactTitle: contactTitle.value.trim() || undefined,
      email: email.value.trim() || undefined,
      phone: phone.value.trim() || undefined,
      website: website.value.trim() || undefined,
      street: street.value.trim() || undefined,
      street2: street2.value.trim() || undefined,
      city: city.value.trim() || undefined,
      province: province.value.trim() || undefined,
      postalCode: postalCode.value.trim() || undefined,
      description: description.value.trim() || undefined,
      expectedRevenue: revenue,
      probability: prob,
      priority: priority.value,
      priorityStars: priorityStars.value,
      teamId: teamId.value || undefined,
      tagIds: tagIds.value,
      utmCampaignId: utmCampaignId.value || undefined,
      utmMediumId: utmMediumId.value || undefined,
      utmSourceId: utmSourceId.value || undefined,
      source: source.value || undefined,
      stageId: isOpportunity.value ? stageId.value || undefined : undefined,
      expectedClosingDate: expectedClosingDate.value || undefined,
    };

    const saved = isEditMode.value
      ? isOpportunity.value
        ? await crmStore.updateOpportunity(recordId.value, payload)
        : await crmStore.updateLead(recordId.value, payload)
      : isOpportunity.value
        ? await crmStore.createOpportunity({ type: recordType, ...payload })
        : await crmStore.createLead({ type: recordType, ...payload });
    isDirty.value = false;
    openDetail(saved.id, saved.title, recordType);
  } catch (err) {
    submitError.value = err instanceof Error ? err.message : `Could not save the ${noun.value}.`;
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="wp-page record-form">
    <PageHeader
      :title="isEditMode ? `Edit ${noun}${loadedTitle ? `: ${loadedTitle}` : ''}` : isOpportunity ? 'New opportunity' : 'New lead'"
      :subtitle="isOpportunity ? 'A sales deal with a stage, expected revenue and closing date.' : 'A potential customer to qualify before it becomes an opportunity.'"
    >
      <template #actions>
        <v-btn variant="outlined" :disabled="isSubmitting" @click="handleDiscard">Discard</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-content-save-outline" :loading="isSubmitting" :disabled="loading" @click="handleSave">
          Save
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="submitError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="submitError = null">
      {{ submitError }}
    </v-alert>

    <!-- Duplicate Detection Warning Banner -->
    <v-alert
      v-if="duplicateRecords.length > 0"
      type="warning"
      variant="tonal"
      density="comfortable"
      class="mb-4"
      closable
      @click:close="duplicateRecords = []"
    >
      <div class="d-flex align-center justify-space-between flex-wrap gap-2">
        <div>
          <div class="font-weight-bold mb-1">
            <v-icon icon="mdi-alert-circle-outline" class="mr-1" />
            Possible duplicate record(s) found in CRM:
          </div>
          <div class="text-caption">
            <span v-for="(dup, idx) in duplicateRecords" :key="dup.id" class="mr-3">
              • <strong>{{ dup.title }}</strong> ({{ dup.recordType }} · {{ dup.status }})
              <a
                href="#"
                class="ml-1 text-decoration-underline"
                @click.prevent="openDetail(dup.id, dup.title, dup.recordType)"
              >
                View
              </a>
            </span>
          </div>
        </div>
      </div>
    </v-alert>

    <LoadingState v-if="loading" :rows="4" :columns="2" />

    <form v-else class="wp-card" @submit.prevent="handleSave">
      <!-- General Section -->
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">{{ isOpportunity ? 'Opportunity' : 'Lead' }}</h2>
        <v-text-field
          v-model="title"
          :label="isOpportunity ? 'Opportunity name *' : 'Lead title *'"
          placeholder="e.g. 50 laptops for PT ABC"
          :error-messages="formErrors.title"
        />

        <div class="wp-form-grid mb-3">
          <v-select
            v-model="tagIds"
            :items="availableTags"
            item-value="id"
            item-title="name"
            label="Tags"
            placeholder="Assign tags"
            multiple
            chips
            closable-chips
            clearable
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

          <v-select
            v-model="teamId"
            :items="teamOptions"
            item-value="value"
            item-title="title"
            label="Sales Team"
            placeholder="Assign sales team"
            clearable
          />
        </div>

        <div class="wp-form-grid">
          <v-autocomplete
            v-model="contactId"
            :items="contactOptions"
            item-value="value"
            item-title="title"
            label="Contact"
            hint="Optional. Automatically populates contact and address details."
            persistent-hint
            clearable
            @update:model-value="onContactSelected"
          />
          <v-text-field v-model="contactName" label="Contact name" />
          <v-text-field v-model="contactTitle" label="Contact title / Job position" placeholder="e.g. Procurement Manager" />
          <v-text-field v-model="website" label="Website" placeholder="https://example.com" />
        </div>
      </section>

      <!-- Contact & Address Section -->
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Contact & Address</h2>
        <div class="wp-form-grid mb-3">
          <v-text-field v-model="email" label="Email" type="email" placeholder="name@company.com" :error-messages="formErrors.email" />
          <v-text-field v-model="phone" label="Phone" type="tel" placeholder="+62 812 3456 7890" />
        </div>
        <div class="wp-form-grid">
          <v-text-field v-model="street" label="Street" placeholder="Jl. Sudirman No. 1" />
          <v-text-field v-model="street2" label="Street line 2" placeholder="Gedung Plaza Lt. 5" />
          <v-text-field v-model="city" label="City" placeholder="Jakarta Selatan" />
          <v-text-field v-model="province" label="Province / State" placeholder="DKI Jakarta" />
          <v-text-field v-model="postalCode" label="Postal code" placeholder="12190" />
        </div>
      </section>

      <!-- Value and Priority Section -->
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Value and Priority</h2>
        <div class="wp-form-grid">
          <v-select v-if="isOpportunity" v-model="stageId" :items="stageOptions" item-value="value" item-title="title" label="Stage *" />
          <v-text-field
            v-model="expectedRevenue"
            type="number"
            min="0"
            label="Expected revenue"
            prefix="Rp"
            :error-messages="formErrors.expectedRevenue"
          />
          <v-text-field v-model="probability" type="number" min="0" max="100" label="Probability" suffix="%" :error-messages="formErrors.probability" />
          <AppDatePicker v-if="isOpportunity" v-model="expectedClosingDate" label="Expected closing" />
          
          <div class="priority-field-group d-flex align-center gap-3">
            <v-select
              v-model="priority"
              :items="priorityOptions"
              item-value="value"
              item-title="title"
              label="Priority"
              class="flex-grow-1"
              @update:model-value="syncStarsFromPriority"
            />
            <div class="priority-stars-wrap pb-4">
              <PriorityStars
                v-model="priorityStars"
                size="medium"
                @change="syncPriorityFromStars"
              />
            </div>
          </div>

          <v-select v-model="source" :items="sources" label="Lead Source" />
        </div>
      </section>

      <!-- Marketing / UTM Section -->
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Marketing & UTM Tracking</h2>
        <div class="wp-form-grid">
          <v-select
            v-model="utmCampaignId"
            :items="campaignOptions"
            item-value="value"
            item-title="title"
            label="UTM Campaign"
            placeholder="Select campaign"
            clearable
          />
          <v-select
            v-model="utmMediumId"
            :items="mediumOptions"
            item-value="value"
            item-title="title"
            label="UTM Medium"
            placeholder="Select medium"
            clearable
          />
          <v-select
            v-model="utmSourceId"
            :items="utmSourceOptions"
            item-value="value"
            item-title="title"
            label="UTM Source"
            placeholder="Select source"
            clearable
          />
        </div>
      </section>

      <!-- Notes Section -->
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Internal Notes</h2>
        <v-textarea v-model="description" label="Requirements, client background and meeting notes" rows="4" auto-grow />
      </section>
    </form>

    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Discard changes?"
      :message="`Your changes to this ${noun} have not been saved.`"
      confirm-text="Discard changes"
      cancel-text="Keep editing"
      color="error"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.record-form {
  padding: 20px var(--erp-page-pad);
}

.record-form > * {
  width: 100%;
}

.priority-field-group {
  display: flex;
  align-items: center;
}

.priority-stars-wrap {
  display: flex;
  align-items: center;
  padding-bottom: 22px;
}
</style>
