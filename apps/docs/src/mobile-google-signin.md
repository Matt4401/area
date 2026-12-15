# Android: Google sign-in and signing key

> **In short:** the Android app signs in with Google through Credential Manager and sends the Google ID token to `POST /api/auth/google/id-token` ([ADR-0021](/adr/0021-authentication-with-better-auth)). Google only hands a token to an app whose **package name and signing-key SHA-1** match an Android OAuth client. So the APK must always be signed with the same key. That key is never committed.

## What you need

| Item | Value | Where it goes |
| :-- | :-- | :-- |
| Web OAuth client ID | the server's `GOOGLE_CLIENT_ID` | built into the app as `serverClientId` (`area.googleWebClientId`) |
| Android OAuth client | package `io.github.matt4401.area` + SHA-1 of the signing key | Google Cloud Console only |
| Signing key | a `.jks` keystore you keep private | Gradle properties, or BuildKit secrets for the builder |

Without a web client ID the app hides "Continue with Google"; local login keeps working.

## 1. Create the signing key (once)

```bash
keytool -genkeypair -v -keystore area-release.jks -alias area \
  -keyalg RSA -keysize 2048 -validity 10000
keytool -list -v -keystore area-release.jks -alias area | grep SHA1
```

Keep `area-release.jks` and its password in your password manager. Losing it means registering a new Android client and re-installing the app.

## 2. Register the clients in Google Cloud

In the project that already holds the server's web client (APIs & Services, Credentials):

1. Check that the **Web application** client is the one behind `GOOGLE_CLIENT_ID`.
2. Create an **OAuth client ID** of type **Android**: package name `io.github.matt4401.area`, SHA-1 from step 1.
3. Developing from Android Studio? Add a second Android client with the SHA-1 of `~/.android/debug.keystore`: `keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android | grep SHA1`.

There is nothing to copy from the Android clients: Google matches them by package and SHA-1.

## 3. Build the APK with the key

**Local build** (`apps/mobile`), as Gradle properties in `~/.gradle/gradle.properties` (not the repo):

```properties
area.googleWebClientId=<GOOGLE_CLIENT_ID>
area.keystore=/absolute/path/area-release.jks
area.keystorePassword=<password>
# optional: area.keyAlias (default "area"), area.keyPassword (default: the store password)
```

**Compose `android-builder`**: `GOOGLE_CLIENT_ID` from the stack's variables is passed as a build argument. For the key, pass two BuildKit secrets:

```bash
docker buildx build --secret id=area_keystore,src=area-release.jks \
  --secret id=area_keystore_password,env=AREA_KEYSTORE_PASSWORD \
  --build-arg AREA_GOOGLE_WEB_CLIENT_ID="$GOOGLE_CLIENT_ID" apps/mobile
```

Without the secrets the builder signs with its own throwaway debug key. Local login works, but Google sign-in is refused (`GetCredentialException`) because that SHA-1 is not registered.

## Checks

- The server answers `503 service_unavailable` on the token route when it has no `GOOGLE_CLIENT_ID`; the app says Google sign-in is not set up on this server.
- `401` on the token route: the ID token was issued for another web client than the server's. Make the app's `area.googleWebClientId` equal to `GOOGLE_CLIENT_ID`.
- "No Google account" in the app: the phone has no Google account, or the Android client's SHA-1 does not match the APK. Verify with `keytool -printcert -jarfile app-debug.apk`.
