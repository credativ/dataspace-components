/*
 *  Copyright (c) 2022 Microsoft Corporation
 *
 *  This program and the accompanying materials are made available under the
 *  terms of the Apache License, Version 2.0 which is available at
 *  https://www.apache.org/licenses/LICENSE-2.0
 *
 *  SPDX-License-Identifier: Apache-2.0
 *
 *  Contributors:
 *       Microsoft Corporation - initial API and implementation
 *
 */

plugins {
    `java-library`
    id("application")
    alias(libs.plugins.shadow)
}

dependencies {
    runtimeOnly(libs.bundles.connector.bundle)
    runtimeOnly(libs.bundles.identity)
    runtimeOnly(libs.edc.micrometer.core) //edc-micrometer-core
    runtimeOnly(libs.edc.jetty.micrometer)
    runtimeOnly(libs.edc.jersey.micrometer)
    runtimeOnly(libs.edc.configuration.filesystem)

    runtimeOnly(libs.rs.core)
    runtimeOnly(libs.rs.core.credential.service)
    runtimeOnly(libs.rs.ext.api)

    runtimeOnly(libs.ih.ext.api)
    runtimeOnly(libs.ih.ext.api.selfdescription)
    runtimeOnly(libs.ih.core.verifier)
    runtimeOnly(libs.ih.ext.credentials.jwt)
    runtimeOnly(libs.ih.ext.verifier.jwt)
}

var distTar = tasks.getByName("distTar")
var distZip = tasks.getByName("distZip")

application {
    mainClass.set("org.eclipse.edc.boot.system.runtime.BaseRuntime")
}

tasks.withType<com.github.jengelman.gradle.plugins.shadow.tasks.ShadowJar> {
    mergeServiceFiles()
    archiveFileName.set("registrationservice.jar")
    dependsOn(distTar, distZip)
    mustRunAfter(distTar, distZip)
}
