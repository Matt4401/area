import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPalette } from './color.ts';
import { seed, specVersion, variant } from './config.ts';
import { renderKotlin, renderTailwindCss, renderTokensCss, type Tokens } from './render.ts';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = join(packageDir, '..', '..');

export const outputs = {
  tokensCss: join(packageDir, 'generated', 'tokens.css'),
  tailwindCss: join(packageDir, 'generated', 'tailwind.css'),
  kotlin: join(
    repoDir,
    'apps/mobile/app/src/main/java/io/github/matt4401/area/ui/theme/AreaTokens.kt',
  ),
};

export function buildTokens(): Tokens {
  return {
    light: buildPalette(seed, variant, specVersion, false),
    dark: buildPalette(seed, variant, specVersion, true),
  };
}

/** Every generated file and its expected content. */
export function render(): [path: string, content: string][] {
  const tokens = buildTokens();
  return [
    [outputs.tokensCss, renderTokensCss(tokens)],
    [outputs.tailwindCss, renderTailwindCss()],
    [outputs.kotlin, renderKotlin(tokens)],
  ];
}

/** Paths whose committed content differs from what the generator produces. */
export function staleOutputs(): string[] {
  return render()
    .filter(([path, content]) => {
      try {
        return readFileSync(path, 'utf8') !== content;
      } catch {
        return true;
      }
    })
    .map(([path]) => relative(repoDir, path));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [path, content] of render()) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    console.log(`wrote ${relative(repoDir, path)}`);
  }
}
