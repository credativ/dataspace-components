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

import org.eclipse.edc.identityhub.spi.transformation.ScopeToCriterionTransformer;
import org.eclipse.edc.spi.query.Criterion;
import org.eclipse.edc.spi.result.Result;

import java.util.List;

import static org.eclipse.edc.spi.result.Result.failure;
import static org.eclipse.edc.spi.result.Result.success;

/**
 * Extends the standard EDC scope-to-criterion conversion to also accept the legacy
 * Tractus-X scope namespace {@code org.eclipse.tractusx.vc.type}, which was in use before
 * the Identity Hub was donated to the Eclipse EDC project.
 *
 * <p>Both {@code org.eclipse.edc.vc.type} and {@code org.eclipse.tractusx.vc.type} are accepted
 * as the namespace prefix. The credential type and operation tokens follow the same rules as
 * the default {@code EdcScopeToCriterionTransformer}.
 *
 * <p>Expected scope format: {@code <namespace>:<CredentialType>:<operation>}
 * where {@code <operation>} is one of {@code read}, {@code *}, or {@code all}.
 */
class TractusxCompatScopeToCriterionTransformer implements ScopeToCriterionTransformer {

    static final String EDC_SCOPE_ALIAS = "org.eclipse.edc.vc.type";
    static final String TRACTUSX_SCOPE_ALIAS = "org.eclipse.tractusx.vc.type";
    static final String TYPE_OPERAND = "verifiableCredential.credential.type";
    static final String CONTAINS_OPERATOR = "contains";

    private static final String SCOPE_SEPARATOR = ":";
    private static final List<String> ALLOWED_OPERATIONS = List.of("read", "*", "all");

    @Override
    public Result<Criterion> transform(String scope) {
        if (scope == null) {
            return failure("Scope was null");
        }

        var tokens = scope.split(SCOPE_SEPARATOR);
        if (tokens.length != 3) {
            return failure("Scope string has invalid format");
        }

        var alias = tokens[0];
        if (!EDC_SCOPE_ALIAS.equalsIgnoreCase(alias) && !TRACTUSX_SCOPE_ALIAS.equalsIgnoreCase(alias)) {
            return failure("Scope alias MUST be %s but was %s".formatted(EDC_SCOPE_ALIAS, alias));
        }

        if (!ALLOWED_OPERATIONS.contains(tokens[2])) {
            return failure("Invalid scope operation: " + tokens[2]);
        }

        return success(new Criterion(TYPE_OPERAND, CONTAINS_OPERATOR, tokens[1]));
    }
}
