import { createDatabase } from "./db";

// Snapshot reconciliation, not a replacement for provider request logs.
// No credentials, session tokens, emails, IPs, or private content are copied.
export async function reconcileSecurityActivity(databaseUrl: string | undefined): Promise<number> {
  const { sql } = createDatabase(databaseUrl);
  const result = await sql`
    WITH observations AS (
      SELECT id::text AS auth_user_id, 'auth_account_created'::text AS event_type,
             id::text AS source_id, "createdAt" AS occurred_at
      FROM neon_auth."user" AS auth_user
      WHERE NOT EXISTS (
        SELECT 1 FROM public.security_activity AS recorded
        WHERE recorded.event_type = 'auth_account_created'
          AND recorded.source_id = auth_user.id::text
      )
      UNION ALL
      SELECT id::text, 'auth_email_verified_observed', id::text, now()
      FROM neon_auth."user" AS verified_user
      WHERE "emailVerified" IS TRUE
        AND NOT EXISTS (
          SELECT 1 FROM public.security_activity AS recorded
          WHERE recorded.event_type = 'auth_email_verified_observed'
            AND recorded.source_id = verified_user.id::text
        )
      UNION ALL
      SELECT "userId"::text, 'auth_session_observed', id::text, "createdAt"
      FROM neon_auth.session AS auth_session
      WHERE NOT EXISTS (
        SELECT 1 FROM public.security_activity AS recorded
        WHERE recorded.event_type = 'auth_session_observed'
          AND recorded.source_id = auth_session.id::text
      )
      UNION ALL
      SELECT neon_auth_user_id::text, 'app_profile_created', id::text, created_at
      FROM public.users AS profile
      WHERE neon_auth_user_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.security_activity AS recorded
          WHERE recorded.event_type = 'app_profile_created'
            AND recorded.source_id = profile.id::text
        )
    ), inserted AS (
      INSERT INTO public.security_activity (auth_user_id, event_type, source_id, occurred_at)
      SELECT auth_user_id, event_type, source_id, occurred_at FROM observations
      WHERE auth_user_id IS NOT NULL AND occurred_at IS NOT NULL
      ON CONFLICT (event_type, source_id) DO NOTHING
      RETURNING id
    )
    SELECT count(*)::int AS inserted FROM inserted
  `;
  return Number(result.rows[0]?.inserted ?? 0);
}
