import posthog from "posthog-js";
import publicPageContent from "../content/public-pages.json";

const posthogKey = import.meta.env.VITE_POSTHOG_KEY;
const posthogHost = import.meta.env.VITE_POSTHOG_HOST;
const configured = Boolean(posthogKey && posthogHost);

let analyticsAllowed: boolean | undefined;
// undefined means the initial auth session is still being resolved.
let sessionUserId: string | null | undefined;
let lastPath: string | undefined;

function canCapture() {
  return configured && analyticsAllowed === true && sessionUserId !== undefined;
}

if (!configured) {
  // A missing analytics key must not prevent the app or registration loading.
  console.warn("SoulSeer analytics is not configured (VITE_POSTHOG_KEY/HOST).");
}

if (posthogKey && posthogHost) {
  posthog.init(posthogKey, {
    api_host: posthogHost,
    opt_out_capturing_by_default: true,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_exceptions: false,
    disable_session_recording: true,
    save_campaign_params: false,
    before_send(event) {
      if (!event || !canCapture()) return null;
      // The app does not set person properties once. The SDK uses this
      // envelope for initial and session attribution, including raw URLs.
      delete event.$set_once;
      delete event.properties.$set_once;
      for (const key of Object.keys(event.properties)) {
        if (key.startsWith("$session_entry_")) delete event.properties[key];
      }
      delete event.properties.amount_cents;
      delete event.properties.price_cents;
      return event;
    },
    property_denylist: ["$current_url", "$pathname", "$referrer", "$initial_current_url", "$initial_pathname", "$initial_referrer", "$title", "ph_keyword"],
  });
}

const publicPages = new Set(publicPageContent.map(({ slug }) => (slug ? `/${slug}` : "/")));

export function capturePublicPage(pathname: string) {
  if (!canCapture()) return;
  const path = pathname.replace(/\/+$/, "") || "/";
  const page = publicPages.has(path) ? path : /^\/readers\/[^/]+$/.test(path) ? "/readers/:id" : undefined;
  if (!page) { lastPath = undefined; return; }
  if (lastPath === path) return;
  lastPath = path;
  try { posthog.capture("public_page_view", { page }); } catch { /* optional analytics */ }
}

export function setPostHogConsent(allowed: boolean) {
  if (!configured || analyticsAllowed === allowed) return;
  analyticsAllowed = allowed;
  try {
    if (allowed) {
      enableCapture();
    } else {
      lastPath = undefined;
      posthog.opt_out_capturing();
    }
  } catch {
    // Optional analytics must not interrupt essential app functionality.
  }
}

type AuthEvent = "auth_signup_attempt" | "auth_signup_created" | "auth_signin_attempt" | "auth_signin_success" | "auth_verification_requested" | "auth_verification_completed" | "auth_profile_completed" | "auth_flow_failed";

export function captureAuthEvent(event: AuthEvent, identityId?: string, stage?: string) {
  if (!canCapture()) return;
  try {
    // Identify only a session-confirmed account. Signup can return a user id
    // before a session exists, and that unverified id must not become the
    // analytics identity for later public-page views.
    if (identityId && identityId === sessionUserId) identifyAnalyticsUser(identityId);
    posthog.capture(event, stage ? { stage } : {});
  } catch {
    // This is product analytics, never the authoritative security audit.
  }
}

function enableCapture() {
  if (!canCapture()) return;
  // Suppress the SDK opt-in event so identification can happen first.
  posthog.opt_in_capturing({ captureEventName: false });
  if (sessionUserId) identifyAnalyticsUser(sessionUserId);
  capturePublicPage(window.location.pathname);
}

function identifyAnalyticsUser(id: string) {
  if (!canCapture()) return;
  try { posthog.identify(id); } catch { /* optional analytics */ }
}

function shouldClearSignedOutIdentity(id: string | null, previous: string | null | undefined) {
  return !id && (Boolean(previous) || posthog.get_property("$user_state") === "identified");
}

function applyResolvedSession(id: string | null, previous: string | null | undefined) {
  // The SDK persists its user state across reloads. Anonymous visitors can
  // keep their existing ID when there is no authenticated identity to clear.
  if (shouldClearSignedOutIdentity(id, previous)) {
    resetAnalyticsUser();
    if (previous === undefined) capturePublicPage(window.location.pathname);
    return;
  }
  if (previous === undefined) {
    enableCapture();
    return;
  }
  if (!id) return;
  if (previous && previous !== id) {
    resetAnalyticsUser();
    sessionUserId = id;
  }
  identifyAnalyticsUser(id);
}

export function syncAnalyticsSession(id: string | null) {
  if (!configured || id === sessionUserId) return;
  const previous = sessionUserId;
  sessionUserId = id;
  try {
    applyResolvedSession(id, previous);
  } catch { /* optional analytics */ }
}

export function resetAnalyticsUser() {
  // Account deletion can call this before the auth session finishes updating.
  sessionUserId = null;
  lastPath = undefined;
  if (!configured) return;
  try {
    const optedOut = analyticsAllowed === false || posthog.get_explicit_consent_status() === "denied";
    posthog.reset();
    if (analyticsAllowed) posthog.opt_in_capturing({ captureEventName: false });
    else if (optedOut) posthog.opt_out_capturing();
  } catch { /* optional analytics */ }
}

export { posthog };
