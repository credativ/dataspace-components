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

package org.eclipse.edc.extension.didpolicy;

import org.eclipse.edc.iam.identitytrust.spi.scope.ScopeExtractor;
import org.eclipse.edc.policy.context.request.spi.RequestPolicyContext;
import org.eclipse.edc.policy.model.Operator;

import java.util.Set;

import static org.eclipse.edc.extension.didpolicy.HolderIdentifierConstraintFunction.HOLDER_IDENTIFIER_CONSTRAINT_KEY;

/**
 * Ensures that when a {@code HolderIdentifier} constraint is present in a policy,
 * the counterparty is asked to present their {@code MembershipCredential}.
 * The identifier is extracted from {@code credentialSubject.holderIdentifier} of that credential.
 */
class HolderIdentifierScopeExtractor implements ScopeExtractor {

    static final String CREDENTIAL_TYPE_NAMESPACE = "org.eclipse.tractusx.vc.type";
    static final String MEMBERSHIP_CREDENTIAL_TYPE = "MembershipCredential";

    @Override
    public Set<String> extractScopes(Object leftValue, Operator operator, Object rightValue, RequestPolicyContext context) {
        if (HOLDER_IDENTIFIER_CONSTRAINT_KEY.equals(leftValue)) {
            return Set.of("%s:%s:read".formatted(CREDENTIAL_TYPE_NAMESPACE, MEMBERSHIP_CREDENTIAL_TYPE));
        }
        return Set.of();
    }
}
