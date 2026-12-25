import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AdminSecurity } from "../components/admin-security";

const api = vi.hoisted(() => vi.fn());
vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  api,
}));
afterEach(() => { cleanup(); api.mockReset(); });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

it("filters valid subjects, ignores superseded completions, and displays deleted subjects as text", async () => {
  const id = "12345678-1234-4567-8123-123456789abc";
  const deleted = `deleted:${id}`;
  const event = (authUserId: string, eventType: string) => ({
    id: authUserId, authUserId, eventType,
    occurredAt: "2026-10-01T10:00:00Z", observedAt: "2026-10-01T10:00:00Z",
  });
  const report = { accounts: [], activity: [event(id, "Current event"), event(deleted, "Deleted event")] };
  const staleSuccess = deferred<typeof report>();
  const staleFailure = deferred<typeof report>();
  const latest = deferred<typeof report>();
  api.mockResolvedValueOnce(report)
    .mockReturnValueOnce(staleSuccess.promise)
    .mockReturnValueOnce(staleFailure.promise)
    .mockReturnValueOnce(latest.promise);

  render(<AdminSecurity />);
  const subject = await screen.findByRole("button", { name: id });
  expect(screen.getByText(deleted)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: deleted })).not.toBeInTheDocument();
  fireEvent.click(subject);
  expect(api).toHaveBeenLastCalledWith(`/admin/security/activity?authUserId=${id}`);
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  fireEvent.click(screen.getByRole("button", { name: "All accounts" }));

  await act(() => { staleFailure.reject(new Error("Stale error")); });
  expect(screen.getByText("Loading security activity…")).toBeInTheDocument();
  expect(screen.queryByText("Stale error")).not.toBeInTheDocument();
  await act(() => { latest.resolve(report); });
  await act(() => {
    staleSuccess.resolve({ accounts: [], activity: [event(id, "Stale event")] });
  });

  expect(screen.getByText("Current event")).toBeInTheDocument();
  expect(screen.queryByText("Stale event")).not.toBeInTheDocument();
});
