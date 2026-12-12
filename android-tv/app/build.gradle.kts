// SPDX-License-Identifier: GPL-3.0-or-later
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Lista serwisów jest wspólna z wersją na komputer: shared/services.json trafia do assets przy budowaniu.
val sharedAssets = layout.buildDirectory.dir("generated/sharedAssets")
val copySharedServices by tasks.registering(Copy::class) {
    from(rootProject.file("../shared/services.json"))
    into(sharedAssets)
}

android {
    namespace = "app.watchmevod.tv"
    compileSdk {
        version = release(37) {
            minorApiLevel = 2
        }
    }

    defaultConfig {
        applicationId = "app.watchmevod.tv"
        // Android TV 8.0+ (starsze telewizory też dostają aktualizacje aplikacji serwisów do 8.0).
        minSdk = 26
        targetSdk = 37
        // Numeracja RR.G.P jak w całym projekcie WatchMeVod; versionCode = RRGGPP.
        versionCode = 260801
        versionName = "26.8.1"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    // Podpis release: plik keystore.properties obok settings.gradle.kts (NIE trafia do repozytorium)
    // albo zmienne WMV_KEYSTORE_FILE / _PASSWORD / WMV_KEY_ALIAS / WMV_KEY_PASSWORD. Bez nich – klucz debug.
    val keystoreProps = Properties().apply {
        rootProject.file("keystore.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
    }
    fun signingValue(prop: String, env: String): String? =
        keystoreProps.getProperty(prop)?.takeIf { it.isNotBlank() } ?: System.getenv(env)?.takeIf { it.isNotBlank() }
    val releaseStoreFile = signingValue("storeFile", "WMV_KEYSTORE_FILE")
    signingConfigs {
        if (releaseStoreFile != null) {
            create("release") {
                storeFile = rootProject.file(releaseStoreFile)
                storePassword = signingValue("storePassword", "WMV_KEYSTORE_PASSWORD")
                keyAlias = signingValue("keyAlias", "WMV_KEY_ALIAS")
                keyPassword = signingValue("keyPassword", "WMV_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    sourceSets.getByName("main") {
        assets.directories += sharedAssets.get().asFile.path
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

tasks.named("preBuild") { dependsOn(copySharedServices) }

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.datastore.preferences)

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.graphics)
    implementation(libs.compose.foundation)
    // Pole tekstowe (wyszukiwarka, adres komputera) – tv-material go nie ma.
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons.extended)
    implementation(libs.tv.material)

    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.coil.compose)
    implementation(libs.coil.network.okhttp)

    testImplementation(libs.junit)
}
