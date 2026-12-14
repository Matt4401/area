import { useQuery } from '@tanstack/vue-query';
import { api, unwrap } from './client';

/** about.json, the service catalogue: one query, so every screen shares one cache entry. */
export const useAbout = () =>
  useQuery({
    queryKey: ['about'],
    queryFn: () => unwrap(api.GET('/api/about.json')),
  });
