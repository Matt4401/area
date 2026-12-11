---
status: proposed
date: 2026-11-27
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: —
---

# ADR-0007: Android client technology

> **Decision:** the Android app is **native Kotlin with Jetpack Compose**, built with Gradle and generated from the server's OpenAPI description.
> **Why:** the mobile scope is small (list, toggle, history), and native Compose gives the best accessibility, the simplest APK build and no shared-runtime risk. Code sharing with the web client has little value here.

## Context

Mobile is deliberately limited by the subject: it **lists workflows, enables or disables them, and shows what they did**. There is **no building on mobile** (the Builder is web only). The MVP scope ([mvp.md](../mvp.md)) is:

- configure the server address;
- log in (local or Google);
- list workflows and toggle them;
- see recent runs and their status.

Requirements from the subject that weigh on the choice:

- **Android** is mandatory; iOS is an optional bonus.
- **WCAG AA** on both clients, with a committed audit report.
- **Two languages** (French, English) on the whole main flow.
- **Installable APK** produced by the Docker Compose build (`apk-builder` container).
- **OIDC and OAuth 2.0** on mobile, with the same hardening as web if SEC-AUTH is selected (exact redirect allow list, code interception mitigated).
- Business logic stays on the server; the client only does presentation.
- The API client comes from the OpenAPI description ([ADR-0002](0002-backend-framework.md)). No language is shared with the back end either way.

## Decision drivers

1. **Accessibility**: WCAG AA reachable with first-class tooling (TalkBack, automated checks).
2. **Reproducible APK build**: one command in CI and in Docker, no extra toolchain to maintain.
3. **Auth on mobile**: system-browser OIDC with PKCE is supported by a maintained library.
4. **Team effort**: the app is small, so setup cost matters more than long-term reuse.
5. **Fit with the scope**: no need for a rich cross-platform UI; iOS is only a bonus.

## Evidence

> ⚠️ **Gap:** no mobile spike is recorded yet. The subject requires selection documents "backed by exploratory code". Before this ADR moves to `accepted`, the PoC in [Confirmation](#confirmation) must be done and its results added here.

## Options compared

|                              | **Kotlin + Compose** | Kotlin + XML Views | Flutter       | React Native  | PWA / Capacitor (reuse Vue) |
| :--------------------------- | :------------------- | :----------------- | :------------ | :------------ | :-------------------------- |
| 1. Accessibility             | 🟢 **Native, TalkBack** | 🟢 Native          | 🟡 Own semantics tree | 🟡 Bridge to native | 🟡 Web a11y in a WebView |
| 2. APK build                 | 🟢 **Gradle only**   | 🟢 Gradle only     | 🟡 Flutter SDK + Gradle | 🟡 Node + Gradle | 🟡 Node + Gradle          |
| 3. Mobile OIDC (PKCE)        | 🟢 **AppAuth**       | 🟢 AppAuth         | 🟡 Plugin     | 🟡 Plugin     | 🔴 WebView limits, custom handling |
| 4. Team effort               | 🟡 **New language (Kotlin)** | 🟡 Kotlin, more boilerplate | 🔴 New language (Dart) | 🟢 TypeScript | 🟢 Reuses Vue              |
| 5. Fit with the scope        | 🟢 **Yes**           | 🟡 Legacy style    | 🟡 Overkill   | 🟡 Overkill   | 🔴 Weak for "Android app"   |
| iOS bonus later              | 🔴 No                | 🔴 No              | 🟢 Yes        | 🟢 Yes        | 🟢 Yes                      |
| Secure token storage (Keystore) | 🟢 **Direct API**  | 🟢 Direct API      | 🟡 Plugin     | 🟡 Plugin     | 🟡 Plugin                   |

- **Kotlin + Jetpack Compose**: Google's current UI toolkit. Accessibility semantics, `stringResource` i18n (`res/values-fr`), Material 3, ViewModel and Navigation are all official. OpenAPI client generation exists for Kotlin. The only cost is Kotlin, which is new to part of the team.
- **Kotlin + XML Views**: same platform, older and more verbose. No reason to pick it for a new app.
- **Flutter**: good cross-platform story, but adds the Dart language and the Flutter SDK to CI and to the APK container, and draws its own widgets, so accessibility is mediated by Flutter's semantics layer. The benefit (iOS) is optional.
- **React Native**: TypeScript is familiar, but the shared language does not give shared code: the API client is generated and the UI is separate. It adds Metro, Node and Gradle to the build.
- **PWA / Capacitor**: would reuse the Vue app, but the subject asks for an **Android mobile client** that is installable and configurable. The Builder-free scope is small, yet a WebView wrapper makes the secure OIDC redirect harder and the web a11y audit would cover both clients as one, which hides mobile-specific issues. Rejected.

## Decision

### Stack

| Layer          | Choice                                          | Why                                                    |
| -------------- | ----------------------------------------------- | ------------------------------------------------------ |
| Language       | Kotlin                                          | Android's first-class language                         |
| UI             | Jetpack Compose + Material 3                    | Official, accessibility semantics built in             |
| Architecture   | Single activity, ViewModel + `StateFlow`        | Presentation only; no business logic                   |
| Navigation     | Navigation Compose                              | Official                                               |
| API client     | Generated from the OpenAPI description          | No hand-written request types, drift caught at build   |
| HTTP           | OkHttp (through the generated client)           | Standard, supports configurable base URL              |
| Auth (OIDC)    | AppAuth for Android (system browser, PKCE)      | No credentials in a WebView, code interception mitigated |
| Token storage  | AES-GCM key in the **Android Keystore**, encrypted token in DataStore | Session token never in plain preferences; the key cannot leave the device (see [Security](#security)) |
| i18n           | Android string resources (`en`, `fr`)           | Official; lint rejects hard-coded strings              |
| Build          | Gradle, run in the `apk-builder` container      | One command, reproducible APK                          |
| Min SDK        | API 31 ([ADR-0013](0013-android-min-sdk.md))    | Fewer compat paths; coverage trade-off in the ADR      |

> **Google login amended by [ADR-0019](0019-authentication-with-better-auth.md):** "Sign in with Google" goes through **Credential Manager**, which returns a Google ID token that `core` verifies. AppAuth stays the choice for other OAuth flows in a browser.

### Rules

| Topic          | Rule                                                                                                      |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| Business logic | None on the client. Workflow validity and run status come from the server.                                |
| Server address | User-configurable at first launch and in settings; cleartext HTTP allowed only for a user-set local address in debug builds. |
| Catalogue      | Workflows are displayed from API data; no service or node type is hard-coded.                             |
| Text           | Every visible string is an Android resource, in `en` and `fr`. Android lint fails on hard-coded text.      |
| Accessibility  | Content descriptions, 48 dp touch targets, contrast checked, Accessibility Scanner and TalkBack on the main flow. |
| No Builder     | Mobile has no editing screen for workflows, nodes or mappings.                                             |

## Security

The phone holds a **session token that lets anyone call the AREA API as the user**: list workflows, turn them on or off, read run history. The risks are: another app or a person with the phone reading that token, a malicious app intercepting the login redirect, and the app talking to a server over plain HTTP because the address is user-configurable.

### Token storage: Android Keystore

The **Android Keystore** stores cryptographic keys in a system service, backed by the device's secure hardware (TEE, or StrongBox when available). Keys created there are **non-exportable**: the app can ask the Keystore to encrypt or decrypt, but never gets the key bytes, and neither does anyone who copies the app's files.

How the app uses it:

1. On first login, the app creates an **AES-256-GCM key** in the Keystore (`KeyGenParameterSpec`, purpose encrypt/decrypt, StrongBox requested and falling back to TEE if absent).
2. The session token is encrypted with that key. Only the **ciphertext and IV** are written to DataStore in the app's private storage.
3. To call the API, the app reads the ciphertext and asks the Keystore to decrypt it. GCM detects any change to the stored bytes.
4. On logout, the ciphertext is deleted and the server session is revoked.

| Threat | Without Keystore | With Keystore |
| ------ | ---------------- | ------------- |
| Rooted phone or forensic copy of `/data/data/<app>` | Token readable in plain preferences | Only ciphertext; the key stays in secure hardware |
| Device backup restored on another phone | Token travels with the backup | Ciphertext is useless without the key, which is never backed up. The token file is also excluded from backups (`dataExtractionRules`) |
| Another app on the phone | Blocked by the sandbox already | Same, plus encryption |

**Why not `EncryptedSharedPreferences`.** The `androidx.security:security-crypto` library that provided it is deprecated by Google. We use the Keystore directly (a small wrapper of ~50 lines), or Tink with a Keystore master key if the wrapper proves fragile in the PoC.

**Known limit.** On some devices the Keystore key is lost after a screen-lock change or an OS update, or behaves differently across vendors. In that case decryption fails, and the app clears storage and asks the user to log in again. It never falls back to plain storage.

| Aspect          | Content |
| --------------- | ------- |
| Attack surface  | Stored session token, OIDC redirect, network link to a user-chosen server. |
| What we get     | **Keystore**: non-exportable keys in secure hardware (above). **App sandbox**: other apps cannot read our files. **AppAuth**: login in the system browser (Custom Tabs), so the app never sees the Google password, and **PKCE** so an intercepted authorization code cannot be exchanged. |
| What we must do | **Redirect URI**: an **App Link** (`https://` URL verified with `assetlinks.json`) rather than a custom scheme, which another app can register to intercept the redirect; exact redirect URI registered on the server (SEC-AUTH). `state` checked on return, so an unsolicited or replayed callback is refused. **Network**: `network_security_config.xml` disables cleartext traffic in release builds; HTTP is allowed only for a user-set local address in debug builds (Rules › Server address). **Logs**: no token or `Authorization` header in Logcat; OkHttp logging off in release. **Release build**: R8 enabled, `android:debuggable=false`. |
| Residual risks  | A fully compromised (rooted + hooked) phone can call the Keystore through our app while it runs: the Keystore protects the key, not a running process. No certificate pinning, because the server address is user-configurable. The user can point the app at a malicious server; the app only sends that server its own session token. |
| Related features | SEC-AUTH (same hardening as web), SEC-DEPS (Gradle dependency scan). |

## Consequences

**Good**

- Best accessibility tooling and the least abstraction between code and what TalkBack reads.
- The APK is built by Gradle alone, simple to run in CI and in Docker Compose.
- Secure OIDC with PKCE through the system browser, using a maintained library.
- Small app, so a single native codebase stays easy to review.

**Bad**

- Kotlin and Compose are a learning cost for members who did not use them.
- No code sharing with the web client or the back end; the API contract is the only link.
- **iOS would be a full rewrite** (or a move to Kotlin Multiplatform). Accepted because iOS is only a bonus.
- Android toolchain (SDK, Gradle caches) makes the `apk-builder` image large and the first CI build slow.

## Confirmation

The decision holds only if all of these pass in a PoC. Otherwise, revisit (Flutter is the first alternative if iOS becomes a goal).

- [ ] **Build**: `docker compose` produces an installable APK from a fresh clone, with no manual step.
- [ ] **Server address**: the app reaches a server whose address is entered at runtime.
- [ ] **OIDC**: Google login through the system browser with PKCE; a replayed callback is refused.
- [ ] **Core flow**: list workflows, toggle one, see recent runs; data comes from the generated client.
- [ ] **Contracts**: change a field in the OpenAPI description; the Android build fails.
- [ ] **i18n**: switch the device language between French and English; no untranslated string.
- [ ] **Accessibility**: Accessibility Scanner reports no blocking issue and the main flow is usable with TalkBack.
- [ ] **Keystore**: after login, `adb shell run-as <app>` shows only ciphertext in the app's storage; the key is listed in the Keystore as non-exportable (`isInsideSecureHardware` true on a real device).
- [ ] **Tampering**: changing one byte of the stored ciphertext makes the app log the user out cleanly instead of crashing or using a corrupted token.
- [ ] **Cleartext**: a release build refuses an `http://` server address that is not local.
- [ ] **Redirect interception**: a second app declaring the same redirect cannot receive the login callback (App Link verified).

## Related

- [ADR-0002: Back-end framework](0002-backend-framework.md), [ADR-0003: Web front-end framework](0003-frontend-framework.md).
- [MVP scope](../mvp.md): Android section.
- Requirements: [CLAUDE.md](https://github.com/Matt4401/area/blob/main/CLAUDE.md).
