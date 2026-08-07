export const UPDATE_CHECK_EVENT = "heidin-reseptivihko:check-update";

export function requestUpdateCheck(): void {
  window.dispatchEvent(new Event(UPDATE_CHECK_EVENT));
}
