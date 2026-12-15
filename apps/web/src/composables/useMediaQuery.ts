import { onScopeDispose, ref, type Ref } from 'vue';

/** Whether a CSS media query matches, kept up to date as the window resizes or folds. */
export function useMediaQuery(query: string): Ref<boolean> {
  const matches = ref(false);
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return matches;
  const list = window.matchMedia(query);
  matches.value = list.matches;
  const update = (event: MediaQueryListEvent) => (matches.value = event.matches);
  list.addEventListener('change', update);
  onScopeDispose(() => list.removeEventListener('change', update));
  return matches;
}

/** M3 expanded window class: navigation rail instead of the bottom bar. */
export const WIDE_WINDOW = '(min-width: 840px)';
