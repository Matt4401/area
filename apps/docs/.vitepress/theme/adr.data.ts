import { readAdrs, type Adr } from '../adr.ts';

export default {
  watch: ['../../src/adr/*.md'],
  load: () => readAdrs(),
};

// VitePress replaces this module with the loader result; this only types it.
declare const data: Adr[];
export { data };
