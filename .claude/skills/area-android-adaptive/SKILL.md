---
name: area-android-adaptive
description: Layouts for foldables, tablets and window resizing in the AREA Android client, including the keyboard. Use when a screen must work folded and unfolded, in two panes, in landscape, with the keyboard open, or when fixing a layout bug on a large screen in apps/mobile.
---

# AREA adaptive and foldable layout

Generic guidance is in `android-adaptive` (Google). Where it conflicts with this file, this file wins (see `../UPSTREAM.md`). Test device: Samsung Galaxy Z Fold, folded 1080x2520, unfolded 1968x2184.

## Rules

1. **Use the window, not the screen.** Width comes from `LocalWindowInfo.current.containerSize` (or `currentWindowAdaptiveInfo()`), so split-screen, multi-window and the fold are all covered. Never `Configuration.screenWidthDp` for layout, never a device-name check.
2. **Two panes from 600dp window width** (the Compact to Medium break). Samsung's foldable guidance: split 50:50 on a large screen, and use the whole width. Expose it as a composition local (`LocalTwoPane`) so leaf components can adapt.
3. **Cap a single column** at 480dp and centre it, for forms and text. Never stretch a text field across 1900px.
4. **Pin chrome to the window corner.** Back arrow and language toggle sit at the window's top-left, not at the top-left of a pane or the centred column.
5. **Fold changes are configuration changes.** Folding or unfolding must keep typed text, the current step and the scroll position. State lives in the ViewModel or `rememberSaveable`, never in a plain `remember`.
6. **The keyboard is a layout input.** With the IME open, shrink the hero and headline, keep the primary button above the keyboard and keep a minimum gap (16dp) between a form and its buttons. On a phone, hide secondary cards under the keyboard, but the field keeps its own error text so the error is never lost; on two panes there is room, so keep the info and error card visible.
7. **Don't branch on folded vs unfolded.** Branch on width classes; the posture only matters for tabletop media screens (see `android-adaptive` step 9).

## Checklist before saying a layout is done

- Folded portrait, unfolded, and unfolded with the keyboard open, each with an error message showing.
- EN and FR (FR strings are longer), font scale 100% and 200%, light and dark.
- Fold and unfold mid-flow (state kept).
- Back arrow and language toggle still in the corner in every case.
- Screenshots taken with `area-android-device-loop` rules (only the AREA window).

If a device is not available, say which of these were not checked.
