<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { collaborationApi } from '@/features/collaboration/api';
import ActivityScheduleModal from './ActivityScheduleModal.vue';
import ActivityMarkDoneModal from './ActivityMarkDoneModal.vue';
import type {
  DocumentChatterFeedDto,
  RecordActivityDto,
  ChatterMessageDto,
  ChatterAttachmentDto,
  ActivityTypeDto,
} from '@nusa-erp/core-manifest';

const props = defineProps<{
  documentType: string;
  documentId: string;
  documentNumber?: string | null;
}>();

const loading = ref(false);
const activeTab = ref<'timeline' | 'attachments'>('timeline');
const feed = ref<DocumentChatterFeedDto>({
  documentType: props.documentType,
  documentId: props.documentId,
  activities: [],
  messages: [],
  attachments: [],
  mailLogs: [],
});

// Composer state
const composerOpen = ref(false);
const composerMode = ref<'NOTE' | 'MESSAGE'>('NOTE');
const composerText = ref('');
const sendingMessage = ref(false);

// Activity modal state
const scheduleModalOpen = ref(false);
const initialTypeId = ref<string | null>(null);

const markDoneModalOpen = ref(false);
const selectedActivity = ref<RecordActivityDto | null>(null);

// File upload state
const fileInputRef = ref<HTMLInputElement | null>(null);
const uploadingFile = ref(false);
const errorMessage = ref('');

const plannedActivities = computed(() =>
  feed.value.activities.filter((a) => a.status === 'PLANNED'),
);

const overdueCount = computed(
  () => plannedActivities.value.filter((a) => a.urgency === 'OVERDUE').length,
);
const todayCount = computed(
  () => plannedActivities.value.filter((a) => a.urgency === 'TODAY').length,
);
const upcomingCount = computed(
  () => plannedActivities.value.filter((a) => a.urgency === 'PLANNED').length,
);

// Unified timeline items (messages, mailLogs, completed activities) sorted by date desc
interface TimelineItem {
  id: string;
  kind: 'message' | 'mail';
  timestamp: string;
  authorName: string;
  authorInitials: string;
  type: string; // 'NOTE', 'MESSAGE', 'TRACKING', 'MAIL'
  title: string;
  body: string;
  trackingData?: any;
  recipientEmail?: string;
  hasAttachment?: boolean;
  attachmentName?: string | null;
}

const timelineItems = computed<TimelineItem[]>(() => {
  const items: TimelineItem[] = [];

  // 1. Chatter messages
  for (const m of feed.value.messages) {
    items.push({
      id: `msg-${m.id}`,
      kind: 'message',
      timestamp: m.createdAt,
      authorName: m.authorName,
      authorInitials: m.authorInitials,
      type: m.messageType,
      title:
        m.messageType === 'NOTE'
          ? 'Internal Note'
          : m.messageType === 'TRACKING'
          ? 'Audit Tracking'
          : 'Discussion Message',
      body: m.body,
      trackingData: m.trackingData,
    });
  }

  // 2. Outbound mail logs
  for (const ml of feed.value.mailLogs) {
    items.push({
      id: `mail-${ml.id}`,
      kind: 'mail',
      timestamp: ml.sentAt,
      authorName: 'System / Outbound Mail',
      authorInitials: 'ML',
      type: 'MAIL',
      title: `Sent Email: "${ml.subject}"`,
      body: `Recipient: ${ml.recipientEmail}${ml.recipientName ? ` (${ml.recipientName})` : ''}`,
      recipientEmail: ml.recipientEmail,
      hasAttachment: ml.hasAttachment,
      attachmentName: ml.attachmentName,
    });
  }

  return items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
});

async function loadFeed() {
  if (!props.documentType || !props.documentId) return;
  loading.value = true;
  try {
    feed.value = await collaborationApi.getFeed(props.documentType, props.documentId);
  } catch (err: any) {
    errorMessage.value = err.message || 'Failed to load document chatter';
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.documentId,
  (newId) => {
    if (newId) loadFeed();
  },
);

function openComposer(mode: 'NOTE' | 'MESSAGE') {
  composerMode.value = mode;
  composerOpen.value = true;
}

function closeComposer() {
  composerOpen.value = false;
  composerText.value = '';
}

async function handleSendMessage() {
  if (!composerText.value.trim()) return;

  sendingMessage.value = true;
  errorMessage.value = '';
  try {
    await collaborationApi.sendMessage({
      documentType: props.documentType,
      documentId: props.documentId,
      messageType: composerMode.value,
      body: composerText.value.trim(),
    });
    closeComposer();
    await loadFeed();
  } catch (err: any) {
    errorMessage.value = err.message || 'Failed to post message';
  } finally {
    sendingMessage.value = false;
  }
}

function openScheduleModal(typeId?: string | null) {
  initialTypeId.value = typeId || null;
  scheduleModalOpen.value = true;
}

function openMarkDone(activity: RecordActivityDto) {
  selectedActivity.value = activity;
  markDoneModalOpen.value = true;
}

async function handleActivityDone() {
  await loadFeed();
}

function handleDoneAndNext(nextType: ActivityTypeDto) {
  loadFeed();
  openScheduleModal(nextType.id);
}

async function handleCancelActivity(activity: RecordActivityDto) {
  if (!confirm(`Cancel activity "${activity.summary}"?`)) return;
  try {
    await collaborationApi.cancelActivity(activity.id);
    await loadFeed();
  } catch (err: any) {
    alert(err.message || 'Failed to cancel activity');
  }
}

// File Upload Handlers
function triggerFileUpload() {
  fileInputRef.value?.click();
}

async function onFileSelected(event: Event) {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  if (!file) return;

  if (file.size > 5 * 1024 * 1024) {
    alert('File size exceeds the 5MB limit.');
    target.value = '';
    return;
  }

  uploadingFile.value = true;
  try {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64Data = reader.result as string;
        await collaborationApi.uploadAttachment({
          documentType: props.documentType,
          documentId: props.documentId,
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type || 'application/octet-stream',
          fileData: base64Data,
        });
        target.value = '';
        await loadFeed();
        activeTab.value = 'attachments';
      } catch (err: any) {
        alert(err.message || 'Failed to upload attachment');
      } finally {
        uploadingFile.value = false;
      }
    };
    reader.readAsDataURL(file);
  } catch (err: any) {
    alert(err.message || 'Error reading file');
    uploadingFile.value = false;
  }
}

async function handleDeleteAttachment(id: string) {
  if (!confirm('Are you sure you want to delete this attachment?')) return;
  try {
    await collaborationApi.deleteAttachment(id);
    await loadFeed();
  } catch (err: any) {
    alert(err.message || 'Failed to delete attachment');
  }
}

async function handleDownloadAttachment(att: ChatterAttachmentDto) {
  try {
    const full = await collaborationApi.getAttachment(att.id);
    // The server only stores base64 data URIs; refuse anything else here too
    if (typeof full.fileData !== 'string' || !full.fileData.startsWith('data:')) throw new Error('The file cannot be downloaded');
    const link = document.createElement('a');
    link.href = full.fileData;
    link.download = full.fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch (err: any) {
    alert(err.message || 'Failed to download attachment');
  }
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileIcon(mime: string): string {
  if (mime.includes('pdf')) return 'mdi-file-pdf-box';
  if (mime.includes('image')) return 'mdi-file-image';
  if (mime.includes('sheet') || mime.includes('excel') || mime.includes('csv')) return 'mdi-file-excel';
  if (mime.includes('word') || mime.includes('document')) return 'mdi-file-word';
  return 'mdi-file-document-outline';
}

onMounted(() => {
  loadFeed();
});
</script>

<template>
  <div class="record-chatter-container">
    <!-- TOP COLLABORATION ACTION BAR -->
    <div class="chatter-topbar">
      <div class="topbar-actions">
        <button
          type="button"
          class="chatter-action-btn"
          :class="{ active: composerOpen && composerMode === 'MESSAGE' }"
          @click="openComposer('MESSAGE')"
        >
          <v-icon icon="mdi-message-text-outline" size="16" class="mr-1" />
          Send message
        </button>

        <button
          type="button"
          class="chatter-action-btn note-btn"
          :class="{ active: composerOpen && composerMode === 'NOTE' }"
          @click="openComposer('NOTE')"
        >
          <v-icon icon="mdi-note-edit-outline" size="16" class="mr-1" />
          Log note
        </button>

        <button
          type="button"
          class="chatter-action-btn activity-btn"
          @click="openScheduleModal()"
        >
          <v-icon icon="mdi-clock-plus-outline" size="16" class="mr-1" />
          Schedule activity
        </button>
      </div>

      <!-- Activity Urgency Counters -->
      <div v-if="plannedActivities.length > 0" class="activity-urgency-badges">
        <span v-if="overdueCount > 0" class="urgency-badge overdue" title="Overdue activities">
          <v-icon icon="mdi-alert-circle" size="14" class="mr-1" />
          {{ overdueCount }} Overdue
        </span>
        <span v-if="todayCount > 0" class="urgency-badge today" title="Activities due today">
          <v-icon icon="mdi-clock-alert-outline" size="14" class="mr-1" />
          {{ todayCount }} Today
        </span>
        <span v-if="upcomingCount > 0" class="urgency-badge upcoming" title="Upcoming activities">
          <v-icon icon="mdi-calendar-check" size="14" class="mr-1" />
          {{ upcomingCount }} Planned
        </span>
      </div>
    </div>

    <!-- INLINE COMPOSER -->
    <transition name="expand">
      <div v-if="composerOpen" class="chatter-composer" :class="{ 'mode-note': composerMode === 'NOTE' }">
        <div class="composer-header">
          <span class="composer-mode-label">
            <v-icon
              :icon="composerMode === 'NOTE' ? 'mdi-note-text' : 'mdi-message-text'"
              size="16"
              class="mr-1"
            />
            {{ composerMode === 'NOTE' ? 'Internal Log Note (Only visible to internal team)' : 'Discussion Message' }}
          </span>
          <button type="button" class="composer-close-btn" @click="closeComposer">
            <v-icon icon="mdi-close" size="16" />
          </button>
        </div>

        <v-textarea
          v-model="composerText"
          variant="plain"
          density="compact"
          rows="3"
          :placeholder="composerMode === 'NOTE' ? 'Log an internal note, phone summary, or team update...' : 'Write a message to keep conversation history...'"
          auto-grow
          hide-details
          class="composer-textarea"
        />

        <div class="composer-footer">
          <button type="button" class="attach-btn" title="Add attachment" @click="triggerFileUpload">
            <v-icon icon="mdi-paperclip" size="18" />
          </button>
          <div class="footer-actions">
            <v-btn variant="text" density="compact" class="mr-2" @click="closeComposer">
              Cancel
            </v-btn>
            <v-btn
              :color="composerMode === 'NOTE' ? '#B45309' : 'primary'"
              variant="flat"
              density="compact"
              :loading="sendingMessage"
              class="send-btn"
              @click="handleSendMessage"
            >
              {{ composerMode === 'NOTE' ? 'Log Note' : 'Send' }}
            </v-btn>
          </div>
        </div>
      </div>
    </transition>

    <!-- PLANNED ACTIVITIES STRIP -->
    <div v-if="plannedActivities.length > 0" class="planned-activities-strip">
      <div class="strip-header">
        <v-icon icon="mdi-calendar-clock" size="16" class="mr-1" color="#0F4F9C" />
        <span class="text-caption font-weight-bold">Planned Activities</span>
      </div>

      <div class="activity-cards-list">
        <div
          v-for="act in plannedActivities"
          :key="act.id"
          class="activity-card"
          :class="act.urgency.toLowerCase()"
        >
          <div class="activity-icon-col">
            <v-icon :icon="act.activityTypeIcon" size="18" />
          </div>

          <div class="activity-content-col">
            <div class="activity-title-row">
              <span class="activity-type-name">{{ act.activityTypeName }}:</span>
              <span class="activity-summary">{{ act.summary }}</span>
            </div>

            <div class="activity-meta-row">
              <span class="activity-due" :class="act.urgency.toLowerCase()">
                <v-icon icon="mdi-clock-outline" size="12" class="mr-1" />
                Due: {{ act.dueDate }} ({{ act.urgency }})
              </span>
              <span class="activity-assignee">
                <v-icon icon="mdi-account-outline" size="12" class="mr-1" />
                {{ act.assignedToName }}
              </span>
            </div>

            <div v-if="act.note" class="activity-note">
              {{ act.note }}
            </div>
          </div>

          <div class="activity-actions-col">
            <v-btn
              size="small"
              variant="flat"
              color="primary"
              class="done-btn mr-1"
              title="Mark activity as done"
              @click="openMarkDone(act)"
            >
              <v-icon icon="mdi-check" size="14" class="mr-1" />
              Done
            </v-btn>
            <v-btn
              size="small"
              variant="text"
              color="error"
              icon="mdi-close"
              title="Cancel activity"
              @click="handleCancelActivity(act)"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- TABS: TIMELINE & ATTACHMENTS -->
    <div class="chatter-tabs-nav">
      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'timeline' }"
        @click="activeTab = 'timeline'"
      >
        <v-icon icon="mdi-history" size="16" class="mr-1" />
        History & Feed ({{ timelineItems.length }})
      </button>

      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'attachments' }"
        @click="activeTab = 'attachments'"
      >
        <v-icon icon="mdi-paperclip" size="16" class="mr-1" />
        Attachments ({{ feed.attachments.length }})
      </button>

      <div class="tabs-spacer" />

      <button
        v-if="activeTab === 'attachments'"
        type="button"
        class="upload-btn"
        :disabled="uploadingFile"
        @click="triggerFileUpload"
      >
        <v-progress-circular v-if="uploadingFile" indeterminate size="14" width="2" class="mr-1" />
        <v-icon v-else icon="mdi-plus" size="16" class="mr-1" />
        Upload file
      </button>
    </div>

    <!-- Hidden file input -->
    <input
      ref="fileInputRef"
      type="file"
      style="display: none"
      @change="onFileSelected"
    />

    <!-- TAB 1: TIMELINE FEED -->
    <div v-if="activeTab === 'timeline'" class="timeline-feed">
      <div v-if="loading && timelineItems.length === 0" class="py-6 text-center text-caption text-medium-emphasis">
        <v-progress-circular indeterminate size="24" width="2" color="primary" class="mr-2" />
        Loading communication feed...
      </div>

      <div v-else-if="timelineItems.length === 0" class="empty-feed">
        <v-icon icon="mdi-forum-outline" size="36" color="#A0AEC0" class="mb-2" />
        <div class="text-body-2 font-weight-medium text-medium-emphasis">No messages or activities yet</div>
        <div class="text-caption text-disabled">Send a message or log a note above to track updates</div>
      </div>

      <div v-else class="timeline-list">
        <div
          v-for="item in timelineItems"
          :key="item.id"
          class="timeline-item"
          :class="`type-${item.type.toLowerCase()}`"
        >
          <!-- Left Avatar / Icon -->
          <div class="item-avatar-box">
            <div class="item-avatar" :class="`avatar-${item.type.toLowerCase()}`">
              {{ item.authorInitials }}
            </div>
          </div>

          <!-- Content Box -->
          <div class="item-content-card">
            <div class="item-header-row">
              <span class="item-author">{{ item.authorName }}</span>
              <span class="item-type-pill" :class="`pill-${item.type.toLowerCase()}`">
                {{ item.title }}
              </span>
              <span class="item-spacer" />
              <span class="item-time">{{ formatDate(item.timestamp) }}</span>
            </div>

            <!-- Body text -->
            <div v-if="item.body" class="item-body">
              {{ item.body }}
            </div>

            <!-- Tracking Changes Pill Row -->
            <div v-if="item.trackingData && Array.isArray(item.trackingData) && item.trackingData.length > 0" class="tracking-diff-list">
              <div v-for="(diff, idx) in item.trackingData" :key="idx" class="tracking-diff-pill">
                <span class="field-name">{{ diff.label || diff.field }}:</span>
                <span class="old-val">{{ diff.oldValue ?? 'None' }}</span>
                <v-icon icon="mdi-arrow-right" size="12" class="mx-1" />
                <span class="new-val">{{ diff.newValue ?? 'None' }}</span>
              </div>
            </div>

            <!-- Mail Attachment Pill -->
            <div v-if="item.hasAttachment && item.attachmentName" class="mail-attachment-chip">
              <v-icon icon="mdi-paperclip" size="14" class="mr-1" />
              <span>{{ item.attachmentName }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- TAB 2: ATTACHMENTS VIEW -->
    <div v-else-if="activeTab === 'attachments'" class="attachments-panel">
      <div v-if="feed.attachments.length === 0" class="empty-attachments">
        <v-icon icon="mdi-paperclip" size="36" color="#A0AEC0" class="mb-2" />
        <div class="text-body-2 font-weight-medium text-medium-emphasis">No attachments yet</div>
        <div class="text-caption text-disabled mb-3">Upload supporting proposals, purchase orders, or technical drawings (max 5MB)</div>
        <button type="button" class="upload-btn" @click="triggerFileUpload">
          <v-icon icon="mdi-upload" size="16" class="mr-1" />
          Choose file to upload
        </button>
      </div>

      <div v-else class="attachments-grid">
        <div v-for="att in feed.attachments" :key="att.id" class="attachment-card">
          <div class="att-icon-box">
            <v-icon :icon="getFileIcon(att.mimeType)" size="26" color="#0F4F9C" />
          </div>

          <div class="att-info-box">
            <div class="att-name" :title="att.fileName">{{ att.fileName }}</div>
            <div class="att-meta">
              {{ formatBytes(att.fileSize) }} • {{ formatDate(att.createdAt) }}
            </div>
            <div class="att-uploader">
              By {{ att.uploadedByName }}
            </div>
          </div>

          <div class="att-actions">
            <button
              type="button"
              class="icon-btn download"
              title="Download file"
              @click="handleDownloadAttachment(att)"
            >
              <v-icon icon="mdi-download" size="18" />
            </button>
            <button
              type="button"
              class="icon-btn delete"
              title="Delete attachment"
              @click="handleDeleteAttachment(att.id)"
            >
              <v-icon icon="mdi-delete-outline" size="18" />
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Modals -->
    <ActivityScheduleModal
      v-model="scheduleModalOpen"
      :document-type="documentType"
      :document-id="documentId"
      :document-number="documentNumber"
      :initial-type-id="initialTypeId"
      @scheduled="loadFeed"
    />

    <ActivityMarkDoneModal
      v-model="markDoneModalOpen"
      :activity="selectedActivity"
      @done="handleActivityDone"
      @done-and-next="handleDoneAndNext"
    />
  </div>
</template>

<style scoped>
.record-chatter-container {
  margin-top: 16px;
  border: 1px solid var(--erp-border, #E2E8F0);
  background-color: var(--erp-surface, #FFFFFF);
  border-radius: var(--erp-radius-lg, 12px);
  padding: 20px;
}

/* TOPBAR */
.chatter-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.chatter-action-btn {
  display: inline-flex;
  align-items: center;
  height: 36px;
  padding: 0 14px;
  border: 1.5px solid #BFC9DA;
  border-radius: var(--erp-radius-md, 8px);
  background-color: var(--erp-surface, #FFFFFF);
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-text-primary, #1A202C);
  cursor: pointer;
  transition: all 0.15s ease;
}

.chatter-action-btn:hover {
  background-color: #EBF3EE;
  border-color: #0F4F9C;
}

.chatter-action-btn.active {
  background-color: #EBF3EE;
  border-color: #0F4F9C;
  color: #0F4F9C;
}

.chatter-action-btn.note-btn.active {
  background-color: #FEF3C7;
  border-color: #D97706;
  color: #92400E;
}

/* Urgency Badges */
.activity-urgency-badges {
  display: flex;
  align-items: center;
  gap: 6px;
}

.urgency-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 8px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 700;
}

.urgency-badge.overdue {
  background-color: #FEE2E2;
  color: #B91C1C;
}

.urgency-badge.today {
  background-color: #FEF3C7;
  color: #B45309;
}

.urgency-badge.upcoming {
  background-color: #EBF3EE;
  color: #0F4F9C;
}

/* COMPOSER */
.chatter-composer {
  border: 1.5px solid #BFC9DA;
  border-radius: var(--erp-radius-md, 8px);
  background-color: var(--erp-surface, #FFFFFF);
  margin-bottom: 16px;
  overflow: hidden;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.05);
}

.chatter-composer.mode-note {
  border-color: #F59E0B;
  background-color: #FFFDF5;
}

.composer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background-color: rgba(0, 0, 0, 0.02);
  border-bottom: 1px solid rgba(0, 0, 0, 0.05);
}

.composer-mode-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary, #4A5568);
  display: flex;
  align-items: center;
}

.mode-note .composer-mode-label {
  color: #92400E;
}

.composer-close-btn {
  background: transparent;
  border: none;
  cursor: pointer;
  color: #718096;
}

.composer-textarea {
  padding: 8px 12px;
  font-size: 14px;
}

.composer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  border-top: 1px solid rgba(0, 0, 0, 0.05);
}

.attach-btn {
  background: transparent;
  border: none;
  cursor: pointer;
  color: #718096;
  display: flex;
  align-items: center;
  padding: 4px;
  border-radius: 4px;
}

.attach-btn:hover {
  background-color: rgba(0, 0, 0, 0.05);
  color: #1A202C;
}

.send-btn {
  text-transform: none !important;
  font-weight: 600;
  border-radius: 6px;
}

/* PLANNED ACTIVITIES STRIP */
.planned-activities-strip {
  background-color: #F8FAFC;
  border: 1px solid #E2E8F0;
  border-radius: var(--erp-radius-md, 8px);
  padding: 12px;
  margin-bottom: 16px;
}

.strip-header {
  display: flex;
  align-items: center;
  margin-bottom: 8px;
  color: #2D3748;
}

.activity-cards-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.activity-card {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  background-color: #FFFFFF;
  border: 1px solid #CBD5E1;
  border-left-width: 4px;
  border-radius: 6px;
  padding: 10px 12px;
}

.activity-card.overdue {
  border-left-color: #EF4444;
}

.activity-card.today {
  border-left-color: #F59E0B;
}

.activity-card.planned {
  border-left-color: #10B981;
}

.activity-icon-col {
  padding-top: 2px;
  color: #475569;
}

.activity-content-col {
  flex: 1;
  min-width: 0;
}

.activity-title-row {
  display: flex;
  gap: 6px;
  font-size: 13px;
  margin-bottom: 4px;
}

.activity-type-name {
  font-weight: 700;
  color: #1E293B;
}

.activity-summary {
  color: #334155;
}

.activity-meta-row {
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 12px;
}

.activity-due {
  display: inline-flex;
  align-items: center;
  font-weight: 600;
}

.activity-due.overdue {
  color: #B91C1C;
}

.activity-due.today {
  color: #B45309;
}

.activity-due.planned {
  color: #047857;
}

.activity-assignee {
  display: inline-flex;
  align-items: center;
  color: #64748B;
}

.activity-note {
  margin-top: 6px;
  padding: 4px 8px;
  font-size: 12px;
  background-color: #F8FAFC;
  border-radius: 4px;
  color: #475569;
}

.activity-actions-col {
  display: flex;
  align-items: center;
}

.done-btn {
  text-transform: none !important;
  font-weight: 600;
  border-radius: 4px;
}

/* TABS NAV */
.chatter-tabs-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid #E2E8F0;
  padding-bottom: 6px;
  margin-bottom: 12px;
}

.tab-btn {
  display: inline-flex;
  align-items: center;
  padding: 6px 12px;
  border: none;
  background: transparent;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 600;
  color: #64748B;
  cursor: pointer;
  transition: all 0.15s ease;
}

.tab-btn:hover {
  background-color: #F1F5F9;
  color: #1E293B;
}

.tab-btn.active {
  background-color: #EBF3EE;
  color: #0F4F9C;
}

.tabs-spacer {
  flex: 1;
}

.upload-btn {
  display: inline-flex;
  align-items: center;
  padding: 5px 12px;
  border: 1.5px solid #BFC9DA;
  border-radius: 6px;
  background-color: #FFFFFF;
  font-size: 12px;
  font-weight: 600;
  color: #0F4F9C;
  cursor: pointer;
}

.upload-btn:hover {
  background-color: #EBF3EE;
}

/* TIMELINE FEED */
.timeline-feed {
  padding-top: 8px;
}

.empty-feed,
.empty-attachments {
  padding: 32px 16px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.timeline-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.timeline-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.item-avatar-box {
  flex-shrink: 0;
}

.item-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  color: #FFFFFF;
  background-color: #64748B;
}

.avatar-note {
  background-color: #D97706;
}

.avatar-message {
  background-color: #0F4F9C;
}

.avatar-tracking {
  background-color: #94A3B8;
}

.avatar-mail {
  background-color: #2563EB;
}

.item-content-card {
  flex: 1;
  background-color: #F8FAFC;
  border: 1px solid #E2E8F0;
  border-radius: 8px;
  padding: 10px 14px;
}

.type-note .item-content-card {
  background-color: #FFFDF5;
  border-color: #FDE68A;
}

.type-tracking .item-content-card {
  background-color: #FAFAFA;
  border-color: #E5E7EB;
}

.item-header-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  flex-wrap: wrap;
}

.item-author {
  font-size: 13px;
  font-weight: 700;
  color: #1E293B;
}

.item-type-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 10px;
}

.pill-note {
  background-color: #FEF3C7;
  color: #92400E;
}

.pill-message {
  background-color: #EBF3EE;
  color: #0F4F9C;
}

.pill-tracking {
  background-color: #E2E8F0;
  color: #475569;
}

.pill-mail {
  background-color: #DBEAFE;
  color: #1E40AF;
}

.item-spacer {
  flex: 1;
}

.item-time {
  font-size: 11px;
  color: #94A3B8;
}

.item-body {
  font-size: 13px;
  color: #334155;
  white-space: pre-wrap;
  line-height: 1.5;
}

/* Tracking diff pill */
.tracking-diff-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.tracking-diff-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  background-color: #FFFFFF;
  border: 1px solid #CBD5E1;
  border-radius: 4px;
  font-size: 11px;
}

.field-name {
  font-weight: 600;
  color: #475569;
  margin-right: 4px;
}

.old-val {
  color: #EF4444;
  text-decoration: line-through;
}

.new-val {
  color: #10B981;
  font-weight: 600;
}

.mail-attachment-chip {
  display: inline-flex;
  align-items: center;
  margin-top: 6px;
  padding: 3px 8px;
  background-color: #EFF6FF;
  border: 1px solid #BFDBFE;
  border-radius: 4px;
  font-size: 11px;
  color: #1E40AF;
}

/* ATTACHMENTS GRID */
.attachments-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 12px;
  padding-top: 8px;
}

.attachment-card {
  display: flex;
  align-items: center;
  gap: 10px;
  background-color: #FFFFFF;
  border: 1px solid #E2E8F0;
  border-radius: 8px;
  padding: 10px 12px;
}

.att-icon-box {
  width: 36px;
  height: 36px;
  background-color: #EBF3EE;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.att-info-box {
  flex: 1;
  min-width: 0;
}

.att-name {
  font-size: 13px;
  font-weight: 600;
  color: #1E293B;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.att-meta {
  font-size: 11px;
  color: #64748B;
}

.att-uploader {
  font-size: 10px;
  color: #94A3B8;
}

.att-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.icon-btn {
  background: transparent;
  border: none;
  padding: 4px;
  border-radius: 4px;
  cursor: pointer;
  color: #64748B;
}

.icon-btn:hover {
  background-color: #F1F5F9;
  color: #1E293B;
}

.icon-btn.delete:hover {
  background-color: #FEE2E2;
  color: #DC2626;
}
</style>
