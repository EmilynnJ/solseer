import { uuidSchema } from "@soulseer/shared/contracts";
import { useCallback, useState } from "react";
import { useApiData } from "../hooks/use-api";
import { api, dateTime } from "../lib/api";
import { Button, Empty, Loading, Notice } from "./ui";

type SecurityAccount = {
  authUserId: string;
  name: string;
  email: string;
  createdAt: string;
  emailVerified: boolean;
  authRole: string | null;
  profileId: string | null;
  profileRole: string | null;
  hasActiveSession: boolean;
};
type SecurityEvent = {
  id: string;
  authUserId: string;
  eventType: string;
  occurredAt: string;
  observedAt: string;
};
type SecurityResponse = { accounts: SecurityAccount[]; activity: SecurityEvent[] };
const labels: Record<string, string> = {
  auth_account_created: "Auth account created",
  auth_email_verified_observed: "Verified email observed",
  auth_session_observed: "Session observed",
  app_profile_created: "Application profile created",
};

function activityPath(selected: string | null) {
  if (!selected) return "/admin/security/activity";
  return `/admin/security/activity?authUserId=${encodeURIComponent(selected)}`;
}

function yesNo(value: boolean) {
  return value ? "Yes" : "No";
}

function profileLabel(account: SecurityAccount) {
  if (!account.profileId) return "No application profile";
  return account.profileRole;
}

function AccountTable({
  accounts,
  onSelect,
}: {
  accounts: SecurityAccount[];
  onSelect: (authUserId: string) => void;
}) {
  if (!accounts.length) return <Empty title="No matching Auth accounts" />;
  return (
    <div className="table-scroll"><table>
      <thead><tr><th>Account</th><th>Created</th><th>Verified</th><th>Profile</th><th>Auth role</th><th>Active session</th><th /></tr></thead>
      <tbody>{accounts.map((account) => <tr key={account.authUserId}>
        <td>{account.name}<br />{account.email}<br /><small>{account.authUserId}</small></td>
        <td>{dateTime(account.createdAt)}</td>
        <td>{yesNo(account.emailVerified)}</td>
        <td>{profileLabel(account)}</td>
        <td>{account.authRole ?? "—"}</td>
        <td>{yesNo(account.hasActiveSession)}</td>
        <td><button type="button" aria-label={`Activity for ${account.email}`} onClick={() => onSelect(account.authUserId)}>Activity</button></td>
      </tr>)}</tbody>
    </table></div>
  );
}

function EventSubject({
  authUserId,
  onSelect,
}: {
  authUserId: string;
  onSelect: (authUserId: string) => void;
}) {
  if (!uuidSchema.safeParse(authUserId).success) return authUserId;
  return <button type="button" onClick={() => onSelect(authUserId)}>{authUserId}</button>;
}

function EventTable({
  activity,
  onSelect,
}: {
  activity: SecurityEvent[];
  onSelect: (authUserId: string) => void;
}) {
  if (!activity.length) {
    return <Empty title="No observed events yet">The scheduled reconciliation must run before this list is populated.</Empty>;
  }
  return (
    <div className="table-scroll"><table>
      <thead><tr><th>Event</th><th>Auth user ID</th><th>Record timestamp</th><th>Observed at</th></tr></thead>
      <tbody>{activity.map((event) => <tr key={event.id}>
        <td>{labels[event.eventType] ?? event.eventType}</td>
        <td><EventSubject authUserId={event.authUserId} onSelect={onSelect} /></td>
        <td>{dateTime(event.occurredAt)}</td><td>{dateTime(event.observedAt)}</td>
      </tr>)}</tbody>
    </table></div>
  );
}

function SecurityResults({
  data,
  onSelect,
}: {
  data: SecurityResponse;
  onSelect: (authUserId: string) => void;
}) {
  return (
    <>
      <h3>Authentication accounts (latest 100)</h3>
      <AccountTable accounts={data.accounts} onSelect={onSelect} />
      <h3>Observed security events (latest 200)</h3>
      <EventTable activity={data.activity} onSelect={onSelect} />
    </>
  );
}

export function AdminSecurity() {
  const [selected, setSelected] = useState<string | null>(null);
  const load = useCallback(() => api<SecurityResponse>(activityPath(selected)), [selected]);
  const report = useApiData(load, [load]);
  const showResults = Boolean(report.data) && !report.loading && !report.error;
  return (
    <>
      <p className="muted">Auth identities include people who never completed registration. Observed events are reconciled from database records; this is not a complete provider request history.</p>
      <div className="row-actions">
        <Button type="button" onClick={() => void report.refresh()}>Refresh</Button>
        {selected ? <Button type="button" className="secondary" onClick={() => setSelected(null)}>All accounts</Button> : null}
      </div>
      {report.error ? <Notice tone="error">{report.error}</Notice> : null}
      {report.loading ? <Loading label="Loading security activity…" /> : null}
      {showResults && report.data ? <SecurityResults data={report.data} onSelect={setSelected} /> : null}
    </>
  );
}
