import { must, service } from './db.ts';
import { unseal } from './tokens.ts';
import type { Credentials } from './providers/email.ts';

export interface Connection { slot: string; id: string; credentials: Credentials; config: Record<string, string>; status: string }

/** The operator can provide one email service for every workspace that has none of its own: { "kind": "resend", "api_key": "…" }. */
function platformEmail(): Connection | null {
  try {
    const { kind, ...credentials } = JSON.parse(process.env.MARKETING_PLATFORM_EMAIL ?? 'null') as { kind: string } & Credentials;
    return kind ? { slot: 'email', id: kind, credentials, config: {}, status: 'connected' } : null;
  } catch { return null; }
}

export async function connectionFor(workspaceId: string, slot: string): Promise<Connection | null> {
  const row = await must<{ provider: string; config: Record<string, string>; secret_enc: string | null; status: string } | null>(service().from('mk_connections').select('provider, config, secret_enc, status').eq('workspace_id', workspaceId).eq('provider', slot).maybeSingle());
  if (!row || row.status === 'disabled') return slot === 'email' ? platformEmail() : null;
  return { slot, id: row.config.kind ?? slot, credentials: { ...row.config, ...(unseal(row.secret_enc) ?? {}) }, config: row.config, status: row.status };
}
