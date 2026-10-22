// SPDX-License-Identifier: Apache-2.0

plugins {
    `java-library`
}

dependencies {
    implementation(libs.edc.web.spi)
    implementation(libs.jakarta.rsApi)
    implementation(libs.opentelemetry.api)
}
