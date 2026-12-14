import { useQuery } from '@tanstack/vue-query';
import { api, unwrap } from './client';

/** Key of the user's OAuth2 connections (#190): invalidate it after a connect or disconnect. */
export const CONNECTIONS_KEY = ['connections'] as const;

/** The user's OAuth2 connections, shared by the Services page and the Builder. */
export const useConnections = () =>
  useQuery({
    queryKey: CONNECTIONS_KEY,
    queryFn: () => unwrap(api.GET('/api/connections')),
  });
