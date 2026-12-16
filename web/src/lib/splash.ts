import { dayKey, store } from "../store/store";

export const SEEN_KEY = "word-atlas:splash";
export function shouldShowSplash() {
  if (!store.get().settings.startupMotion) return false;
  const h = location.hash.replace(/^#\/?/, "");
  if (h && !h.startsWith("?")) return false; // deep links go straight to content
  try {
    return localStorage.getItem(SEEN_KEY) !== dayKey();
  } catch {
    return true;
  }
}
