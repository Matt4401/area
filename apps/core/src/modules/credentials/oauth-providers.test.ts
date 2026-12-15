import type { ManifestAuth } from '@area/contracts';
import { expect, test } from 'vitest';
import { OAuthProvider, OAuthProviders } from './oauth-providers.ts';

const providers = new OAuthProviders({
  allowedHosts: ['accounts.example'],
  clientFor: () => ({ id: 'client-1', secret: 'secret-1' }),
});
const auth = (extra: Partial<Extract<ManifestAuth, { type: 'oauth2' }>> = {}) => ({
  type: 'oauth2' as const,
  scopes: ['mail.read', 'mail.send'],
  authorizationUrl: 'https://accounts.example/authorize',
  tokenUrl: 'https://accounts.example/token',
  ...extra,
});
const consentPage = (provider: ReturnType<OAuthProviders['resolve']>) => {
  if (!(provider instanceof OAuthProvider)) throw new Error('not resolved');
  return provider.authorizationUrl('https://area.example/cb', 'state-1', 'challenge-1');
};
const standard = {
  response_type: 'code',
  client_id: 'client-1',
  redirect_uri: 'https://area.example/cb',
  state: 'state-1',
  code_challenge: 'challenge-1',
  code_challenge_method: 'S256',
  scope: 'mail.read mail.send',
};

test('without authorization parameters, the URL holds the standard ones only', () => {
  expect(Object.fromEntries(consentPage(providers.resolve('demo', auth())).searchParams)).toEqual(
    standard,
  );
});

test("the manifest's authorization parameters are added (Google's offline access)", () => {
  const url = consentPage(
    providers.resolve(
      'demo',
      auth({ authorizationParams: { access_type: 'offline', prompt: 'consent' } }),
    ),
  );
  expect(Object.fromEntries(url.searchParams)).toEqual({
    ...standard,
    access_type: 'offline',
    prompt: 'consent',
  });
});

test('a parameter core sets always wins, even if a manifest slipped one past the schema', () => {
  const url = consentPage(
    providers.resolve(
      'demo',
      auth({
        authorizationParams: { state: 'forged', redirect_uri: 'https://evil.example' } as never,
      }),
    ),
  );
  expect(url.searchParams.get('state')).toBe('state-1');
  expect(url.searchParams.get('redirect_uri')).toBe('https://area.example/cb');
  expect(url.searchParams.getAll('state')).toHaveLength(1);
});
