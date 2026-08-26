import { openUrl } from "@tauri-apps/plugin-opener";
import { runningInTauri } from "./storage";

export const feedbackUrl = "https://github.com/jronimus/heidin-reseptivihko/issues/new/choose";

export async function openFeedback(): Promise<void> {
  if (runningInTauri()) {
    await openUrl(feedbackUrl);
    return;
  }
  window.open(feedbackUrl, "_blank", "noopener,noreferrer");
}
