# Vendored skills

Skills copied from outside this repo. Each was read in full before it was added: no hidden characters, no pipe-to-shell commands, links only to documentation hosts. Nothing is updated automatically; a refresh is a reviewed PR that repeats the reading.

| Skill here | Upstream | Upstream name |
|---|---|---|
| `android-adaptive` | `jetpack-compose/adaptive` | `adaptive` |
| `android-compose-performance` | `jetpack-compose/jetpack-compose-performance` | `jetpack-compose-performance` |
| `android-edge-to-edge` | `system/edge-to-edge` | `edge-to-edge` |
| `android-testing-setup` | `testing/testing-setup` | `testing-setup` |

- **Source**: https://github.com/android/skills (Google LLC), commit `3b5552aefa4cdf0fe5996a002ff4dea7f0e14fe9`, 2026-12-08.
- **Licence**: Apache 2.0, kept next to each skill as `LICENSE.txt`.
- **Reviewed**: 2026-12-11.
- **Local change**: only the `name:` field of each `SKILL.md` (prefixed `android-`). Everything else is upstream.

## Where AREA differs from upstream

Our `area-android-*` skills win when they disagree.

- `android-adaptive` says never to set `android:configChanges`, and assumes Navigation 3. AREA sets `configChanges="locale|layoutDirection"` on purpose, so the language switch animates instead of recreating the activity, and has no navigation library yet. State must still survive rotation and fold changes.
- `android-adaptive` requires Navigation 3 scene strategies for multi-pane layouts. AREA's server screens use a plain two-pane split from 600dp window width (see `area-android-adaptive`).
