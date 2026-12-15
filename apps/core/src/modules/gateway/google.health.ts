import { Injectable, Logger } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { ConfigService } from '@area/config';

/** Where Better Auth finds Google's keys to verify ID tokens (ADR-0021). */
export const GOOGLE_DISCOVERY_URL = 'https://accounts.google.com/.well-known/openid-configuration';

/**
 * SYS-HEALTH indicator of Google OIDC. Informational: Google sign-in is optional and local
 * login works without it, so an outage is `degraded` (200), never `down` (503). Cached 30 s:
 * probes every few seconds must not hit Google, and the endpoint stays under 1 s.
 */
@Injectable()
export class GoogleHealthIndicator {
  private readonly logger = new Logger('GoogleHealth');

  constructor(
    private readonly health: HealthIndicatorService,
    private readonly config: ConfigService,
  ) {}

  /** `google`: `configured: false` (and not checked) without GOOGLE_CLIENT_ID and _SECRET. */
  check(key = 'google') {
    const configured =
      !!this.config.get<string>('GOOGLE_CLIENT_ID') &&
      !!this.config.get<string>('GOOGLE_CLIENT_SECRET');
    if (!configured) return this.health.check(key).up({ configured: false });
    return this.health
      .check(key)
      .attempt(async ({ signal }) => {
        const res = await fetch(GOOGLE_DISCOVERY_URL, { signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      })
      .withData({ configured: true })
      .withTimeout('500ms')
      .cacheFor('30s')
      .degradedOnFailure()
      .withFailureData((error: unknown) => {
        this.logger.warn(`Google OIDC is unreachable: ${(error as Error).message}`);
        return { message: 'unreachable' };
      });
  }
}
