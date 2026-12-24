/** Shared by the phone app (src/components/phone) and the routes it talks to (src/app/api/app). */

export const STATUSES = ['Available', 'Reserved', 'Sold', 'On Loan', 'Private', 'Archived'] as const;
export type Status = (typeof STATUSES)[number];
/** Works with these statuses never show on the website, published or not. */
export const HIDDEN_STATUSES: readonly string[] = ['Private', 'Archived'];

export interface WorkFields {
  title: string; dimensions: string | null; medium: string | null; year: number | null; price: number | null; currency: string;
  status: Status; location: string | null; is_public: boolean; is_price_visible: boolean;
}
export interface Work extends WorkFields { id: string; slug: string | null; series: string | null; image_url: string | null; created_at: string }
export interface Reply { id: string; text: string; at: string }
export type EnquiryStatus = 'new' | 'replied' | 'follow_up' | 'closed' | 'spam';
export interface Enquiry { id: string; contact_id: string | null; artwork_id: string | null; name: string; email: string; phone: string | null; message: string; status: EnquiryStatus; created_at: string; replies: Reply[] }
export interface Reminder { id: string; title: string; due_date: string | null; done: boolean; related_type: string | null; related_id: string | null }
export interface OverdueInvoice { id: string; number: string; who: string | null; amount: number; currency: string; due_date: string }
export interface Show { id: string; title: string; venue: string | null; start_date: string | null; end_date: string | null }

export interface PaintingPhoto { id: string; taken_on: string }
/** A painting on the easel: one photo a day. */
export interface Painting { id: string; title: string; started_on: string; days: number; finished_on: string | null; photos: PaintingPhoto[] }
/** When to be reminded of painting. days: 0 is Sunday. at: "10:00" on the phone's own clock. */
export interface PaintingTimes { on: boolean; days: number[]; at: string }
/** Something the helper passes on after a finished task. A question can be answered once. */
export interface HelperNote { id: string; text: string; answer: string | null }
export interface PaintingDesk { paintings: Painting[]; times: PaintingTimes; notes: HelperNote[] }

/** Everything the app keeps on the phone, so that it also works without a signal. */
export interface Snapshot extends PaintingDesk {
  user: { id: string; email: string };
  at: string;
  works: Work[]; enquiries: Enquiry[]; reminders: Reminder[]; invoices: OverdueInvoice[]; shows: Show[];
  /** Whether a reply can be sent from the app. If not, the phone's own mail app is used. */
  mail: { ready: boolean; from: string | null };
  /** The key this website signs notifications with, or null when they are not set up. */
  push: string | null;
  /** A database file that still has to be run, so that screens can say so instead of looking empty. */
  setup: string | null;
}

export type Change =
  | { type: 'work'; id: string; fields: Partial<WorkFields> }
  | { type: 'sold'; id: string; saleId: string; price: number; buyer: string | null; date: string }
  | { type: 'enquiry'; id: string; status: EnquiryStatus }
  | { type: 'reply'; id: string; replyId: string; text: string; /** false: written in the phone's own mail app, only noted here. */ send: boolean }
  | { type: 'reminder'; id: string; title: string; due_date: string | null; related_type: 'contact' | 'artwork' | null; related_id: string | null }
  | { type: 'reminder-done'; id: string; done: boolean }
  | { type: 'reminder-remove'; id: string }
  | { type: 'painting'; id: string; title: string; started_on: string; days: number }
  | { type: 'painting-finish'; id: string; date: string | null }
  | { type: 'painting-remove'; id: string }
  | { type: 'painting-photo-remove'; id: string; photoId: string }
  | { type: 'painting-times'; id: 'times'; on: boolean; days: number[]; at: string }
  | { type: 'note'; id: string; text: string }
  | { type: 'note-answer'; id: string; text: string }
  | { type: 'note-remove'; id: string };

/** retry: the same request may work later, for example when the connection is back. */
export interface Answer { ok: boolean; error?: string; retry?: boolean; work?: Work }
