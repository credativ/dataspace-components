/*
 *  Copyright (c) 2025 credativ GmbH
 *
 *  This program and the accompanying materials are made available under the
 *  terms of the Apache License, Version 2.0 which is available at
 *  https://www.apache.org/licenses/LICENSE-2.0
 *
 *  SPDX-License-Identifier: Apache-2.0
 *
 *  Contributors:
 *       credativ GmbH - initial API and implementation
 *
 */

plugins {
    `java-library`
}

dependencies {
    implementation(libs.edc.web.spi)
    implementation(libs.jakarta.rsApi)
    implementation(libs.edc.dsp.spi2025)
    implementation(libs.edc.dsp.catalog.http.api.lib)
    implementation(libs.edc.dsp.negotiation.http.api.lib)
    implementation(libs.edc.dsp.transfer.http.api.lib)
    implementation(libs.okhttp)

    testImplementation(libs.edc.junit)
    testImplementation(libs.okhttp.mockwebserver)
}
