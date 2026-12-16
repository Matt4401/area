# syntax=docker/dockerfile:1
# Android builder: compiles a debug-signed APK, then a one-shot copies it into the
# `apk` volume that the web image serves at /download/android (MVP: debug signing).
# Build context is apps/mobile (see compose.base.yaml).

ARG JDK_VERSION=21
ARG BUSYBOX_VERSION=1.37

FROM eclipse-temurin:${JDK_VERSION}-jdk AS build
# sdkmanager "latest" zips are versioned by build number; bump with Google's page.
ARG CMDLINE_TOOLS=11076708
ARG ANDROID_PLATFORM=android-37.0
ENV ANDROID_HOME=/opt/android-sdk \
    GRADLE_USER_HOME=/gradle \
    GRADLE_OPTS="-Dorg.gradle.internal.http.connectionTimeout=60000 -Dorg.gradle.internal.http.socketTimeout=60000 -Dorg.gradle.internal.repository.max.retries=6 -Dorg.gradle.internal.repository.initial.backoff=1000"
# Mirrors can be out of sync for a few minutes ("File has unexpected size"): retry the fetches.
RUN echo 'Acquire::Retries "5";' > /etc/apt/apt.conf.d/80-retries \
    && apt-get update && apt-get install -y --no-install-recommends unzip \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL --retry 5 --retry-all-errors -o /tmp/tools.zip \
      "https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS}_latest.zip" \
    && mkdir -p "$ANDROID_HOME/cmdline-tools" \
    && unzip -q /tmp/tools.zip -d "$ANDROID_HOME/cmdline-tools" \
    && mv "$ANDROID_HOME/cmdline-tools/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest" \
    && rm /tmp/tools.zip
ENV PATH=$ANDROID_HOME/cmdline-tools/latest/bin:$PATH
RUN yes | sdkmanager --licenses >/dev/null \
    && sdkmanager "platforms;${ANDROID_PLATFORM}" "platform-tools"

WORKDIR /src
# Wrapper first: the Gradle distribution layer stays cached until the version changes.
COPY gradlew ./
COPY gradle gradle
COPY *.kts gradle.properties ./
COPY app app
# Google web client ID (the server's GOOGLE_CLIENT_ID): empty hides "Continue with Google".
ARG AREA_GOOGLE_WEB_CLIENT_ID=
ENV AREA_GOOGLE_WEB_CLIENT_ID=${AREA_GOOGLE_WEB_CLIENT_ID}
# Optional stable signing key, as BuildKit secrets (never in an image layer or the repo):
# area_keystore (the .jks file) and area_keystore_password. Absent: the builder's own debug key is used.
RUN --mount=type=cache,id=gradle-home,target=/gradle \
    --mount=type=secret,id=area_keystore \
    --mount=type=secret,id=area_keystore_password \
    if [ -s /run/secrets/area_keystore ]; then \
      export AREA_KEYSTORE=/run/secrets/area_keystore AREA_KEYSTORE_PASSWORD="$(cat /run/secrets/area_keystore_password)"; \
    fi \
    && for attempt in 1 2 3; do \
         ./gradlew --no-daemon :app:assembleDebug --stacktrace && break; \
         [ "$attempt" = 3 ] && exit 1; \
         echo "Gradle failed (attempt $attempt), retrying in 15s"; sleep 15; \
       done \
    && cp app/build/outputs/apk/debug/app-debug.apk /area.apk

FROM busybox:${BUSYBOX_VERSION} AS runtime
COPY --from=build /area.apk /area.apk
# Volume mount point, writable by the unprivileged user.
RUN mkdir /apk && chown 65532:65532 /apk
USER 65532:65532
CMD ["cp", "/area.apk", "/apk/area.apk"]
