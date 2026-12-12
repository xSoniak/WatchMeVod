// SPDX-License-Identifier: GPL-3.0-or-later
// Wspólna część aplikacji na telewizor (:app) i na telefon (:phone): lista serwisów, wyszukiwarka
// JustWatch, uruchamianie aplikacji serwisów, synchronizacja z komputerem i stan aplikacji.
plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.serialization)
}

// Lista serwisów jest wspólna z wersją na komputer: shared/services.json trafia do assets przy budowaniu.
val sharedAssets = layout.buildDirectory.dir("generated/sharedAssets")
val copySharedServices by tasks.registering(Copy::class) {
    from(rootProject.file("../shared/services.json"))
    into(sharedAssets)
}

android {
    namespace = "app.watchmevod.core"
    compileSdk {
        version = release(37) {
            minorApiLevel = 2
        }
    }

    defaultConfig {
        minSdk = 26
        consumerProguardFiles("consumer-rules.pro")
    }

    sourceSets.getByName("main") {
        assets.directories += sharedAssets.get().asFile.path
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

tasks.named("preBuild") { dependsOn(copySharedServices) }

dependencies {
    api(libs.androidx.core.ktx)
    api(libs.androidx.lifecycle.viewmodel.compose)
    api(libs.androidx.datastore.preferences)
    api(libs.okhttp)
    implementation(libs.androidx.activity.compose)
    api(libs.kotlinx.serialization.json)

    testImplementation(libs.junit)
}
