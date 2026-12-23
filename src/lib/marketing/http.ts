/** Calls to the fixed addresses of known services (Resend, Twilio, Meta…). */
export class ProviderError extends Error {
  /** permanent: trying again cannot help. gone: this address no longer works. */
  permanent: boolean;
  gone: boolean;
  status: number;
  constructor(message: string, options: { permanent?: boolean; gone?: boolean; status?: number } = {}) {
    super(message.slice(0, 500));
    this.permanent = Boolean(options.permanent);
    this.gone = Boolean(options.gone);
    this.status = options.status ?? 0;
  }
}

/** Set on test systems so that no real service is ever called: every request goes to this address instead. */
const sink = () => (process.env.VERCEL_ENV === 'production' ? '' : process.env.MARKETING_API_SINK ?? '');
export const providerUrl = (url: string) => (sink() ? `${sink().replace(/\/$/, '')}/${url.replace(/^https?:\/\//, '')}` : url);

function messageOf(body: unknown, fallback: string): string {
  if (body && typeof body === 'object') {
    const b = body as Record<string, unknown>;
    const error = b.error as Record<string, unknown> | string | undefined;
    const found = (typeof error === 'object' ? error?.message : error) ?? b.message ?? b.Message ?? b.error_description ?? b.detail;
    if (found) return String(found);
  }
  return fallback;
}

export async function api<T = Record<string, unknown>>(url: string, init: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array<ArrayBuffer>; json?: unknown; form?: Record<string, string>; timeoutMs?: number } = {}): Promise<{ data: T; headers: Headers; status: number }> {
  const { json, form, timeoutMs = 20_000, headers = {}, ...rest } = init;
  const body = json !== undefined ? JSON.stringify(json) : form ? new URLSearchParams(form).toString() : rest.body;
  let response: Response;
  try {
    response = await fetch(providerUrl(url), {
      method: rest.method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { accept: 'application/json', ...(json !== undefined ? { 'content-type': 'application/json' } : form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...headers },
      body, signal: AbortSignal.timeout(timeoutMs), cache: 'no-store', redirect: 'error',
    });
  } catch (error) {
    throw new ProviderError(`Could not reach ${new URL(url).hostname}: ${error instanceof Error ? error.message : 'network error'}`);
  }
  const text = await response.text();
  let data: unknown = text;
  try { data = text ? JSON.parse(text) : {}; } catch { /* some services answer in plain text */ }
  if (!response.ok) {
    // 408, 425 and 429 mean "later"; other 4xx answers will not change by themselves.
    const permanent = response.status >= 400 && response.status < 500 && ![408, 425, 429].includes(response.status);
    throw Object.assign(new ProviderError(messageOf(data, `${new URL(url).hostname} answered ${response.status}`), { permanent, status: response.status }), { data });
  }
  return { data: data as T, headers: response.headers, status: response.status };
}
