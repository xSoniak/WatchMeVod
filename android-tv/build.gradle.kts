// SPDX-License-Identifier: GPL-3.0-or-later
// Plik główny: tylko deklaruje wtyczki (wersje w gradle/libs.versions.toml).
plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
}
