/** What Supabase Auth says about a code, in words a person can use. */
export const codeProblem = (error: { code?: string; message: string }): string =>
  error.code === 'mfa_verification_failed' || error.code === 'validation_failed' ? 'That code is not right. Codes change every 30 seconds: enter the one that shows now. If it keeps failing, check that the clock of your phone is set automatically.'
  : error.code === 'over_request_rate_limit' ? 'Too many attempts. Wait a minute and try again.'
  : error.code === 'mfa_challenge_expired' ? 'That took too long. Enter the code that shows now.'
  : error.code === 'mfa_totp_enroll_not_enabled' ? 'Authenticator apps are switched off for this website. They are switched on in Supabase, under Authentication, Multi-Factor.'
  : error.message;
