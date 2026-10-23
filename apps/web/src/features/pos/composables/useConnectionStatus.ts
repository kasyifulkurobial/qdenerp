import { onBeforeUnmount, onMounted, ref } from 'vue';

/**
 * Browser connectivity for the online-first register. `navigator.onLine` only says a network exists, so
 * failed requests also flip the flag (via `markOffline`) until the browser reports the network back.
 */
export function useConnectionStatus() {
  const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine);
  const setOnline = () => (online.value = true);
  const setOffline = () => (online.value = false);

  onMounted(() => {
    window.addEventListener('online', setOnline);
    window.addEventListener('offline', setOffline);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('online', setOnline);
    window.removeEventListener('offline', setOffline);
  });

  return { online, markOffline: setOffline, markOnline: setOnline };
}
