import { describe, expect, test } from 'vitest';
import { appendLogLines, LOG_LINE_MAX, NODE_LOG_LINES_MAX, scrubLogLine } from './logs.js';

const SECRET = 'sk-live-0123456789abcdef';

describe('scrubLogLine', () => {
  test.each([
    `authorization: Bearer ${SECRET}`,
    `Bot ${SECRET}`,
    `GET https://api.example/x?access_token=${SECRET}&page=2`,
    `param text → {"api_key":"${SECRET}"}`,
    `{"refreshToken": "${SECRET}"}`,
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
  ])('hides the secret in %s', (line) => {
    const clean = scrubLogLine(line);
    expect(clean).not.toContain(SECRET);
    expect(clean).not.toMatch(/eyJhbGci/);
    expect(clean).toContain('[redacted]');
  });

  test('keeps an ordinary line as it is', () => {
    const line = 'POST discord.com/api/v10/channels/123/messages → HTTP 503 in 40 ms';
    expect(scrubLogLine(line)).toBe(line);
  });

  test('cuts a long line', () => {
    const clean = scrubLogLine('x'.repeat(LOG_LINE_MAX + 10));
    expect(clean).toHaveLength(LOG_LINE_MAX);
    expect(clean.endsWith('…')).toBe(true);
  });
});

describe('appendLogLines', () => {
  test('appends scrubbed lines', () =>
    expect(appendLogLines(['a'], [`Bearer ${SECRET}`])).toEqual(['a', 'Bearer [redacted]']));

  test('never keeps more than the cap, and says how many were dropped', () => {
    const full = appendLogLines(
      [],
      Array.from({ length: NODE_LOG_LINES_MAX + 5 }, (_, i) => `${i}`),
    );
    expect(full).toHaveLength(NODE_LOG_LINES_MAX);
    expect(full.at(-1)).toBe('6 more lines dropped');
    expect(appendLogLines(full, ['late'])).toEqual(full);
  });
});
