import { ReactionError } from '@area/connector-kit';
import type { KeyValues } from '@area/contracts';

const bad = (message: string) => new ReactionError('invalid_parameter', message, false);

/** A Discord id (snowflake): 17 to 20 digits. */
const SNOWFLAKE = /^\d{17,20}$/;

/** Longest message Discord accepts from a bot. */
export const MAX_CONTENT = 2000;
/** Longest title and text of a card (Discord's embed limits). */
export const MAX_CARD_TITLE = 256;
export const MAX_CARD_TEXT = 4096;

/**
 * A Discord id taken from the parameters. Parameters may come from earlier nodes
 * (`{{ trigger.authorId }}`), so they are checked before they build a path.
 */
export function snowflakeOf(params: KeyValues, key: string): string {
  const value = params[key];
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !SNOWFLAKE.test(text.trim())) {
    throw bad(`${key} must be a Discord id`);
  }
  return text.trim();
}

/** The text of a message: required, and refused (never cut) past 2000 characters. */
export function contentOf(params: KeyValues): string {
  const value = params.content;
  const text = typeof value === 'number' || typeof value === 'boolean' ? String(value) : value;
  if (typeof text !== 'string' || text.trim() === '') throw bad('content is required');
  if (text.length > MAX_CONTENT) {
    throw new ReactionError(
      'content_too_long',
      `content is longer than ${MAX_CONTENT} characters`,
      false,
    );
  }
  return text;
}

/** An optional text, empty when missing. */
export function optionalTextOf(params: KeyValues, key: string): string {
  const value = params[key];
  return typeof value === 'string' ? value : '';
}

/** A text with a maximum length, trimmed and empty when missing. Refused past it, never cut. */
export function limitedTextOf(params: KeyValues, key: string, max: number): string {
  const value = params[key];
  const text = typeof value === 'number' || typeof value === 'boolean' ? String(value) : value;
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (trimmed.length > max) {
    throw new ReactionError('content_too_long', `${key} is longer than ${max} characters`, false);
  }
  return trimmed;
}

/** Longest link Discord accepts in a card. */
const MAX_URL = 2048;

/** An optional web link, undefined when missing. Discord fetches it, this connector never does. */
export function optionalUrlOf(params: KeyValues, key: string): string | undefined {
  const text = limitedTextOf(params, key, MAX_URL);
  if (text === '') return undefined;
  if (!/^https:\/\/\S+$/i.test(text) || !URL.canParse(text)) {
    throw bad(`${key} must be a link starting with https://`);
  }
  return text;
}

/** Snowflakes compared as numbers: as text, `"9"` sorts after `"10"`. */
export const compareSnowflakes = (a: string, b: string): number => {
  const diff = BigInt(a) - BigInt(b);
  return diff > 0n ? 1 : diff < 0n ? -1 : 0;
};

/** Discord's epoch, the first second of 2015, in ms. */
const DISCORD_EPOCH = 1_420_070_400_000n;

/** The smallest snowflake Discord could give at `date`: every later message is above it. */
export const snowflakeAt = (date: Date): string =>
  ((BigInt(date.getTime()) - DISCORD_EPOCH) << 22n).toString();
