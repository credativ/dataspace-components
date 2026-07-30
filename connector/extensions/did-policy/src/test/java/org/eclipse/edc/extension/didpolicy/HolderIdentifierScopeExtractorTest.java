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

import org.eclipse.edc.policy.model.Operator;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.eclipse.edc.extension.didpolicy.HolderIdentifierConstraintFunction.HOLDER_IDENTIFIER_CONSTRAINT_KEY;
import static org.eclipse.edc.extension.didpolicy.HolderIdentifierScopeExtractor.CREDENTIAL_TYPE_NAMESPACE;
import static org.eclipse.edc.extension.didpolicy.HolderIdentifierScopeExtractor.MEMBERSHIP_CREDENTIAL_TYPE;

class HolderIdentifierScopeExtractorTest {

    private final HolderIdentifierScopeExtractor extractor = new HolderIdentifierScopeExtractor();

    @Test
    void extractScopes_returnsMembershipCredentialScope() {
        var scopes = extractor.extractScopes(HOLDER_IDENTIFIER_CONSTRAINT_KEY, Operator.EQ, "did:web:company.example.com", null);

        assertThat(scopes).containsExactly(CREDENTIAL_TYPE_NAMESPACE + ":" + MEMBERSHIP_CREDENTIAL_TYPE + ":read");
    }

    @Test
    void extractScopes_unknownLeftOperand_returnsEmptySet() {
        var scopes = extractor.extractScopes("SomeOtherConstraint", Operator.EQ, "value", null);

        assertThat(scopes).isEmpty();
    }

    @Test
    void extractScopes_nullLeftOperand_returnsEmptySet() {
        var scopes = extractor.extractScopes(null, Operator.EQ, "value", null);

        assertThat(scopes).isEmpty();
    }
}
