import { QueryClient } from '@tanstack/vue-query';
import { ApiError } from './client';

/** Server state for the whole app (ADR-0003). One instance, shared with the router guard. */
export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // A 4xx will not change by retrying; network and 5xx errors get one more try.
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 1,
      },
    },
  });
}
