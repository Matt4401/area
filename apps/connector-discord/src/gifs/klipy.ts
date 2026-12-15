import { ReactionError } from '@area/connector-kit';

/** Longest keyword sent: past this, a search finds nothing better. */
const MAX_QUERY = 100;
const RESULTS = 20;
const TIMEOUT_MS = 10_000;
const ENDPOINT = 'https://api.klipy.com/v2/search';

/** The formats we can post, the best looking first. */
const FORMATS = ['gif', 'mediumgif', 'tinygif'] as const;

/** Parts of KLIPY's Tenor-compatible answer we read (https://docs.klipy.com/migrate-from-tenor/search). */
interface SearchAnswer {
  results?: { media_formats?: Partial<Record<string, { url?: unknown }>> }[];
}

const unavailable = (message: string) => new ReactionError('gif_search_unavailable', message, true);

/**
 * Finds a GIF by keyword on KLIPY, for `discord.send_gif`. Tenor closed its API in June 2026, and
 * GIPHY only allows calls from a user's own device, not from a server. The key travels in the
 * query string, so no error names the address.
 */
export class GifSearch {
  readonly #key: string | undefined;
  readonly #fetcher: typeof fetch;

  constructor(key: string | undefined, fetcher: typeof fetch = fetch) {
    this.#key = key;
    this.#fetcher = fetcher;
  }

  /**
   * The link of a GIF about `keyword`. `seed` picks one of the results: the same seed gives the
   * same one, so a repeated try of a node does not change its mind.
   */
  async find(keyword: string, seed: number): Promise<string> {
    if (!this.#key) {
      throw new ReactionError(
        'gif_search_not_configured',
        'searching GIFs needs KLIPY_API_KEY; a GIF link works without it',
        false,
      );
    }
    const url = new URL(ENDPOINT);
    url.searchParams.set('key', this.#key);
    url.searchParams.set('q', keyword.slice(0, MAX_QUERY));
    url.searchParams.set('limit', String(RESULTS));
    // AREA serves companies: only what fits a workplace.
    url.searchParams.set('contentfilter', 'high');

    let response: Response;
    try {
      response = await this.#fetcher(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: 'error',
      });
    } catch {
      throw unavailable('KLIPY could not be reached');
    }
    if (response.status === 429) {
      throw new ReactionError('gif_search_limited', 'KLIPY is rate limiting us', true);
    }
    if (response.status >= 500) throw unavailable(`KLIPY answered ${response.status}`);
    if (!response.ok) {
      throw new ReactionError('gif_search_refused', `KLIPY answered ${response.status}`, false);
    }

    let answer: SearchAnswer | null;
    try {
      answer = (await response.json()) as SearchAnswer | null;
    } catch {
      throw unavailable('KLIPY sent an unreadable answer');
    }
    const links = (Array.isArray(answer?.results) ? answer.results : [])
      .map((result) =>
        FORMATS.map((format) => result?.media_formats?.[format]?.url).find(
          (link): link is string => typeof link === 'string' && link.startsWith('https://'),
        ),
      )
      .filter((link) => link !== undefined);
    const link = links[seed % links.length];
    if (!link) throw new ReactionError('gif_not_found', 'no GIF matches this keyword', false);
    return link;
  }
}
