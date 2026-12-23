/** Shared result shape for the public forms (enquiry, newsletter). */
export interface FormState {
  status: 'idle' | 'success' | 'error';
  message: string;
  fieldErrors?: Record<string, string>;
  /** Echoed back on errors: React resets a form after its action runs, so the fields are refilled from here. */
  values?: Record<string, string>;
}

export const initialFormState: FormState = { status: 'idle', message: '' };

/** What people agree to when they tick the newsletter box. Kept with their consent, so it can be shown later. */
export const NEWSLETTER_WORDING = 'I would like to receive news about new works and exhibitions, and can unsubscribe at any time.';
