import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  HttpCode,
  Inject,
  Logger,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiAcceptedResponse, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '@area/auth-kit';
import { confirmRequest, registerRequest, resendConfirmationRequest } from '@area/contracts';
import { APIError } from 'better-auth/api';
import { createZodDto } from 'nestjs-zod';
import { ApiProblems } from '#modules/gateway/http/api-problems.decorator.ts';
import type { Auth } from './auth.ts';
import { AUTH } from './identity.tokens.ts';
import { MAIL_SENDING_LIMITS } from './login-throttling.ts';

class RegisterDto extends createZodDto(registerRequest) {}
class ConfirmDto extends createZodDto(confirmRequest) {}
class ResendConfirmationDto extends createZodDto(resendConfirmationRequest) {}

const codeOf = (error: unknown) =>
  error instanceof APIError ? (error.body as { code?: string } | undefined)?.code : undefined;

const MAIL_LIMITED = '`too_many_requests`: too many attempts from this client or for this address';

/**
 * Local registration and email confirmation (#125, ADR-0021). Nothing here says whether an email
 * has an account: register and resend answer 202 either way.
 */
@ApiTags('auth')
@Public()
@Controller('auth')
@UseGuards(ThrottlerGuard)
export class RegistrationController {
  private readonly logger = new Logger(RegistrationController.name);

  constructor(@Inject(AUTH) private readonly auth: Auth) {}

  /**
   * Creates an unconfirmed account and mails its confirmation link. An email that already has an
   * account gets the same 202 and no account (Better Auth's answer with confirmation on); a taken
   * username gets 409, or the user could never pick another one.
   */
  @Post('register')
  @HttpCode(202)
  @Throttle(MAIL_SENDING_LIMITS)
  @ApiAcceptedResponse({ description: 'Check your inbox: the confirmation link is valid 24 h' })
  @ApiProblems({
    400: '`validation_failed`',
    403: '`foreign_origin`: cross-site request',
    409: '`username_taken`',
    429: MAIL_LIMITED,
  })
  async register(@Body() { username, email, password, locale }: RegisterDto): Promise<void> {
    try {
      await this.auth.api.signUpEmail({
        body: { email, password, name: username, username, locale },
      });
    } catch (error) {
      if (codeOf(error) === 'USERNAME_IS_ALREADY_TAKEN') {
        throw new ConflictException({ code: 'username_taken', message: 'Username already taken' });
      }
      throw error;
    }
  }

  /**
   * Confirms the account of the token in the mail's link. The web page POSTs it, so a mail
   * scanner following the link confirms nothing. Confirming twice is not an error.
   */
  @Post('confirm')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Account confirmed: the user can log in' })
  @ApiProblems({
    400: '`confirmation_expired` (offer a resend) or `confirmation_invalid`, or `validation_failed`',
    403: '`foreign_origin`: cross-site request',
    429: '`too_many_requests`',
  })
  async confirm(@Body() { token }: ConfirmDto): Promise<void> {
    try {
      await this.auth.api.verifyEmail({ query: { token } });
    } catch (error) {
      if (!(error instanceof APIError)) throw error;
      throw codeOf(error) === 'TOKEN_EXPIRED'
        ? new BadRequestException({
            code: 'confirmation_expired',
            message: 'This confirmation link has expired',
          })
        : new BadRequestException({
            code: 'confirmation_invalid',
            message: 'This confirmation link is not valid',
          });
    }
  }

  /**
   * Mails a new link if the address has an unconfirmed account. Always 202, after the same delay
   * (Better Auth waits at least 500 ms), whatever the address and even if the send fails.
   */
  @Post('confirm/resend')
  @HttpCode(202)
  @Throttle(MAIL_SENDING_LIMITS)
  @ApiAcceptedResponse({
    description: 'If this address needs confirming, a new link is on its way',
  })
  @ApiProblems({
    400: '`validation_failed`',
    403: '`foreign_origin`: cross-site request',
    429: MAIL_LIMITED,
  })
  async resend(@Body() { email }: ResendConfirmationDto): Promise<void> {
    try {
      await this.auth.api.sendVerificationEmail({ body: { email } });
    } catch {
      // Only an existing, unconfirmed account reaches the mailer: an error here would tell the
      // client the address has an account. The mailer has logged the reason already.
      this.logger.warn('Confirmation resend failed; answered 202 anyway');
    }
  }
}
