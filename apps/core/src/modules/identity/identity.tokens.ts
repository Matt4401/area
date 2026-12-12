/** Injection token of the Better Auth instance. Never exported outside identity. */
export const AUTH = Symbol('AUTH');
/** Injection token of the confirmation mail sender (real SMTP sender: #119). */
export const VERIFICATION_MAILER = Symbol('VERIFICATION_MAILER');
