import type { PostHogConfig } from "posthog-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  init: vi.fn<(key: string, config: Partial<PostHogConfig>) => void>(),
  capture: vi.fn(),
  identify: vi.fn(),
  reset: vi.fn(),
  opt_in_capturing: vi.fn(),
  opt_out_capturing: vi.fn(),
  get_property: vi.fn(),
  get_explicit_consent_status: vi.fn(),
}));

vi.mock("posthog-js", () => ({ default: sdk }));
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubEnv("VITE_POSTHOG_KEY", "test-key");
  vi.stubEnv("VITE_POSTHOG_HOST", "https://analytics.example.test");
});
afterEach(() => vi.unstubAllEnvs());

it("identifies the resolved session when consent is granted, before capturing", async () => {
  const { captureAuthEvent, setPostHogConsent, syncAnalyticsSession } = await import("./posthog");
  syncAnalyticsSession("account");
  captureAuthEvent("auth_signin_success", "account");
  expect(sdk.identify).not.toHaveBeenCalled();
  expect(sdk.capture).not.toHaveBeenCalled();

  setPostHogConsent(true);
  expect(sdk.identify).toHaveBeenCalledWith("account");
  expect(sdk.identify).toHaveBeenCalledBefore(sdk.capture);
  expect(sdk.capture).toHaveBeenCalledWith("public_page_view", { page: "/" });
});

it("clears the persisted identity before tracking a signed-out reload", async () => {
  sdk.get_property.mockReturnValue("identified");
  const { setPostHogConsent, syncAnalyticsSession } = await import("./posthog");
  setPostHogConsent(true);
  expect(sdk.capture).not.toHaveBeenCalled();
  syncAnalyticsSession(null);

  expect(sdk.reset).toHaveBeenCalledOnce();
  expect(sdk.reset).toHaveBeenCalledBefore(sdk.opt_in_capturing);
  expect(sdk.reset).toHaveBeenCalledBefore(sdk.capture);
  expect(sdk.identify).not.toHaveBeenCalled();
});

it("keeps consent withdrawn after clearing a signed-out identity", async () => {
  const { setPostHogConsent, syncAnalyticsSession } = await import("./posthog");
  syncAnalyticsSession("account");
  setPostHogConsent(false);
  syncAnalyticsSession(null);

  expect(sdk.reset).toHaveBeenCalledOnce();
  expect(sdk.opt_out_capturing).toHaveBeenCalledTimes(2);
  expect(sdk.opt_out_capturing.mock.invocationCallOrder[1]).toBeGreaterThan(
    sdk.reset.mock.invocationCallOrder[0]!,
  );
  expect(sdk.opt_in_capturing).not.toHaveBeenCalled();
});

it("leaves anonymous IDs intact and removes initial URL attribution from person properties", async () => {
  sdk.get_property.mockReturnValue("anonymous");
  const { setPostHogConsent, syncAnalyticsSession } = await import("./posthog");
  syncAnalyticsSession(null);
  setPostHogConsent(true);
  expect(sdk.reset).not.toHaveBeenCalled();

  const config = sdk.init.mock.calls[0]?.[1];
  expect(config?.before_send).toEqual(expect.any(Function));
  const sanitize = Array.isArray(config?.before_send) ? config.before_send[0] : config?.before_send;
  const result = sanitize?.({
    event: "$identify",
    uuid: "event",
    properties: {
      $session_entry_url: "https://example.test/login?readerInvite=private-token",
      $set_once: { $initial_current_url: "https://example.test/login?readerInvite=private-token" },
      page: "/",
      amount_cents: 2500,
      price_cents: 900,
    },
    $set_once: {
      $initial_current_url: "https://example.test/login?readerInvite=private-token",
      $initial_referrer: "https://example.test/?email=private",
      $initial_utm_content: "private",
      $current_url: "https://example.test/login?readerInvite=private-token",
      utm_content: "private",
    },
  });
  expect(result?.$set_once).toBeUndefined();
  expect(result?.properties).toEqual({ page: "/" });
});

it("records consecutive reader profiles separately while still sending the sanitized page label", async () => {
  const { capturePublicPage, setPostHogConsent, syncAnalyticsSession } = await import("./posthog");
  syncAnalyticsSession(null);
  setPostHogConsent(true);
  sdk.capture.mockClear();

  capturePublicPage("/readers/reader-a");
  capturePublicPage("/readers/reader-a");
  capturePublicPage("/readers/reader-b");

  expect(sdk.capture).toHaveBeenCalledTimes(2);
  expect(sdk.capture).toHaveBeenNthCalledWith(1, "public_page_view", { page: "/readers/:id" });
  expect(sdk.capture).toHaveBeenNthCalledWith(2, "public_page_view", { page: "/readers/:id" });
});

it("does not identify a signup account until the session confirms that user", async () => {
  const { captureAuthEvent, setPostHogConsent, syncAnalyticsSession } = await import("./posthog");
  syncAnalyticsSession(null);
  setPostHogConsent(true);
  sdk.identify.mockClear();
  sdk.capture.mockClear();

  captureAuthEvent("auth_signup_created", "pending-account");
  expect(sdk.identify).not.toHaveBeenCalled();
  expect(sdk.capture).toHaveBeenCalledWith("auth_signup_created", {});

  syncAnalyticsSession("pending-account");
  expect(sdk.identify).toHaveBeenCalledWith("pending-account");
});
