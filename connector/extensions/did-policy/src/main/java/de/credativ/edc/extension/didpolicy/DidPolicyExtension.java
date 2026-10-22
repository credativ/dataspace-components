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

package de.credativ.edc.extension.didpolicy;

import org.eclipse.edc.connector.controlplane.catalog.spi.policy.CatalogPolicyContext;
import org.eclipse.edc.connector.controlplane.contract.spi.policy.ContractNegotiationPolicyContext;
import org.eclipse.edc.connector.controlplane.contract.spi.policy.TransferProcessPolicyContext;
import org.eclipse.edc.iam.identitytrust.spi.scope.ScopeExtractorRegistry;
import org.eclipse.edc.policy.engine.spi.AtomicConstraintRuleFunction;
import org.eclipse.edc.policy.engine.spi.PolicyContext;
import org.eclipse.edc.policy.engine.spi.PolicyEngine;
import org.eclipse.edc.policy.engine.spi.RuleBindingRegistry;
import org.eclipse.edc.policy.model.Permission;
import org.eclipse.edc.runtime.metamodel.annotation.Inject;
import org.eclipse.edc.spi.system.ServiceExtension;
import org.eclipse.edc.spi.system.ServiceExtensionContext;

import static de.credativ.edc.extension.didpolicy.HolderIdentifierConstraintFunction.HOLDER_IDENTIFIER_CONSTRAINT_KEY;
import static org.eclipse.edc.policy.model.OdrlNamespace.ODRL_SCHEMA;

/**
 * Registers the {@code HolderIdentifier} policy constraint for all three policy evaluation scopes
 * (catalog, contract negotiation, transfer process).
 *
 * <p>The constraint evaluates {@code credentialSubject.holderIdentifier} from the counterparty's
 * {@code MembershipCredential} and supports both {@code did:web} identifiers and BPN numbers.
 *
 * <p>Example ODRL policy (did:web):
 * <pre>{@code
 * {
 *   "constraint": {
 *     "leftOperand": "HolderIdentifier",
 *     "operator": "eq",
 *     "rightOperand": "did:web:company.example.com"
 *   }
 * }
 * }</pre>
 *
 * <p>Example ODRL policy (BPN):
 * <pre>{@code
 * {
 *   "constraint": {
 *     "leftOperand": "HolderIdentifier",
 *     "operator": "eq",
 *     "rightOperand": "BPNL0000000001XX"
 *   }
 * }
 * }</pre>
 */
public class DidPolicyExtension implements ServiceExtension {

    @Inject
    private PolicyEngine policyEngine;

    @Inject
    private RuleBindingRegistry ruleBindingRegistry;

    @Inject
    private ScopeExtractorRegistry scopeExtractorRegistry;

    @Override
    public void initialize(ServiceExtensionContext context) {
        bindPermissionFunction(HolderIdentifierConstraintFunction.create(), TransferProcessPolicyContext.class, TransferProcessPolicyContext.TRANSFER_SCOPE);
        bindPermissionFunction(HolderIdentifierConstraintFunction.create(), ContractNegotiationPolicyContext.class, ContractNegotiationPolicyContext.NEGOTIATION_SCOPE);
        bindPermissionFunction(HolderIdentifierConstraintFunction.create(), CatalogPolicyContext.class, CatalogPolicyContext.CATALOG_SCOPE);

        scopeExtractorRegistry.registerScopeExtractor(new HolderIdentifierScopeExtractor());
    }

    private <C extends PolicyContext> void bindPermissionFunction(AtomicConstraintRuleFunction<Permission, C> function, Class<C> contextClass, String scope) {
        ruleBindingRegistry.bind("use", scope);
        ruleBindingRegistry.bind(ODRL_SCHEMA + "use", scope);
        ruleBindingRegistry.bind(HOLDER_IDENTIFIER_CONSTRAINT_KEY, scope);

        policyEngine.registerFunction(contextClass, Permission.class, HOLDER_IDENTIFIER_CONSTRAINT_KEY, function);
    }
}
