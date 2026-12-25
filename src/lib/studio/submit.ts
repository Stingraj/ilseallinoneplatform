import type { FormEvent } from 'react';

/**
 * Handles a form in the browser and leaves what was typed in place. React empties a form with an `action` once that
 * action has run, also when the server said no, so a wrong date would cost everything else on the form.
 */
export const submitted = (run: (data: FormData, form: HTMLFormElement) => void) => (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  run(new FormData(event.currentTarget), event.currentTarget);
};
