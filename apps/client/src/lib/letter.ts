import { setPostHogConsent } from "./posthog";

// Letter: calls made before the tag in index.html has loaded are queued for it.
type LetterCall = ((command: string, ...args: unknown[]) => void) & { q?: unknown[] };

declare global {
  interface Window {
    lettervisit?: LetterCall;
    soulseerAnalyticsConsent?: boolean;
  }
}

export function letter(command: string, ...args: unknown[]) {
  // Never buffer analytics events from before the visitor opted in.
  if (command !== "consent" && window.soulseerAnalyticsConsent !== true) return;
  try {
    const queue: LetterCall = function (...queued: unknown[]) {
      (queue.q = queue.q ?? []).push(queued);
    };
    window.lettervisit = window.lettervisit ?? queue;
    window.lettervisit(command, ...args);
  } catch {
    // Analytics must never break the app.
  }
}

// The shared HTML template establishes consent before loading analytics. React
// reads that initial choice and listens for changes from Silktide on this page.
export function startLetterConsent() {
  const apply = () => setPostHogConsent(window.soulseerAnalyticsConsent === true);
  window.addEventListener("soulseer:analytics-consent", apply);
  apply();
}
