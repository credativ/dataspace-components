/*
*  Copyright (c) 2023 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)
*
*  This program and the accompanying materials are made available under the
*  terms of the Apache License, Version 2.0 which is available at
*  https://www.apache.org/licenses/LICENSE-2.0
*
*  SPDX-License-Identifier: Apache-2.0
*
*  Contributors:
*       Bayerische Motoren Werke Aktiengesellschaft (BMW AG) - Initial API and Implementation
*       credativ GmbH - modifications
*
*/

plugins {
    `java-library`
    id("application")
    alias(libs.plugins.shadow)
}

dependencies {
    runtimeOnly(project(":extensions:superuser-seed"))
    runtimeOnly(project(":extensions:did-example-resolver"))
    runtimeOnly(project(":extensions:request-body-capture"))
    runtimeOnly(project(":extensions:contract-negotiation-scope-compat"))

    implementation(libs.edc.ih.spi) // needed in the extensions here
    implementation(libs.edc.ih.spi.credentials) // needed in the extensions here
    implementation(libs.edc.lib.http) // needed for EdcHttpClientImpl in MtlsExtension
    implementation(libs.edc.spi.http) // needed for EdcHttpClient SPI in MtlsExtension
    implementation(libs.edc.spi.identity.did) // needed for DidResolverRegistry in MtlsExtension
    implementation(libs.edc.did.web) // needed for WebDidResolver in MtlsExtension
    implementation(libs.failsafe) // needed for RetryPolicy in MtlsExtension

    runtimeOnly(libs.edc.bom.identityhub)
    runtimeOnly(libs.edc.vault.hashicorp)
    runtimeOnly(libs.edc.bom.identityhub.sql)

    testImplementation(libs.edc.lib.crypto)
    testImplementation(libs.edc.lib.keys)
}

// application {
//     mainClass.set("org.eclipse.edc.boot.system.runtime.BaseRuntime")
// }
// 
// tasks.shadowJar {
//     duplicatesStrategy = DuplicatesStrategy.INCLUDE
//     mergeServiceFiles()
//     archiveFileName.set("identity-hub.jar")
// }
// 
// edcBuild {
//     publish.set(false)
// }
// Separate configuration for the OTEL Java agent (not part of the application classpath)
val otelAgent by configurations.creating

dependencies {
    otelAgent(libs.opentelemetry.javaagent) { isTransitive = false }
}

tasks.register<Copy>("copyOtelAgent") {
    from(otelAgent)
    into(layout.buildDirectory.dir("otel"))
    rename { "opentelemetry-javaagent.jar" }
}

application {
    mainClass.set("org.eclipse.edc.boot.system.runtime.BaseRuntime")
}

var distTar = tasks.getByName("distTar")
var distZip = tasks.getByName("distZip")

tasks.withType<com.github.jengelman.gradle.plugins.shadow.tasks.ShadowJar> {
    duplicatesStrategy = DuplicatesStrategy.INCLUDE
    mergeServiceFiles()
    archiveFileName.set("identity-hub.jar")
    dependsOn(distTar, distZip, "copyOtelAgent")
}
