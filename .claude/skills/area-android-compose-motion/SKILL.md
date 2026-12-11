---
name: area-android-compose-motion
description: Compose UI, Material 3 Expressive look, animation and accessibility for the AREA Android client. Use when building or changing a screen, a transition, an animation, a shape, a string, or anything TalkBack or WCAG related in apps/mobile.
---

# AREA Compose UI and motion

For generic Compose performance see `android-compose-performance`. This skill holds what is specific to AREA and what went wrong before.

## Design source

A UI change starts from the approved mock (`apps/mobile/mocks/<feature>/`, see CLAUDE.md), not from taste. Match it, in light and dark, EN and FR.

## Material 3 Expressive

The BOM's material3 (1.4.0 at the time of writing) has **no public expressive API**. Look and feel is built by hand: `CookieShape` and `WavyProgress` in `ui/components/`, theme tokens in `ui/theme/`. Before assuming an API exists, check that it compiles; do not add an alpha material3 just for one component. Reuse the existing components before drawing a new one.

## Animation rules

These came from janky frames measured on a device.

1. **Transform, don't re-measure.** Animate scale, translation and alpha with `graphicsLayer { ... }` (draw phase). Animating width, height or padding re-measures every frame.
2. **Read animated state late.** Read `State` from `animate*AsState` or an `Animatable` inside `graphicsLayer`, `drawBehind`, `Canvas` or a `layout` block, not in the composable body, or the whole subtree recomposes each frame.
3. **No `BoxWithConstraints` in swapped screens.** It subcomposes and made screen swaps costly. Use a custom `layout` modifier or `LocalWindowInfo.current.containerSize`.
4. **Page transitions are slide-overs on opaque pages.** A cross-fade made back navigation look choppy and then "blinking". Forward slides in from the right with a small parallax on the page below; back reveals the page underneath. No fading.
5. **Morph, don't cut.** Between related states (checking to connected) use `AnimatedContent` with a shared container, a headline slide and a badge pop. Keep decorative shapes (the corner blob) still unless the mock animates them.
6. **Keyboard.** Drive layout from `WindowInsets.imeAnimationTarget.getBottom(density) > 0`. `isImeVisible` only flips after the animation ends, which showed as a delay when closing with the back gesture.
7. **Progress feels alive.** Indeterminate or stepped progress animates its fill with an eased spec and keeps a continuous motion (the wave phase). Each step stays long enough to read (700 ms minimum), the last one longest.
8. **Language switch** does not recreate the activity (`configChanges="locale|layoutDirection"`), so text and layout must animate through the change instead of blinking.

Never write "smooth" in a PR or a message without a measurement (`area-android-device-loop`).

## Text and i18n

- No hard-coded user text. Every string in both `values/strings.xml` and `values-fr/strings.xml`.
- Text uses `sp` and must survive the largest system font scale without clipping or hidden buttons; test at 200%.
- Per-app locale goes through AppCompat `setApplicationLocales` and `res/xml/locales_config.xml`. A new language means both.

## Accessibility (WCAG AA)

- Every interactive element has a touch target of at least 48dp and a role.
- Icons that act have a `contentDescription` from a string resource; decorative ones use `null`.
- Text contrast 4.5:1, large text and icons 3:1, in light and dark. Do not carry meaning by colour alone: an error also has an icon and text.
- State changes are announced: use `liveRegion` on the error and the progress message, and `stateDescription` for a step.
- Reading order follows visual order. Group a label with its field with `semantics(mergeDescendants = true)` when they read as one.
- Check with TalkBack on the device (swipe through the screen), not only by reading code. Say in the PR if it was not done.
