import { EMAIL_VERIFICATION_TTL_S } from '#modules/identity/auth.ts';
import { locale, type Locale } from '@area/contracts';

/** The product's languages (`@area/contracts`): every one has a mail. */
export const MAIL_LOCALES = locale.options;
export type MailLocale = Locale;

/** The user's language when it is one we write in, English otherwise. */
export const toMailLocale = (value: unknown): MailLocale =>
  MAIL_LOCALES.includes(value as MailLocale) ? (value as MailLocale) : 'en';

export interface Mail {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

const HOURS = EMAIL_VERIFICATION_TTL_S / 3600;

const COPY = {
  en: {
    subject: 'Confirm your AREA account',
    greeting: 'Hello,',
    intro: 'Confirm your email address to finish creating your AREA account:',
    button: 'Confirm my email address',
    expiry: `This link expires in ${HOURS} hours.`,
    ignore: `If you did not create an account, ignore this email: the account is deleted after ${HOURS} hours.`,
  },
  fr: {
    subject: 'Confirmez votre compte AREA',
    greeting: 'Bonjour,',
    intro: 'Confirmez votre adresse e-mail pour terminer la création de votre compte AREA :',
    button: 'Confirmer mon adresse e-mail',
    expiry: `Ce lien expire dans ${HOURS} heures.`,
    ignore: `Si vous n'avez pas créé de compte, ignorez cet e-mail : le compte est supprimé au bout de ${HOURS} heures.`,
  },
} satisfies Record<MailLocale, Record<string, string>>;

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

/**
 * The web client's confirmation page. It POSTs the token itself (#125), so a mail scanner that
 * follows the link does not confirm the account.
 */
export function confirmationLink(webOrigin: string, token: string): string {
  const url = new URL('/confirm', webOrigin);
  url.searchParams.set('token', token);
  return url.toString();
}

/** Plain text and HTML versions of the confirmation mail, in the user's language. */
export function confirmationMail(locale: MailLocale, link: string): Mail {
  const t = COPY[locale];
  const text = [t.greeting, t.intro, link, `${t.expiry} ${t.ignore}`].join('\n\n');
  const html = `<!doctype html>
<html lang="${locale}">
  <body style="font-family: sans-serif; line-height: 1.5; color: #1b1b1f">
    <p>${escapeHtml(t.greeting)}</p>
    <p>${escapeHtml(t.intro)}</p>
    <p><a href="${escapeHtml(link)}" style="display: inline-block; padding: 10px 20px; border-radius: 20px; background: #3f51b5; color: #ffffff; text-decoration: none">${escapeHtml(t.button)}</a></p>
    <p style="font-size: 0.9em">${escapeHtml(link)}</p>
    <p style="font-size: 0.9em; color: #47464f">${escapeHtml(t.expiry)} ${escapeHtml(t.ignore)}</p>
  </body>
</html>
`;
  return { subject: t.subject, text, html };
}
