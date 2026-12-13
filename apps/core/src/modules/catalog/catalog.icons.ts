import { createHash } from 'node:crypto';
import sanitizeHtml from 'sanitize-html';

// Icons come from connectors, and an SVG can carry scripts, event handlers and
// requests to other origins (ADR-0020). Only drawing elements and attributes are
// kept; core also serves the result under a CSP that blocks everything else.

const TAGS = [
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'defs',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'title',
  'desc',
];

const ATTRIBUTES = [
  'xmlns',
  'version',
  'viewBox',
  'preserveAspectRatio',
  'width',
  'height',
  'id',
  'd',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'fx',
  'fy',
  'points',
  'transform',
  'opacity',
  'fill',
  'fill-rule',
  'fill-opacity',
  'clip-rule',
  'clip-path',
  'mask',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientUnits',
  'gradientTransform',
  'spreadMethod',
  'clipPathUnits',
  'maskUnits',
  'maskContentUnits',
];

/** `url(#local)` only: `fill="url(https://…)"` would fetch from another origin. */
const SAFE_URL = /^\s*url\(\s*#[\w.-]+\s*\)\s*$/i;

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: TAGS,
  allowedAttributes: { '*': ATTRIBUTES },
  // Case matters in SVG (viewBox, linearGradient).
  parser: { xmlMode: true, lowerCaseTags: false, lowerCaseAttributeNames: false },
  // Their content goes too, not only the tags.
  nonTextTags: ['script', 'style', 'foreignObject', 'textarea', 'noscript'],
  disallowedTagsMode: 'discard',
  transformTags: {
    '*': (tagName, attribs) => ({
      tagName,
      attribs: Object.fromEntries(
        Object.entries(attribs).filter(
          ([, value]) => !/url\s*\(/i.test(value) || SAFE_URL.test(value),
        ),
      ),
    }),
  },
};

/** The icon with only drawing elements left, or null when nothing drawable remains. */
export function sanitizeIcon(svg: string): string | null {
  const clean = sanitizeHtml(svg, OPTIONS).trim();
  return /^<svg[\s>][\s\S]*<\/svg>$/.test(clean) ? clean : null;
}

/** Short content hash: part of the icon URL, so the URL changes with the icon. */
export const iconHash = (svg: string) =>
  createHash('sha256').update(svg).digest('hex').slice(0, 12);

/** Public URL of a service's icon (see CatalogController). */
export const iconUrl = (service: string, hash: string) =>
  `/api/catalog/icons/${service}.${hash}.svg`;
