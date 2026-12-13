import type { IncomingMessage, ServerResponse } from 'node:http';
import { ForbiddenException, Injectable, type NestMiddleware } from '@nestjs/common';
import { ConfigService } from '@area/config';

/** Methods the origin check guards; the OpenAPI spec documents `foreign_origin` on exactly these. */
export const UNSAFE_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF defence for cookie sessions (ADR-0021): an unsafe request whose `Origin` is not the web
 * client is refused. Browsers always send `Origin` on cross-site POSTs, so a page on another site
 * cannot act with the user's cookie, nor log them into the attacker's account. Requests without
 * `Origin` (Android, curl, server-to-server) carry no ambient cookie and pass. Better Auth has the
 * same check in its HTTP router, which our controllers bypass.
 */
@Injectable()
export class OriginCheckMiddleware implements NestMiddleware {
  private readonly webOrigin: string;

  constructor(config: ConfigService) {
    this.webOrigin = new URL(config.getOrThrow<string>('WEB_ORIGIN')).origin;
  }

  use(req: IncomingMessage, _res: ServerResponse, next: (error?: unknown) => void): void {
    const origin = req.headers.origin;
    if (UNSAFE_METHODS.has(req.method ?? '') && origin !== undefined && origin !== this.webOrigin) {
      throw new ForbiddenException({
        code: 'foreign_origin',
        message: 'Cross-site request refused',
      });
    }
    next();
  }
}
