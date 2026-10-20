import { ref, computed } from 'vue';

export interface UsePaginationOptions {
  initialPage?: number;
  initialPageSize?: number;
  total?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
}

export function usePagination(options: UsePaginationOptions = {}) {
  const currentPage = ref(options.initialPage || 1);
  const pageSize = ref(options.initialPageSize || 20);
  const totalItems = ref(options.total || 0);

  const totalPages = computed(() => {
    return Math.max(1, Math.ceil(totalItems.value / pageSize.value));
  });

  const hasNextPage = computed(() => currentPage.value < totalPages.value);
  const hasPreviousPage = computed(() => currentPage.value > 1);

  const startRecord = computed(() => {
    if (totalItems.value === 0) return 0;
    return (currentPage.value - 1) * pageSize.value + 1;
  });

  const endRecord = computed(() => {
    return Math.min(currentPage.value * pageSize.value, totalItems.value);
  });

  function setPage(page: number) {
    const validPage = Math.max(1, Math.min(page, totalPages.value));
    if (currentPage.value !== validPage) {
      currentPage.value = validPage;
      options.onPageChange?.(validPage);
    }
  }

  function setPageSize(size: number) {
    if (pageSize.value !== size) {
      pageSize.value = size;
      currentPage.value = 1;
      options.onPageSizeChange?.(size);
    }
  }

  function nextPage() {
    if (hasNextPage.value) {
      setPage(currentPage.value + 1);
    }
  }

  function previousPage() {
    if (hasPreviousPage.value) {
      setPage(currentPage.value - 1);
    }
  }

  function reset() {
    currentPage.value = 1;
  }

  return {
    currentPage,
    pageSize,
    totalItems,
    totalPages,
    hasNextPage,
    hasPreviousPage,
    startRecord,
    endRecord,
    setPage,
    setPageSize,
    nextPage,
    previousPage,
    reset,
  };
}
