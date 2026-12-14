import { z } from 'zod';
import { parseKeyring } from './token-cipher.ts';

// Keys owned by the credentials module, spread into coreEnv. They move with the module when it
// is extracted into its own service (ADR-0006).
export const credentialsEnv = {
  // AES-256-GCM keys of the stored tokens (ADR-0023): `<version>:<base64 of 32 bytes>`, comma
  // separated; the highest version encrypts. Never in the repository or the database.
  CREDENTIALS_ENCRYPTION_KEYS: z.string().transform((value, ctx) => {
    try {
      return parseKeyring(value);
    } catch (error) {
      ctx.addIssue({ code: 'custom', message: (error as Error).message });
      return z.NEVER;
    }
  }),
  // Public origin of the stack: OAuth2 redirect URIs (<origin>/api/connections/<service>/callback)
  // and the web page the callback returns to. Web and API share it behind Traefik (ADR-0012).
  PUBLIC_URL: z.url({ protocol: /^https?$/ }),
  // Hosts core may send an OAuth2 client secret to, comma separated (ADR-0023): a manifest
  // declaring endpoints elsewhere makes its service not connectable. Empty: none.
  OAUTH_ALLOWED_HOSTS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean),
    )
    .pipe(z.array(z.hostname())),
  // Plus, per service, OAUTH_<SERVICE>_CLIENT_ID and OAUTH_<SERVICE>_CLIENT_SECRET: named after
  // services core does not know at startup, so read by OAuthProviders, not declared here.
};
