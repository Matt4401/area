import { describe, expect, test } from 'vitest';
import { compareSnowflakes, contentOf, snowflakeAt, snowflakeOf } from './params.ts';

describe('params', () => {
  test('a Discord id is 17 to 20 digits, from text or a number', () => {
    expect(snowflakeOf({ c: ' 123456789012345678 ' }, 'c')).toBe('123456789012345678');
    for (const bad of ['', '12', 'abc', '../1', '1234567890123456789012', null, true]) {
      expect(() => snowflakeOf({ c: bad }, 'c')).toThrow(
        expect.objectContaining({ code: 'invalid_parameter' }),
      );
    }
  });

  test('content is required and refused, not cut, past 2000 characters', () => {
    expect(contentOf({ content: 'x'.repeat(2000) })).toHaveLength(2000);
    expect(contentOf({ content: 42 })).toBe('42');
    expect(() => contentOf({ content: '  ' })).toThrow(
      expect.objectContaining({ code: 'invalid_parameter' }),
    );
    expect(() => contentOf({ content: 'x'.repeat(2001) })).toThrow(
      expect.objectContaining({ code: 'content_too_long', retryable: false }),
    );
  });

  test('snowflakes compare as numbers', () => {
    expect(compareSnowflakes('9', '10')).toBe(-1);
    expect(compareSnowflakes('1234567890123456789', '1234567890123456788')).toBe(1);
    expect(compareSnowflakes('5', '5')).toBe(0);
  });

  test('the snowflake of a date is below any message posted after it', () => {
    const at = snowflakeAt(new Date('2024-01-01T00:00:00Z'));
    const later = (BigInt(snowflakeAt(new Date('2024-01-01T00:00:00.001Z'))) + 5n).toString();
    expect(compareSnowflakes(at, later)).toBe(-1);
    expect((BigInt(at) >> 22n) + 1_420_070_400_000n).toBe(
      BigInt(Date.parse('2024-01-01T00:00:00Z')),
    );
  });
});
