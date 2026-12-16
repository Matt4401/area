import type { ManifestAuth } from '@area/contracts';
import * as oauth from 'oauth4webapi';
import { describe, expect, test } from 'vitest';
import {
  installUrlFromEnv,
  OAuthProvider,
  OAuthProviders,
  withKnownIssuer,
} from './oauth-providers.ts';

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

test('an install URL is used only over https, on an allowed host', () => {
  const installUrl = (value: string | undefined) =>
    new OAuthProviders({
      allowedHosts: ['accounts.example'],
      clientFor: () => undefined,
      installUrlFor: () => value,
    }).installUrl('demo');
  const good = 'https://accounts.example/apps/area/installations/new';
  expect(installUrl(good)).toBe(good);
  for (const bad of [
    undefined,
    'http://accounts.example/apps/area',
    'https://evil.example/apps/area',
    'javascript:alert(1)',
    'not a url',
  ]) {
    expect(installUrl(bad), String(bad)).toBeUndefined();
  }
  expect(installUrlFromEnv('my-service', { OAUTH_MY_SERVICE_INSTALL_URL: good })).toBe(good);
  expect(installUrlFromEnv('my-service', { OAUTH_MY_SERVICE_INSTALL_URL: '' })).toBeUndefined();
});

// GitHub publishes no metadata: its issuer is the origin core configures.
const server: oauth.AuthorizationServer = {
  issuer: 'https://github.com',
  authorization_endpoint: 'https://github.com/login/oauth/authorize',
  token_endpoint: 'https://github.com/login/oauth/access_token',
};
const client: oauth.Client = { client_id: 'Iv1.test' };
const callback = (query: string) =>
  new URL(`http://localhost/api/connections/github/callback?code=abc&state=S1${query}`);
const validate = (query: string) =>
  oauth.validateAuthResponse(server, client, withKnownIssuer(callback(query), server), 'S1');

describe('withKnownIssuer', () => {
  test('a response without iss passes', () => {
    expect(validate('').get('code')).toBe('abc');
  });

  test('GitHub names itself by the folder of its authorize URL (RFC 9207)', () => {
    const iss = `&iss=${encodeURIComponent('https://github.com/login/oauth')}`;
    expect(validate(iss).get('code')).toBe('abc');
    // Without the alias, oauth4webapi refuses it: this is the failure the connect page showed.
    expect(() => oauth.validateAuthResponse(server, client, callback(iss), 'S1')).toThrow(/iss/);
  });

  test('the origin is accepted too', () => {
    expect(validate(`&iss=${encodeURIComponent('https://github.com')}`).get('code')).toBe('abc');
  });

  test('another issuer is still refused: that is the mix-up defence', () => {
    for (const iss of ['https://evil.example', 'https://github.com.evil.example/login/oauth']) {
      expect(() => validate(`&iss=${encodeURIComponent(iss)}`)).toThrow(/iss/);
    }
  });

  test('the callback it was given is left as it was', () => {
    const original = callback(`&iss=${encodeURIComponent('https://github.com/login/oauth')}`);
    withKnownIssuer(original, server);
    expect(original.searchParams.get('iss')).toBe('https://github.com/login/oauth');
  });
});
