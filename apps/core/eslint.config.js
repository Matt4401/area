import { coreBoundaries } from '@area/eslint-config/core';
import nest from '@area/eslint-config/nest';
// assets/ holds Scalar's generated bundle (see scripts/copy-scalar.mjs).
export default [
  { ignores: ['assets/'] },
  ...nest,
  ...coreBoundaries(new URL('./src/modules', import.meta.url)),
];
