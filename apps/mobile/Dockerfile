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
    GRADLE_USER_HOME=/gradle
RUN apt-get update && apt-get install -y --no-install-recommends unzip \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL -o /tmp/tools.zip \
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
RUN --mount=type=cache,id=gradle-home,target=/gradle \
    ./gradlew --no-daemon :app:assembleDebug \
    && cp app/build/outputs/apk/debug/app-debug.apk /area.apk

FROM busybox:${BUSYBOX_VERSION} AS runtime
COPY --from=build /area.apk /area.apk
# Volume mount point, writable by the unprivileged user.
RUN mkdir /apk && chown 65532:65532 /apk
USER 65532:65532
CMD ["cp", "/area.apk", "/apk/area.apk"]
