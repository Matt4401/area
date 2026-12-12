import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { confirmationLink, confirmationMail, type MailLocale } from './confirmation-mail.ts';

export interface SmtpOptions {
  readonly host: string;
  readonly port: number;
  /** TLS from the first byte (465). Otherwise STARTTLS, mandatory when there is a login. */
  readonly secure: boolean;
  readonly user?: string;
  readonly password?: string;
  /** Sender, e.g. `AREA <no-reply@example.com>`. */
  readonly from: string;
  /** Origin of the web client, which serves the /confirm page. */
  readonly webOrigin: string;
}

export interface ConfirmationRequest {
  readonly email: string;
  readonly token: string;
  readonly locale: MailLocale;
}

/** Nodemailer's error code (`EAUTH`, `ECONNECTION`, …): the outcome, never the content. */
const reasonOf = (error: unknown) => {
  const { code, responseCode } = error as { code?: unknown; responseCode?: unknown };
  return [code, responseCode].filter((part) => part !== undefined).join(' ') || 'unknown error';
};

/**
 * Sends the account confirmation mail over SMTP (#119). Lives in `identity`, so it moves with the
 * module when it becomes its own service. Logs the outcome only: never the address, the link
 * (it confirms the account) or the SMTP credentials.
 */
export class ConfirmationMailer implements OnModuleDestroy {
  private readonly logger = new Logger(ConfirmationMailer.name);
  private readonly transport: Transporter;

  constructor(private readonly options: SmtpOptions) {
    const auth =
      options.user && options.password ? { user: options.user, pass: options.password } : undefined;
    this.transport = createTransport({
      host: options.host,
      port: options.port,
      secure: options.secure,
      ...(auth ? { auth } : {}),
      // Credentials only over TLS: without `secure`, STARTTLS is mandatory as soon as there is a
      // login, so a server (or a man in the middle) that does not offer it gets no password.
      // Without a login (Mailpit), plain SMTP stays allowed.
      requireTLS: auth !== undefined && !options.secure,
      // Fail fast: the sign-up response does not wait for the mail, but a hung SMTP server
      // must not pile up sockets.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  async send({ email, token, locale }: ConfirmationRequest): Promise<void> {
    const mail = confirmationMail(locale, confirmationLink(this.options.webOrigin, token));
    try {
      const info = await this.transport.sendMail({ from: this.options.from, to: email, ...mail });
      this.logger.log(`Confirmation mail sent (${locale}, ${info.messageId})`);
    } catch (error) {
      this.logger.error(`Confirmation mail not sent: ${reasonOf(error)}`);
      // A fresh error on purpose: Nodemailer's may carry the SMTP transcript, and Better Auth
      // logs what the mailer throws.
      // eslint-disable-next-line preserve-caught-error -- the cause must not reach the logs
      throw new Error('Confirmation mail not sent');
    }
  }

  onModuleDestroy(): void {
    this.transport.close();
  }
}
