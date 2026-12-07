// Lints the root-level files (commitlint.config.js, ...), which ESLint 10 resolves
// from the root since it looks up the config next to each file. Workspace packages
// keep their own eslint.config.js.
import base from '@area/eslint-config';
import { globalIgnores } from 'eslint/config';

export default [...base, globalIgnores(['apps/', 'packages/', 'fixtures/'])];
