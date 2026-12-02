import { defineStore } from 'pinia';
import { ref } from 'vue';
import {
  crmApiService,
  type CrmQueryParams,
  type ActivityQueryParams,
} from '@/features/crm/api/crm.service';
import type {
  CrmRecordListItemDto,
  CrmRecordDetailDto,
  CrmActivityDto,
  CrmStageDto,
  PipelineBoardResponse,
  CrmDashboardMetricsDto,
  LeadConversionRequestDto,
} from '@nusa-erp/core-manifest';

export const useCrmStore = defineStore('crm', () => {
  // Leads state
  const leads = ref<CrmRecordListItemDto[]>([]);
  const leadsMeta = ref({ total: 0, page: 1, limit: 20, totalPages: 1 });

  // Opportunities state
  const opportunities = ref<CrmRecordListItemDto[]>([]);
  const oppsMeta = ref({ total: 0, page: 1, limit: 20, totalPages: 1 });

  // Pipeline board state
  const pipelineBoard = ref<PipelineBoardResponse | null>(null);

  // Detail / Single record state
  const currentRecord = ref<CrmRecordDetailDto | null>(null);

  // Stages state
  const stages = ref<CrmStageDto[]>([]);

  // Dashboard metrics state
  const dashboardMetrics = ref<CrmDashboardMetricsDto | null>(null);

  // Activities state
  const activities = ref<CrmActivityDto[]>([]);
  const activitiesMeta = ref({ total: 0, page: 1, limit: 20, totalPages: 1 });

  // Loading & error
  const isLoading = ref(false);
  const error = ref<string | null>(null);

  // -------------------------------------------------------------
  // LEADS ACTIONS
  // -------------------------------------------------------------
  async function fetchLeads(params?: CrmQueryParams) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.getLeads(params);
      leads.value = res.data;
      leadsMeta.value = res.meta;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not load leads.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchLeadById(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.getLeadById(id);
      currentRecord.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not load the lead.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function createLead(payload: any) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.createLead(payload);
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not create the lead.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function updateLead(id: string, payload: any) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.updateLead(id, payload);
      if (currentRecord.value?.id === id) {
        currentRecord.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not update the lead.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function convertLead(id: string, payload: LeadConversionRequestDto) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.convertLead(id, payload);
      currentRecord.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not convert the lead to an opportunity.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function archiveLead(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.archiveLead(id);
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not archive the lead.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  // -------------------------------------------------------------
  // OPPORTUNITIES ACTIONS
  // -------------------------------------------------------------
  async function fetchOpportunities(params?: CrmQueryParams) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.getOpportunities(params);
      opportunities.value = res.data;
      oppsMeta.value = res.meta;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not load opportunities.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchOpportunityById(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.getOpportunityById(id);
      currentRecord.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not load the opportunity.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function createOpportunity(payload: any) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.createOpportunity(payload);
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not create the opportunity.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function updateOpportunity(id: string, payload: any) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.updateOpportunity(id, payload);
      if (currentRecord.value?.id === id) {
        currentRecord.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not update the opportunity.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function changeOpportunityStage(id: string, targetStageId: string) {
    // Keep snapshot for optimistic rollback
    const boardSnapshot = pipelineBoard.value ? JSON.parse(JSON.stringify(pipelineBoard.value)) : null;

    // Optimistic UI move in pipeline board if present
    if (pipelineBoard.value) {
      let movedOpp: CrmRecordListItemDto | null = null;
      for (const col of pipelineBoard.value.stages) {
        const idx = col.opportunities.findIndex((o) => o.id === id);
        if (idx !== -1) {
          const removed = col.opportunities.splice(idx, 1)[0];
          if (removed) {
            movedOpp = removed;
          }
          col.opportunityCount = Math.max(0, col.opportunityCount - 1);
          break;
        }
      }
      if (movedOpp) {
        const targetCol = pipelineBoard.value.stages.find((c) => c.stage.id === targetStageId);
        if (targetCol) {
          movedOpp.stageId = targetStageId;
          movedOpp.stageName = targetCol.stage.name;
          targetCol.opportunities.unshift(movedOpp);
          targetCol.opportunityCount += 1;
        }
      }
    }

    try {
      const res = await crmApiService.changeOpportunityStage(id, targetStageId);
      if (currentRecord.value?.id === id) {
        currentRecord.value = res;
      }
      return res;
    } catch (err: any) {
      // Rollback optimistic state
      if (boardSnapshot) {
        pipelineBoard.value = boardSnapshot;
      }
      error.value = err.message || 'Could not move the opportunity to that stage.';
      throw err;
    }
  }

  async function markOpportunityWon(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.markOpportunityWon(id);
      if (currentRecord.value?.id === id) {
        currentRecord.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not mark the opportunity as won.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function markOpportunityLost(
    id: string,
    payload: string | { lostReason?: string; lostReasonId?: string; lostReasonDetail?: string },
    kind: 'opportunities' | 'leads' = 'opportunities',
  ) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.markOpportunityLost(id, payload, kind);
      if (currentRecord.value?.id === id) {
        currentRecord.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not mark the opportunity as lost.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function reopenOpportunity(id: string, kind: 'opportunities' | 'leads' = 'opportunities') {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.reopenOpportunity(id, kind);
      if (currentRecord.value?.id === id) {
        currentRecord.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not reopen the opportunity.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function archiveOpportunity(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.archiveOpportunity(id);
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not archive the opportunity.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  // -------------------------------------------------------------
  // PIPELINE BOARD
  // -------------------------------------------------------------
  async function fetchPipeline(params?: { teamId?: string; myOnly?: boolean }) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.getPipeline(params);
      pipelineBoard.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not load the pipeline.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  // -------------------------------------------------------------
  // ACTIVITIES ACTIONS
  // -------------------------------------------------------------
  async function fetchActivities(params?: ActivityQueryParams) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.getActivities(params);
      activities.value = res.data;
      activitiesMeta.value = res.meta;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not load activities.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function createActivity(payload: any) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.createActivity(payload);
      // Append to record's activity timeline if active
      if (currentRecord.value && currentRecord.value.id === res.crmRecordId) {
        if (!currentRecord.value.activities) currentRecord.value.activities = [];
        currentRecord.value.activities.unshift(res);
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not create the activity.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function updateActivity(id: string, payload: any) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.updateActivity(id, payload);
      // Update in activity list
      const idx = activities.value.findIndex((a) => a.id === id);
      if (idx !== -1) activities.value[idx] = res;
      // Update in currentRecord timeline
      if (currentRecord.value?.activities) {
        const cIdx = currentRecord.value.activities.findIndex((a) => a.id === id);
        if (cIdx !== -1) currentRecord.value.activities[cIdx] = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not update the activity.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  // -------------------------------------------------------------
  // STAGES ACTIONS
  // -------------------------------------------------------------
  async function fetchStages() {
    try {
      const res = await crmApiService.getStages();
      stages.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not load pipeline stages.';
      throw err;
    }
  }

  async function createStage(payload: any) {
    try {
      const res = await crmApiService.createStage(payload);
      await fetchStages();
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not create the stage.';
      throw err;
    }
  }

  async function updateStage(id: string, payload: any) {
    try {
      const res = await crmApiService.updateStage(id, payload);
      await fetchStages();
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not update the stage.';
      throw err;
    }
  }

  async function deleteStage(id: string) {
    try {
      const res = await crmApiService.deleteStage(id);
      await fetchStages();
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not delete the stage.';
      throw err;
    }
  }

  // -------------------------------------------------------------
  // DASHBOARD / REPORTING
  // -------------------------------------------------------------
  async function fetchDashboard() {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await crmApiService.getDashboard();
      dashboardMetrics.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Could not load the CRM overview.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  return {
    leads,
    leadsMeta,
    opportunities,
    oppsMeta,
    pipelineBoard,
    currentRecord,
    stages,
    dashboardMetrics,
    activities,
    activitiesMeta,
    isLoading,
    error,
    // Actions
    fetchLeads,
    fetchLeadById,
    createLead,
    updateLead,
    convertLead,
    archiveLead,
    fetchOpportunities,
    fetchOpportunityById,
    createOpportunity,
    updateOpportunity,
    changeOpportunityStage,
    markOpportunityWon,
    markOpportunityLost,
    reopenOpportunity,
    archiveOpportunity,
    fetchPipeline,
    fetchActivities,
    createActivity,
    updateActivity,
    fetchStages,
    createStage,
    updateStage,
    deleteStage,
    fetchDashboard,
  };
});
