import { expect, test } from 'vitest';
import { iconHash, sanitizeIcon } from './catalog.icons.ts';

const svg = (body: string, attrs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${attrs}>${body}</svg>`;

test('a plain logo keeps its shapes, gradients and case-sensitive names', () => {
  const logo = svg(
    '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff"/></linearGradient></defs>' +
      '<path d="M0 0h24v24H0z" fill="url(#g)" fill-rule="evenodd"/><circle cx="12" cy="12" r="4"/>',
  );
  const clean = sanitizeIcon(logo)!;
  expect(clean).toContain('viewBox="0 0 24 24"');
  expect(clean).toContain('<linearGradient id="g" gradientUnits="userSpaceOnUse">');
  expect(clean).toContain('fill="url(#g)"');
  expect(clean).toContain('<circle cx="12" cy="12" r="4"');
});

test.each([
  [
    'a script element and its content',
    svg('<script>alert(document.cookie)</script><path d="M0 0"/>'),
  ],
  ['an event handler', svg('<path d="M0 0" onclick="alert(1)"/>', ' onload="alert(1)"')],
  [
    'a foreignObject with HTML',
    svg('<foreignObject><iframe src="https://evil.test"/></foreignObject>'),
  ],
  ['a javascript: link', svg('<a href="javascript:alert(1)"><path d="M0 0"/></a>')],
  ['an external use', svg('<use href="https://evil.test/x.svg#a"/><use xlink:href="data:x"/>')],
  ['an external image', svg('<image href="https://evil.test/track.png"/>')],
  ['an external paint server', svg('<path d="M0 0" fill="url(https://evil.test/#p)"/>')],
  [
    'a style element and attribute',
    svg(
      '<style>@import url(https://evil.test/x.css);</style><path style="fill:url(https://evil.test)"/>',
    ),
  ],
  [
    'an animation that sets an href',
    svg('<set attributeName="href" to="javascript:alert(1)"/><animate onbegin="alert(1)"/>'),
  ],
])('%s is removed', (_, dirty) => {
  const clean = sanitizeIcon(dirty)!;
  expect(clean).toMatch(/^<svg[\s>]/);
  for (const banned of [
    'script',
    'alert',
    'on',
    'evil.test',
    'javascript',
    'href',
    'style',
    'iframe',
    'set ',
    'animate',
  ]) {
    expect(clean.replace(/xmlns="[^"]*"/, '').replace(/<\/?svg[^>]*>/g, ''), banned).not.toMatch(
      new RegExp(`\\b${banned.trim()}`, 'i'),
    );
  }
});

test('something that is not an SVG gives no icon', () => {
  expect(sanitizeIcon('<div>logo</div>')).toBeNull();
  expect(sanitizeIcon('<script>alert(1)</script>')).toBeNull();
  expect(sanitizeIcon('')).toBeNull();
});

test('the hash changes with the icon', () => {
  expect(iconHash('a')).toMatch(/^[0-9a-f]{12}$/);
  expect(iconHash('a')).not.toBe(iconHash('b'));
});
