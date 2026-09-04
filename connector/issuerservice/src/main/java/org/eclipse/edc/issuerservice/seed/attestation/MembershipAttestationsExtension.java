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

package org.eclipse.edc.issuerservice.seed.attestation;

import org.eclipse.edc.issuerservice.spi.issuance.attestation.AttestationDefinitionValidatorRegistry;
import org.eclipse.edc.issuerservice.spi.issuance.attestation.AttestationSourceFactoryRegistry;
import org.eclipse.edc.runtime.metamodel.annotation.Extension;
import org.eclipse.edc.runtime.metamodel.annotation.Inject;
import org.eclipse.edc.spi.system.ServiceExtension;
import org.eclipse.edc.spi.system.ServiceExtensionContext;

import static org.eclipse.edc.issuerservice.seed.attestation.MembershipAttestationsExtension.NAME;


@Extension(value = NAME)
public class MembershipAttestationsExtension implements ServiceExtension {

    public static final String NAME = "Membership Attestations Extension";

    public static final String MEMBERSHIP_ATTESTATION_TYPE = "membership";

    @Inject
    private AttestationSourceFactoryRegistry registry;

    @Inject
    private AttestationDefinitionValidatorRegistry validatorRegistry;

    @Override
    public String name() {
        return NAME;
    }

    @Override
    public void initialize(ServiceExtensionContext context) {
        registry.registerFactory(MEMBERSHIP_ATTESTATION_TYPE, new MembershipAttestationSourceFactory());
        validatorRegistry.registerValidator(MEMBERSHIP_ATTESTATION_TYPE, new MembershipAttestationSourceValidator());
    }
}
