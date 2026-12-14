import { Controller, Get, Logger, NotFoundException, Param, Res } from '@nestjs/common';
import { ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Public } from '@area/auth-kit';
import { type AboutJson, aboutJson, aboutService } from '@area/contracts';
import { createZodDto } from 'nestjs-zod';
import { ApiProblems } from '#modules/gateway/http/api-problems.decorator.ts';
import { CatalogReader } from './catalog.reader.ts';

// The Zod schema stays in @area/contracts; the class only lets Swagger see it.
class AboutJsonDto extends createZodDto(aboutJson) {}

/** `<service>.<hash>.svg`, as built by `iconUrl`. */
const ICON_FILE = /^([a-z][a-z0-9-]*)\.([0-9a-f]{12})\.svg$/;

/** Even an element the sanitizer missed cannot run, load or send anything. */
const ICON_HEADERS = {
  'content-type': 'image/svg+xml; charset=utf-8',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  'x-content-type-options': 'nosniff',
  // The hash is in the URL: a new icon gets a new URL.
  'cache-control': 'public, max-age=31536000, immutable',
} as const;

interface Reply {
  header(name: string, value: string): Reply;
}

/**
 * Service discovery for the clients (ADR-0020, apps/docs/src/reference/about-json.md). No session:
 * the catalogue is the same for everyone, and icons load through `<img>`, which sends no Bearer.
 */
@Public()
@ApiTags('Catalog')
@Controller()
export class CatalogController {
  private readonly logger = new Logger('Catalog');

  constructor(private readonly reader: CatalogReader) {}

  /** Every Service, Action and REAction the clients may offer, with their availability. */
  @Get('about.json')
  @ApiOkResponse({ type: AboutJsonDto })
  async about(): Promise<AboutJson> {
    const services: AboutJson['services'] = [];
    for (const service of await this.reader.services()) {
      const parsed = aboutService.safeParse({
        ...service.manifest,
        // Clients see the scopes; the OAuth2 endpoints are for core only (ADR-0023).
        auth:
          service.manifest.auth.type === 'oauth2'
            ? { type: 'oauth2', scopes: service.manifest.auth.scopes }
            : service.manifest.auth,
        iconUrl: service.iconUrl,
        available: service.available,
        lastSeenAt: service.lastSeenAt.toISOString(),
      });
      // A manifest stored under an older schema is left out rather than breaking the document.
      if (parsed.success) services.push(parsed.data);
      else this.logger.warn(`${service.manifest.name} left out of about.json: invalid`);
    }
    return { schemaVersion: 1, generatedAt: new Date().toISOString(), services };
  }

  /** A service's sanitized icon, served with a CSP that blocks scripts and requests. */
  @Get('catalog/icons/:file')
  @ApiProduces('image/svg+xml')
  @ApiOkResponse({ description: 'The sanitized SVG icon of a service' })
  @ApiProblems({ 404: '`not_found`: no such service, or not its current icon' })
  async icon(
    @Param('file') file: string,
    @Res({ passthrough: true }) reply: Reply,
  ): Promise<string> {
    const [, service, hash] = ICON_FILE.exec(file) ?? [];
    const svg = service && hash ? await this.reader.icon(service, hash) : undefined;
    if (svg === undefined) throw new NotFoundException();
    for (const [name, value] of Object.entries(ICON_HEADERS)) reply.header(name, value);
    return svg;
  }
}
