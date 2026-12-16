import { z } from 'zod';
import { serviceName } from '../catalog/manifest.js';

/** A user's connection to an OAuth2 service (ADR-0023). `revoked`: the user must reconnect. */
export const connectionStatus = z.enum(['connected', 'revoked', 'not_connected']);
export type ConnectionStatus = z.infer<typeof connectionStatus>;

/** `GET /api/connections`: every OAuth2 service of the catalogue, and the user's state with it. */
export const connectionsResponse = z.strictObject({
  connections: z.array(
    z.strictObject({
      service: serviceName,
      status: connectionStatus,
      /** False when the server has no OAuth2 client for it: the client hides Connect. */
      connectable: z.boolean(),
      /**
       * The provider's page where the user chooses what AREA can reach in their account (a GitHub
       * App's repositories). Absent when connecting the account is enough.
       */
      installUrl: z.url({ protocol: /^https$/ }).optional(),
    }),
  ),
});
export type ConnectionsResponse = z.infer<typeof connectionsResponse>;

/**
 * Outcome of a connection, in the `result` query parameter of the web page the OAuth2 callback
 * redirects to (`/connections?service=<name>&result=<result>`).
 */
export const connectionResult = z.enum([
  'connected',
  /** The user refused on the provider's page. */
  'access_denied',
  /** No pending authorization matches: expired, reused, started by someone else, or forged. */
  'invalid_state',
  /** The provider did not give tokens for the code. */
  'exchange_failed',
]);
export type ConnectionResult = z.infer<typeof connectionResult>;
