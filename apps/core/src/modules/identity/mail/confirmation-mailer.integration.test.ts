// The confirmation mail over real SMTP (#119): Mailpit, the same image as compose.dev.yaml, with
// an SMTP login required so a wrong password can be tried. Its HTTP API shows what arrived.
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { type SmtpOptions, ConfirmationMailer } from './confirmation-mailer.ts';

const IMAGE = 'axllent/mailpit:v1.35.0'; // same tag as compose.dev.yaml
const USER = 'area-smtp';
const PASSWORD = 'smtp-password-never-logged';
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.test-confirmation-token.sig';

let mailpit: StartedTestContainer;
let api: string;
let smtp: SmtpOptions;
const logged: string[] = [];

interface Summary {
  ID: string;
  Subject: string;
  From: { Name: string; Address: string };
  To: { Address: string }[];
}

beforeAll(async () => {
  mailpit = await new GenericContainer(IMAGE)
    .withEnvironment({ MP_SMTP_AUTH: `${USER}:${PASSWORD}`, MP_SMTP_AUTH_ALLOW_INSECURE: 'true' })
    .withExposedPorts(1025, 8025)
    .withWaitStrategy(Wait.forHttp('/livez', 8025))
    .start();
  api = `http://${mailpit.getHost()}:${mailpit.getMappedPort(8025)}/api/v1`;
  smtp = {
    host: mailpit.getHost(),
    port: mailpit.getMappedPort(1025),
    secure: false,
    user: USER,
    password: PASSWORD,
    from: 'AREA <no-reply@area.test>',
    webOrigin: 'http://localhost',
  };
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream);
    vi.spyOn(stream, 'write').mockImplementation((chunk, ...rest) => {
      logged.push(String(chunk));
      return write(chunk, ...(rest as []));
    });
  }
});

afterAll(async () => {
  vi.restoreAllMocks();
  await mailpit?.stop();
});

const received = async (to: string) => {
  const { messages } = (await (await fetch(`${api}/messages`)).json()) as { messages: Summary[] };
  const summary = messages.find((m) => m.To.some((r) => r.Address === to));
  if (!summary) return undefined;
  const full = (await (await fetch(`${api}/message/${summary.ID}`)).json()) as {
    Text: string;
    HTML: string;
  };
  return { ...summary, ...full };
};

describe('a confirmation mail', () => {
  test.each([
    ['en', 'ada@example.test', 'Confirm your AREA account', 'This link expires in 24 hours.'],
    ['fr', 'blaise@example.test', 'Confirmez votre compte AREA', 'Ce lien expire dans 24 heures.'],
  ] as const)(
    'in %s reaches Mailpit with the confirmation link',
    async (locale, to, subject, line) => {
      const mailer = new ConfirmationMailer(smtp);
      await mailer.send({ email: to, token: TOKEN, locale });
      mailer.onModuleDestroy();

      const mail = await received(to);
      expect(mail).toMatchObject({ Subject: subject, From: { Address: 'no-reply@area.test' } });
      const link = `http://localhost/confirm?token=${TOKEN}`;
      expect(mail?.Text).toContain(link);
      expect(mail?.Text).toContain(line);
      expect(mail?.HTML).toContain(`href="${link}"`);
    },
  );
});

describe('a failed send', () => {
  test('a wrong SMTP password rejects with a bare error and logs only the reason', async () => {
    const mailer = new ConfirmationMailer({ ...smtp, password: 'wrong-smtp-password' });
    await expect(
      mailer.send({ email: 'carol@example.test', token: TOKEN, locale: 'en' }),
    ).rejects.toThrow(new Error('Confirmation mail not sent'));
    mailer.onModuleDestroy();
    expect(logged.join('')).toMatch(/Confirmation mail not sent: EAUTH/);
    expect(await received('carol@example.test')).toBeUndefined();
  });

  test('an unreachable server rejects too', async () => {
    const mailer = new ConfirmationMailer({ ...smtp, host: '127.0.0.1', port: 1 });
    await expect(
      mailer.send({ email: 'dan@example.test', token: TOKEN, locale: 'en' }),
    ).rejects.toThrow('Confirmation mail not sent');
    mailer.onModuleDestroy();
    expect(logged.join('')).toMatch(/Confirmation mail not sent: ESOCKET/);
  });
});

// Runs last: every send above has logged by now.
test('logs show the outcome, never the link, the address or the SMTP credentials', () => {
  const output = logged.join('');
  expect(output).toMatch(/Confirmation mail sent \(en, /);
  expect(output).toMatch(/Confirmation mail sent \(fr, /);
  for (const secret of [
    TOKEN,
    '/confirm',
    'ada@example.test',
    USER,
    PASSWORD,
    'wrong-smtp-password',
  ]) {
    expect(output).not.toContain(secret);
  }
});
