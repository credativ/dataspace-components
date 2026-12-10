/*
 *  Copyright (c) 2025 Cofinity-X
 *
 *  This program and the accompanying materials are made available under the
 *  terms of the Apache License, Version 2.0 which is available at
 *  https://www.apache.org/licenses/LICENSE-2.0
 *
 *  SPDX-License-Identifier: Apache-2.0
 *
 *  Contributors:
 *       Cofinity-X - initial API and implementation
 *       credativ GmbH - modifications
 *
 */

plugins {
    `java-library`
    id("application")
    alias(libs.plugins.shadow)
}


dependencies {
    implementation(libs.edc.issuance.spi) // for seeding the attestations
    runtimeOnly(project(":extensions:superuser-seed"))
    runtimeOnly(project(":extensions:request-body-capture"))
    runtimeOnly(libs.edc.bom.issuerservice)
    runtimeOnly(libs.edc.ih.api.did)
    runtimeOnly(libs.edc.ih.api.participants)
    runtimeOnly(libs.edc.vault.hashicorp)
    runtimeOnly(libs.edc.bom.issuerservice.sql)
}

// tasks.shadowJar {
//     duplicatesStrategy = DuplicatesStrategy.INCLUDE
//     mergeServiceFiles()
//     archiveFileName.set("issuerservice.jar")
// }
// 
// application {
//     mainClass.set("org.eclipse.edc.boot.system.runtime.BaseRuntime")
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
    archiveFileName.set("issuerservice.jar")
    dependsOn(distTar, distZip, "copyOtelAgent")
}
 
