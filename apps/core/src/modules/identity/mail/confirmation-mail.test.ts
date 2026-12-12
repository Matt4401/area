import { describe, expect, test } from 'vitest';
import { confirmationLink, confirmationMail, MAIL_LOCALES } from './confirmation-mail.ts';

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6ImFkYUBleGFtcGxlLnRlc3QifQ.sig-_';
const LINK = confirmationLink('http://localhost', TOKEN);

test('the link opens the web confirmation page with the token, not the API', () => {
  const url = new URL(LINK);
  expect(url.origin + url.pathname).toBe('http://localhost/confirm');
  expect(url.searchParams.get('token')).toBe(TOKEN);
});

test('the link keeps a web origin with a port and escapes the token', () => {
  const url = new URL(confirmationLink('https://area.example:8443', 'a&b=c'));
  expect(url.origin).toBe('https://area.example:8443');
  expect(url.searchParams.get('token')).toBe('a&b=c');
});

describe.each(MAIL_LOCALES)('%s', (locale) => {
  const mail = confirmationMail(locale, LINK);

  test('both versions carry the link and the 24 h expiry', () => {
    expect(mail.text).toContain(LINK);
    expect(mail.html).toContain(`href="${LINK}"`);
    expect(mail.text).toMatch(/24 h/);
    expect(mail.html).toContain(`<html lang="${locale}">`);
  });
});

test('each language has its own wording', () => {
  const en = confirmationMail('en', LINK);
  const fr = confirmationMail('fr', LINK);
  expect(en.subject).toBe('Confirm your AREA account');
  expect(fr.subject).toBe('Confirmez votre compte AREA');
  expect(fr.text).toContain('Ce lien expire dans 24 heures.');
  expect(fr.html).toContain('n&#39;avez pas créé de compte');
});

test('a link with HTML characters cannot break out of the attribute', () => {
  const mail = confirmationMail('en', 'http://localhost/confirm?token="><script>x</script>');
  expect(mail.html).not.toContain('<script>');
  expect(mail.html).toContain('&quot;&gt;&lt;script&gt;');
});
