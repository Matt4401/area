import { axe } from 'vitest-axe';

/**
 * axe on the whole document (portalled content included). jsdom cannot compute
 * colours: contrast is covered by the design-tokens AA test.
 */
export const audit = () =>
  axe(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
