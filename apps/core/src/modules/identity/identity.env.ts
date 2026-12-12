import { z } from 'zod';

// Keys owned by the identity module, spread into coreEnv. They move with the module when it
// is extracted into its own service (ADR-0006).
export const identityEnv = {
  // Signs cookies and verification tokens, and encrypts the JWT signing keys. 32+ characters.
  BETTER_AUTH_SECRET: z.string().min(32),
  // Public origin of the API, e.g. http://localhost: builds the OAuth callback URLs.
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
  // Origin of the web client: the only origin allowed to send cookie-authenticated requests.
  WEB_ORIGIN: z.url({ protocol: /^https?$/ }),
  // Google OIDC web client. Both or neither: without them, Google login is disabled.
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  // SMTP server of the confirmation mail: any provider (Brevo, Resend, …), or Mailpit locally.
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  // true: TLS from the first byte (port 465). false: STARTTLS when the server offers it (587).
  SMTP_SECURE: z.stringbool().default(false),
  // Both or neither: Mailpit needs no login, real providers do.
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASSWORD: z.string().min(1).optional(),
  // Sender of every mail, e.g. `AREA <no-reply@example.com>`.
  MAIL_FROM: z.string().min(3),
};
