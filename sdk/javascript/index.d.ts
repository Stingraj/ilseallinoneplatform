export interface Page<T> { data: T[]; total: number; page: number; has_more: boolean }
export type Query = Record<string, string | number | boolean | undefined>;
export interface Contact {
  id: string; email: string | null; phone: string | null; first_name: string | null; last_name: string | null;
  status: string; sms_status: string; whatsapp_status: string; tags: string[]; fields: Record<string, unknown>; [key: string]: unknown;
}
export interface NewContact {
  email?: string; phone?: string; first_name?: string; last_name?: string; tags?: string[]; fields?: Record<string, unknown>;
  /** Only true when the person agreed to get marketing. */
  consent?: boolean; double_opt_in?: boolean; [key: string]: unknown;
}
export interface Item { product_id?: string; title: string; quantity: number; price: number }
export interface Order { id: string | number; email: string; total: number; currency: string; status?: 'paid' | 'pending' | 'refunded' | 'cancelled'; placed_at?: string; cart_id?: string; first_name?: string; last_name?: string; items?: Item[] }
export interface Cart { id: string | number; email: string; total: number; currency: string; url: string; items: Item[] }
export interface Campaign { id: string; name: string; status: string; [key: string]: unknown }
type Row = Record<string, unknown>;

export class MarketingError extends Error { status: number; details: { field: string; problem: string }[] }

export class Marketing {
  constructor(options: { url: string; key: string; fetch?: typeof fetch; retries?: number; timeoutMs?: number });
  me(): Promise<{ workspace: { id: string; name: string }; [key: string]: unknown }>;
  contacts: {
    list(query?: Query): Promise<Page<Contact>>; get(id: string): Promise<Contact>; save(contact: NewContact): Promise<Contact>;
    update(id: string, changes: Row): Promise<Contact>; erase(id: string): Promise<Row>; all(query?: Query): AsyncGenerator<Contact>;
  };
  lists: { list(query?: Query): Promise<Page<Row>> };
  segments: { list(query?: Query): Promise<Page<Row>> };
  campaigns: { list(query?: Query): Promise<Page<Campaign>>; get(id: string): Promise<Campaign>; create(campaign: Row): Promise<Campaign>; send(id: string, options?: { schedule_at?: string }): Promise<Row> };
  products: { list(query?: Query): Promise<Page<Row>>; save(products: Row | Row[]): Promise<Row> };
  orders: { list(query?: Query): Promise<Page<Row>>; save(order: Order): Promise<Row> };
  carts: { save(cart: Cart): Promise<Row> };
  events: { record(event: { email: string; name: string; data?: Row }): Promise<Row> };
  emails: { send(email: { to: string; subject: string; html: string; data?: Row; [key: string]: unknown }): Promise<Row>; get(id: string): Promise<Row> };
  reports: { overview(query?: { from?: string; to?: string }): Promise<Row> };
  request<T = unknown>(method: string, path: string, options?: { query?: Query; body?: unknown }): Promise<T>;
}

export function verifyWebhook(rawBody: string, header: string | null | undefined, secret: string, options?: { toleranceSeconds?: number; now?: number }): boolean;
