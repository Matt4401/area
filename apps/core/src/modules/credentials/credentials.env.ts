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
};
