// SPDX-License-Identifier: Apache-2.0

plugins {
    `java-library`
}

dependencies {
    implementation(libs.edc.runtime.core)
    implementation(libs.edc.http)

    testImplementation(libs.edc.junit)
}
