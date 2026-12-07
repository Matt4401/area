// Copies Scalar's prebuilt browser bundle to assets/ (gitignored), where create-app.ts serves it.
// The package is a devDependency on purpose: with its Vue dependency tree it adds ~270 MB of
// node_modules, while the runtime only needs this one 4.8 MB file, shipped inside the image.
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('assets', { recursive: true });
cpSync('node_modules/@scalar/api-reference/dist/browser/standalone.js', 'assets/scalar.js');
