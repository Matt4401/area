---
status: proposed
date: 2026-12-07
decision-makers: AREA team (4 members)
supersedes: —
superseded-by: —
---

# ADR-0013: Android minimum SDK version

> **Decision:** the Android app targets **minSdk 31 (Android 12)**; `targetSdk` and `compileSdk` follow the latest stable API at release.
> **Why:** a high floor removes API-level compat code and test images for a small app, and every ADR-0007 security feature already works on it. We accept dropping Android 9–11 phones.

Refines [ADR-0007](0007-android-client.md), whose stack table left "Min SDK: to be fixed in the PoC".

## Context

The mobile app only lists workflows, toggles them and shows runs ([mvp.md](../mvp.md)). [ADR-0007](0007-android-client.md) sets what it relies on:

- **Android Keystore** AES-GCM key for the session token (API 23+), StrongBox requested when present (API 28+).
- **App Links** with `assetlinks.json` for the OIDC redirect (API 23+ autoVerify).
- **AppAuth** and **Jetpack Compose** (both work from API 21).
- **Cleartext HTTP off in release builds** (`network_security_config.xml`).

[ADR-0009](0009-target-customer.md) targets SMEs, so the real devices are **recent company phones**. The team tests on **emulators plus one real phone** running Android 12 or later.

Foldable or large-screen support was considered and **dropped as a goal**. It does not need API 31 anyway: window size classes and Jetpack WindowManager work on old API levels.

## Decision drivers

1. **Fewer compat paths**: no `Build.VERSION.SDK_INT` branches, one emulator image in CI, Material You theming without a fallback.
2. **Security baseline**: every claim in ADR-0007 holds without a runtime fallback.
3. **Device coverage**: recent company phones must be able to install the APK.
4. **Team effort**: small app, so setup and test cost matter more than reach.

## Options compared

|                                  | API 23 | API 26 | API 28 | API 29–30 | **API 31** |
| :------------------------------- | :----- | :----- | :----- | :-------- | :--------- |
| 1. Compat paths                  | 🔴 Many | 🟡 Some | 🟡 Few | 🟡 Few    | 🟢 **None** |
| 2. ADR-0007 security without fallback | 🟡 No StrongBox, cleartext on by default | 🟡 No StrongBox | 🟢 Yes | 🟢 Yes | 🟢 **Yes** |
| 3. Device coverage               | 🟢 Widest | 🟢 Wide | 🟢 Wide | 🟡 Good | 🟡 **Recent phones only** |
| 4. CI / emulator effort          | 🔴 Several images | 🟡 Two images | 🟡 Two images | 🟡 Two images | 🟢 **One image** |

- **API 23**: Keystore floor, but needs StrongBox and cleartext guards. No gain for the target audience.
- **API 26 / 28**: the better choice on coverage and the same security as 31. **API 28** is the runner-up: it enables StrongBox and cleartext-off by default and covers Android 9–11. Rejected only because it keeps a few API checks and a second emulator image.
- **API 29–30**: no feature we use depends on it, so it has the costs of 28 without a clear gain.
- **API 31**: nothing in ADR-0007 requires it. The gain is team effort (driver 1 and 4); the cost is coverage (driver 3).

## Decision

| Setting        | Value                                                                                   |
| -------------- | --------------------------------------------------------------------------------------- |
| `minSdk`       | **31** (Android 12)                                                                      |
| `targetSdk`    | Latest stable API at release time (store policy)                                         |
| `compileSdk`   | Equal to `targetSdk`                                                                     |
| Revisit        | At **MVP** and **Final**. A change is a new ADR that supersedes this one, with its consequences. |

Rules:

- No `Build.VERSION.SDK_INT` check for anything below 31. Lint (`NewApi`) is on and fails the build.
- Foldable and large-screen layouts are not a goal. Layouts stay phone-first.
- CI runs on one API 31 emulator image; the real-phone check runs on Android 12 or later.

## Security

| Aspect              | Content |
| ------------------- | ------- |
| Attack surface      | Removes the older-OS surface: no Android 9–11 devices, which no longer receive security patches from most vendors. Adds none. |
| What we get         | Everything ADR-0007 relies on without fallback: Keystore AES-GCM, optional StrongBox, verified App Links, cleartext off by default. Stricter component rules (`android:exported` mandatory, `PendingIntent` mutability) come with the platform. |
| What we must do     | Set `minSdk` in the Gradle build config and keep lint `NewApi` as an error. Keep `targetSdk` current so platform protections stay on. |
| Residual risks      | Users on Android 9–11 cannot install the app. Vendor patch levels on Android 12+ devices still vary, which this choice does not control. |
| Related features    | SEC-AUTH (App Links, PKCE), SEC-CRYPTO (Keystore), SEC-DEPS (Gradle scan). |

## Consequences

**Good**

- No version branches or compat code, so less to review and test.
- One emulator image in CI and in the `apk-builder` flow.
- All ADR-0007 security features work as written.

**Bad**

- **Android 9–11 phones are excluded.** Company phones that are not updated cannot install the app, so reach is smaller than with API 28.
- The floor is a team-effort choice, not a technical need. If a real user cannot install, we must lower it, and the code written without compat paths may need guards then.

## Confirmation

- [ ] **Build**: the APK from `docker compose` declares `minSdk 31` (`aapt dump badging`).
- [ ] **Install**: the APK installs and runs on an API 31 emulator.
- [ ] **Refusal**: installing it on an API 30 emulator fails with a minimum-SDK error.
- [ ] **Lint**: `NewApi` is an error and the build fails if a below-31 API is used.
- [ ] **Real phone**: the Keystore check from ADR-0007 passes on one real Android 12+ device.
- [ ] **Revisit**: this ADR is reviewed at MVP and Final, and the review is recorded here.

## Related

- [ADR-0007: Android client technology](0007-android-client.md), [ADR-0009: Target customer](0009-target-customer.md).
- [MVP scope](../mvp.md): Android section.
