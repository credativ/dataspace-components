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

package de.credativ.edc.extension.compat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static de.credativ.edc.extension.compat.TractusxCompatScopeToCriterionTransformer.CONTAINS_OPERATOR;
import static de.credativ.edc.extension.compat.TractusxCompatScopeToCriterionTransformer.EDC_SCOPE_ALIAS;
import static de.credativ.edc.extension.compat.TractusxCompatScopeToCriterionTransformer.TRACTUSX_SCOPE_ALIAS;
import static de.credativ.edc.extension.compat.TractusxCompatScopeToCriterionTransformer.TYPE_OPERAND;
import static org.assertj.core.api.Assertions.assertThat;

class TractusxCompatScopeToCriterionTransformerTest {

    private final TractusxCompatScopeToCriterionTransformer transformer =
            new TractusxCompatScopeToCriterionTransformer();

    @ParameterizedTest(name = "operation={0}")
    @ValueSource(strings = {"read", "*", "all"})
    void transform_succeedsForEdcNamespace(String operation) {
        var result = transformer.transform(EDC_SCOPE_ALIAS + ":MembershipCredential:" + operation);

        assertThat(result.succeeded()).isTrue();
        assertThat(result.getContent().getOperandLeft()).isEqualTo(TYPE_OPERAND);
        assertThat(result.getContent().getOperator()).isEqualTo(CONTAINS_OPERATOR);
        assertThat(result.getContent().getOperandRight()).isEqualTo("MembershipCredential");
    }

    @ParameterizedTest(name = "operation={0}")
    @ValueSource(strings = {"read", "*", "all"})
    void transform_succeedsForTractusxNamespace(String operation) {
        var result = transformer.transform(TRACTUSX_SCOPE_ALIAS + ":MembershipCredential:" + operation);

        assertThat(result.succeeded()).isTrue();
        assertThat(result.getContent().getOperandLeft()).isEqualTo(TYPE_OPERAND);
        assertThat(result.getContent().getOperator()).isEqualTo(CONTAINS_OPERATOR);
        assertThat(result.getContent().getOperandRight()).isEqualTo("MembershipCredential");
    }

    @Test
    void transform_preservesCredentialType() {
        var result = transformer.transform(TRACTUSX_SCOPE_ALIAS + ":DataProcessorCredential:read");

        assertThat(result.succeeded()).isTrue();
        assertThat(result.getContent().getOperandRight()).isEqualTo("DataProcessorCredential");
    }

    @Test
    void transform_failsForUnknownNamespace() {
        var result = transformer.transform("org.example.unknown:MembershipCredential:read");

        assertThat(result.failed()).isTrue();
        assertThat(result.getFailureDetail()).contains(EDC_SCOPE_ALIAS);
    }

    @Test
    void transform_failsForInvalidOperation() {
        var result = transformer.transform(EDC_SCOPE_ALIAS + ":MembershipCredential:write");

        assertThat(result.failed()).isTrue();
        assertThat(result.getFailureDetail()).contains("write");
    }

    @Test
    void transform_failsForMalformedScope() {
        var result = transformer.transform(EDC_SCOPE_ALIAS + ":MembershipCredential");

        assertThat(result.failed()).isTrue();
        assertThat(result.getFailureDetail()).contains("invalid format");
    }

    @Test
    void transform_failsForNullScope() {
        var result = transformer.transform(null);

        assertThat(result.failed()).isTrue();
        assertThat(result.getFailureDetail()).contains("null");
    }
}
