/*
 *  Copyright (c) 2022 Fraunhofer-Gesellschaft zur Förderung der angewandten Forschung e.V.
 *
 *  This program and the accompanying materials are made available under the
 *  terms of the Apache License, Version 2.0 which is available at
 *  https://www.apache.org/licenses/LICENSE-2.0
 *
 *  SPDX-License-Identifier: Apache-2.0
 *
 *  Contributors:
 *       Fraunhofer-Gesellschaft zur Förderung der angewandten Forschung e.V. - initial API and implementation
 *       credativ GmbH - modifications
 *
 */

rootProject.name = "samples"

pluginManagement {
    repositories {
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositories {
        mavenCentral()
        mavenLocal()
    }
}

include(":extensions:superuser-seed")
include(":extensions:did-example-resolver")
include(":extensions:dcp-impl")
include(":extensions:request-body-capture")
include(":extensions:dsp-bearer-token-compat")
include(":extensions:contract-negotiation-scope-compat")
include(":extensions:mtls-client-cert")
include(":extensions:did-policy")

include(":edc-connector")
include(":issuerservice")
include(":identity-hub")

