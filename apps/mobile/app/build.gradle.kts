plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.openapi.generator)
}

android {
    namespace = "io.github.matt4401.area"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "io.github.matt4401.area"
        minSdk = 31
        targetSdk = 37
        versionCode = 1
        versionName = "1.0"

        // Web client ID of the Google project (the server's GOOGLE_CLIENT_ID). Empty hides "Continue with Google".
        val googleWebClientId = providers.gradleProperty("area.googleWebClientId")
            .orElse(providers.environmentVariable("AREA_GOOGLE_WEB_CLIENT_ID")).getOrElse("")
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"$googleWebClientId\"")

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    // Stable signing key, so the Google Android OAuth client (package name + SHA-1) keeps matching the APK.
    // Set area.keystore (a path) and area.keystorePassword, plus optionally area.keyAlias (default "area") and
    // area.keyPassword (default: the store password), as Gradle properties or AREA_KEYSTORE... environment variables.
    // Without them the machine's default debug key is used. See apps/docs/src/mobile-google-signin.md.
    val signingKeystore = providers.gradleProperty("area.keystore").orElse(providers.environmentVariable("AREA_KEYSTORE")).orNull
    if (signingKeystore != null) {
        fun secret(name: String, env: String) = providers.gradleProperty(name).orElse(providers.environmentVariable(env)).get()
        signingConfigs.getByName("debug") {
            storeFile = file(signingKeystore)
            val password = secret("area.keystorePassword", "AREA_KEYSTORE_PASSWORD")
            storePassword = password
            keyAlias = providers.gradleProperty("area.keyAlias").orElse(providers.environmentVariable("AREA_KEY_ALIAS")).getOrElse("area")
            keyPassword = providers.gradleProperty("area.keyPassword").orElse(providers.environmentVariable("AREA_KEY_PASSWORD")).getOrElse(password)
        }
    }
    buildTypes {
        release {
            optimization {
                enable = true
                packageScope = setOf("androidx.**", "kotlin.**", "kotlinx.**")
            }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

// The API client is generated from core's committed OpenAPI description on every build, never checked in:
// an endpoint or field removed from the spec stops existing in Kotlin, so the build fails where it is used.
// Regenerate by hand with `./gradlew :app:openApiGenerate`.
val openApiSpec = rootProject.layout.projectDirectory.file("../core/openapi.json")
val openApiOutput = layout.buildDirectory.dir("generated/openapi")

openApiGenerate {
    generatorName.set("kotlin")
    library.set("jvm-ktor")
    inputSpec.set(openApiSpec.asFile.path)
    outputDir.set(openApiOutput.get().asFile.path)
    packageName.set("io.github.matt4401.area.api")
    apiPackage.set("io.github.matt4401.area.api.apis")
    modelPackage.set("io.github.matt4401.area.api.models")
    generateApiTests.set(false)
    generateModelTests.set(false)
    configOptions.set(
        mapOf(
            "serializationLibrary" to "kotlinx_serialization",
            "useCoroutines" to "true",
            "omitGradleWrapper" to "true",
        ),
    )
    // Only the sources: the app has its own build files, docs and ignore files.
    globalProperties.set(mapOf("apis" to "", "models" to "", "supportingFiles" to ""))
}

android.sourceSets.getByName("main").kotlin.directories.add(openApiOutput.get().dir("src/main/kotlin").asFile.path)
tasks.named("preBuild") { dependsOn("openApiGenerate") }

dependencies {
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.core)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.androidx.credentials)
    implementation(libs.androidx.credentials.play.services.auth)
    implementation(libs.googleid)
    implementation(libs.ktor.client.core)
    implementation(libs.ktor.client.okhttp)
    implementation(libs.ktor.client.content.negotiation)
    implementation(libs.ktor.serialization.kotlinx.json)
    implementation(libs.kotlinx.serialization.json)
    testImplementation(libs.junit)
    testImplementation(libs.ktor.client.mock)
    testImplementation(libs.kotlinx.coroutines.test)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.junit)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
    debugImplementation(libs.androidx.compose.ui.tooling)
}