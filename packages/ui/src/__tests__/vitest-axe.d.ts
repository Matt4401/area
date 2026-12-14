// vitest-axe 0.1.0 augments the pre-v1 `Vi` namespace; Vitest 5 reads the `vitest` module.
import type { AxeMatchers } from 'vitest-axe/matchers';

declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- interface merge
  interface Assertion extends AxeMatchers {}
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- interface merge
  interface AsymmetricMatchersContaining extends AxeMatchers {}
}
