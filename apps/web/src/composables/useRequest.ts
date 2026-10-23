import { ref, shallowRef, type Ref } from 'vue';

/** Loading/error state for one API call. The last call wins if several overlap. */
export function useRequest<T, A extends unknown[] = []>(fn: (...args: A) => Promise<T>) {
  const data = shallowRef<T | null>(null) as Ref<T | null>;
  const loading = ref(false);
  const error = ref<string | null>(null);
  let callId = 0;

  async function run(...args: A): Promise<T | null> {
    const id = ++callId;
    loading.value = true;
    error.value = null;
    try {
      const result = await fn(...args);
      if (id === callId) data.value = result;
      return result;
    } catch (err) {
      if (id === callId) error.value = err instanceof Error ? err.message : 'Terjadi kesalahan saat memuat data';
      return null;
    } finally {
      if (id === callId) loading.value = false;
    }
  }

  return { data, loading, error, run };
}
