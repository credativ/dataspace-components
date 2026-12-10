/*
 *  Copyright (c) 2022 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)
 *
 *  This program and the accompanying materials are made available under the
 *  terms of the Apache License, Version 2.0 which is available at
 *  https://www.apache.org/licenses/LICENSE-2.0
 *
 *  SPDX-License-Identifier: Apache-2.0
 *
 *  Contributors:
 *       Bayerische Motoren Werke Aktiengesellschaft (BMW AG) - initial API and implementation
 *       credativ GmbH - modifications
 *
 */

plugins {
    `java-library`
    id("application")
    alias(libs.plugins.shadow)
}

dependencies {
    implementation(libs.edc.runtime.core)
    implementation(libs.edc.connector.core)
    implementation(libs.edc.control.api.configuration)
    implementation(libs.edc.control.plane.api.client)
    implementation(libs.edc.control.plane.api)
    implementation(libs.edc.control.plane.core)
    // implementation(libs.edc.token.core)
    implementation(libs.edc.dsp)
    implementation(libs.edc.http)
    implementation(libs.edc.configuration.filesystem)
    //implementation(libs.edc.iam.mock)
    implementation(libs.edc.management.api)
    implementation(libs.edc.transfer.data.plane.signaling)
    implementation(libs.edc.validator.data.address.http.data)

    implementation(libs.edc.api.observability)

    implementation(libs.edc.edr.cache.api)
    implementation(libs.edc.edr.store.core)
    implementation(libs.edc.edr.store.receiver)

    implementation(libs.edc.data.plane.selector.api)
    implementation(libs.edc.data.plane.selector.core)

    implementation(libs.edc.data.plane.self.registration)
    implementation(libs.edc.data.plane.signaling.api)
    implementation(libs.edc.data.plane.core)
    implementation(libs.edc.data.plane.http)
    implementation(libs.edc.data.plane.iam)

    implementation(libs.edc.data.plane.public.api)

    // Required to talk to basyx keycloak
    implementation(libs.edc.data.plane.http.oauth2.core)
    implementation(libs.edc.data.plane.http.oauth2)

    // SQL persistence
    runtimeOnly(libs.edc.bom.controlplane.sql)

    // Hashicorp Vault
    runtimeOnly(libs.edc.vault.hashicorp)

    runtimeOnly(libs.edc.did.core)
    runtimeOnly(libs.edc.did.web)
    runtimeOnly(libs.edc.spi.identity.did)

    runtimeOnly(libs.edc.bom.controlplane)
    runtimeOnly(libs.edc.api.secrets)

  
    runtimeOnly(project(":extensions:did-example-resolver"))
    runtimeOnly(project(":extensions:dcp-impl")) // some patches/impls for DCP
    runtimeOnly(project(":extensions:did-policy"))
    runtimeOnly(project(":extensions:request-body-capture"))
    runtimeOnly(project(":extensions:dsp-bearer-token-compat"))

}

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
    mergeServiceFiles()
    archiveFileName.set("connector.jar")
    dependsOn(distTar, distZip, "copyOtelAgent")
    duplicatesStrategy = DuplicatesStrategy.INCLUDE
}
