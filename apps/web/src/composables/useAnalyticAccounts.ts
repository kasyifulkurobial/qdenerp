import { ref } from 'vue';
import type { AnalyticAccountDto } from '@nusa-erp/core-manifest';
import { analyticApiService } from '@/features/accounting/api/analytic.service';

/**
 * Active analytic accounts for the line pickers. Empty when Accounting is not installed or the user cannot
 * read it: the pickers then stay hidden and documents work as before.
 */
export function useAnalyticAccounts() {
  const accounts = ref<AnalyticAccountDto[]>([]);
  async function load() {
    try {
      accounts.value = await analyticApiService.listAccounts();
    } catch {
      accounts.value = [];
    }
  }
  return { accounts, load };
}
