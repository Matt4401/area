---
name: area-android-architecture
description: AREA Android client (apps/mobile) code structure and conventions. Use when adding or changing Kotlin code, a screen's state, networking, persistence, dependencies or unit tests in apps/mobile.
---

# AREA Android architecture

Kotlin, Jetpack Compose, Material 3, minSdk 31. Package `io.github.matt4401.area`. Read the code before assuming; the layout below is the pattern to extend, not a spec.

## Layout

- `AreaApp.kt`: `Application` plus `AppContainer`, hand-wired dependencies. No DI framework until the graph outgrows one file. A new singleton is a property on `AppContainer`.
- `server/` (and later one folder per domain): plain Kotlin, no Compose, no Android UI types. Repositories, API clients, parsers.
- `ui/<feature>/`: one screen per file, a `*ViewModel`, a state class. `ui/components/` holds shared building blocks, `ui/theme/` the theme.
- `MainActivity` extends `AppCompatActivity` (per-app locales need it) and hosts navigation.

## State

- One immutable `data class XState` per screen, exposed as `StateFlow` from a `ViewModel`. Derived values are computed properties on the state (`canSubmit`), not stored copies.
- Events go down as ViewModel functions, never as a callback that mutates state from the UI.
- Errors are an enum or sealed type in the state, mapped to strings in the UI. The ViewModel never holds a `Context` or a resource id.
- `viewModelScope` for work tied to the screen; the app scope on `AppContainer` for work that must outlive it (DataStore writes).
- A timed UX step (a minimum display time for a check step) lives in the ViewModel as a parameter (`minStepMs`) so tests set it to 0.

## Persistence and network

- DataStore Preferences behind a small store interface (`DataStoreServerAddressStore`), wrapped by a repository that exposes a `Flow` plus a synchronous `current...` snapshot for the HTTP layer.
- One Ktor client (OkHttp engine), built by `areaHttpClient(engine) { baseUrl }`. Every API call goes through it, so the saved server address applies everywhere. Never build a second client or hard-code a host.
- Cleartext HTTP is allowed in the debug source set only (`src/debug/`), never in main.

## Tests

- Unit tests with fakes: an in-memory store, Ktor `MockEngine`, `kotlinx-coroutines-test`. No mocking library for what a 10-line fake does.
- Every ViewModel has a test that drives the state through its steps. Pure parsing and validation get table-style tests.
- Run: `./gradlew :app:testDebugUnitTest :app:lintDebug` from `apps/mobile`. Both must pass before a commit.

## Dependencies

Versions live in `gradle/libs.versions.toml`; add a library there, never inline in a build file. Prefer what is already used (Ktor, kotlinx-serialization, DataStore) before adding another.

## Strings

All user text in `res/values/strings.xml` and `res/values-fr/strings.xml`, both in the same commit. See `area-android-compose-motion` for accessibility.
