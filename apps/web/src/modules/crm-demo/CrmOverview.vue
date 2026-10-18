<script setup lang="ts">
// CRM Overview Demo
</script>

<template>
  <div class="crm-overview-page pa-6">
    <div class="mb-5">
      <h2 class="page-title mb-1">Customer Relationship Management (CRM)</h2>
      <p class="page-subtitle mb-0">Kelola prospek bisnis, funnel peluang kerja sama, dan aktivitas sales pipeline</p>
    </div>

    <!-- CRM Funnel Cards -->
    <v-row class="mb-5">
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">PROSPEK BARU (LEADS)</span>
          <span class="stat-value d-block">28 Lead</span>
        </div>
      </v-col>
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">TAHAP PENAWARAN</span>
          <span class="stat-value d-block">14 Deal</span>
        </div>
      </v-col>
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">NEGOSIASI KONTRAK</span>
          <span class="stat-value d-block">6 Deal</span>
        </div>
      </v-col>
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">WON / CLOSING BULAN INI</span>
          <span class="stat-value d-block text-success">11 Deal</span>
        </div>
      </v-col>
    </v-row>
  </div>
</template>

<style scoped>
.crm-overview-page {
  max-width: 1200px;
  margin: 0 auto;
}

.page-title {
  font-size: 22px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.page-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.stat-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  box-shadow: var(--erp-shadow-sm);
}

.stat-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--erp-text-muted);
}

.stat-value {
  font-size: 22px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.text-success {
  color: var(--erp-status-success);
}
</style>
