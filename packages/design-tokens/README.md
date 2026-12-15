# @area/design-tokens

Material 3 Expressive tokens shared by the web client and the Android app ([ADR-0015](../../apps/docs/src/adr/0015-material-3-design-system-on-reka-ui.md)).

Edit [`src/config.ts`](src/config.ts) (seed colour, shape, type, motion), then regenerate and commit the outputs:

```sh
pnpm --filter @area/design-tokens generate
```

| Output | Used by |
| ------ | ------- |
| `generated/tokens.css` | Plain CSS variables (`--md-sys-color-*`, typescale, shape, motion), light and dark from the system setting |
| `generated/tailwind.css` | Tailwind v4 theme: `bg-primary`, `text-body-large`, `rounded-large`, `ease-spatial-fast`, `motion-spatial-fast`. Tailwind's default colours are removed |
| `apps/mobile/.../ui/theme/AreaTokens.kt` | Compose colour schemes, typography, shapes and springs |

`pnpm test` fails when a listed colour pair is below WCAG AA, or when a generated file is stale.

`@material/material-color-utilities` 0.4.0 ships extensionless ESM imports; `patches/` adds the `.js` extensions until upstream fixes it.
