/** Reloads the page without the start screen: the app does it by itself, or somebody waits to go on. See public/start.js. */
export function reloadQuietly(): void {
  try { sessionStorage.setItem('arabic_lab_own_reload', '1'); } catch { /* no storage */ }
  window.location.reload();
}
