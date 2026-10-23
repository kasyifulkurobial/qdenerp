import { nextTick, onBeforeUnmount, reactive } from 'vue';

/**
 * Tracks which elements currently render their text truncated (scrollWidth > clientWidth), keyed by id.
 * One ResizeObserver serves all tracked elements; call `refresh()` after their text changes
 * (renaming does not resize an element whose width is capped).
 */
export function useTruncation() {
  const truncated = reactive<Record<string, boolean>>({});
  const elements = new Map<string, Element>();
  const ids = new WeakMap<Element, string>();

  const measure = (el: Element) => {
    const id = ids.get(el);
    if (id === undefined) return;
    const value = el.scrollWidth > el.clientWidth + 1;
    if (truncated[id] !== value) truncated[id] = value;
  };

  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((entries) => entries.forEach((e) => measure(e.target))) : null;

  /** Template ref callback: `:ref="(el) => track(id, el)"`. */
  function track(id: string, el: unknown) {
    const current = elements.get(id);
    if (el instanceof Element) {
      if (current === el) return;
      if (current) observer?.unobserve(current);
      elements.set(id, el);
      ids.set(el, id);
      observer?.observe(el);
      measure(el);
    } else if (current) {
      observer?.unobserve(current);
      elements.delete(id);
      delete truncated[id];
    }
  }

  function refresh() {
    nextTick(() => elements.forEach((el) => measure(el)));
  }

  onBeforeUnmount(() => observer?.disconnect());

  return { truncated, track, refresh };
}
