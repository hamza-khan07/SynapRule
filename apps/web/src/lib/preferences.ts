/**
 * Per-browser interface preferences (localStorage). Nothing here is sent to the API.
 */
export const SIDEBAR_COLLAPSED_KEY = 'synaprule.sidebar.collapsed';
export const PREFERENCES_EVENT = 'synaprule:preferences';

export function readSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Stores the preference and notifies the open shell so it updates immediately. */
export function writeSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // storage unavailable (private mode); the change still applies for this page view
  }
  window.dispatchEvent(new CustomEvent(PREFERENCES_EVENT));
}
