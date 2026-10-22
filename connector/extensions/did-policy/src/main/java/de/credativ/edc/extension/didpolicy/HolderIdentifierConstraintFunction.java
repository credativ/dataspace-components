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

import org.eclipse.edc.iam.verifiablecredentials.spi.model.CredentialSubject;
import org.eclipse.edc.iam.verifiablecredentials.spi.model.VerifiableCredential;
import org.eclipse.edc.participant.spi.ParticipantAgent;
import org.eclipse.edc.participant.spi.ParticipantAgentPolicyContext;
import org.eclipse.edc.policy.engine.spi.AtomicConstraintRuleFunction;
import org.eclipse.edc.policy.model.Operator;
import org.eclipse.edc.policy.model.Permission;

import java.util.Collection;
import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * Evaluates the {@code HolderIdentifier} policy constraint by checking the
 * {@code holderIdentifier} claim of the counterparty's {@code MembershipCredential}.
 *
 * <p>This constraint works for any string value that identifies the credential holder, including
 * {@code did:web} identifiers (this dataspace) and BPN numbers (Tractus-X / Catena-X).
 *
 * <p>The identifier is resolved in order:
 * <ol>
 *   <li>{@code credentialSubject.holderIdentifier} claim — explicitly set by the IssuerService
 *       and signed by the trusted issuer. Required for BPN matching.</li>
 *   <li>{@code credentialSubject.id} (JWT {@code sub} claim) — always present in JWT VCs. Used
 *       as fallback when {@code holderIdentifier} is dropped during JSON-LD expansion because it
 *       is not defined in the VC's {@code @context}.</li>
 * </ol>
 *
 * <p>Supported operators:
 * <ul>
 *   <li>{@code EQ} — exact match: {@code HolderIdentifier EQ "did:web:company.example.com"}</li>
 *   <li>{@code IS_ANY_OF} — allow-list: {@code HolderIdentifier IS_ANY_OF ["did:web:a.example.com", "BPNL0000000001XX"]}</li>
 * </ul>
 */
public class HolderIdentifierConstraintFunction<C extends ParticipantAgentPolicyContext>
        implements AtomicConstraintRuleFunction<Permission, C> {

    public static final String HOLDER_IDENTIFIER_CONSTRAINT_KEY = "HolderIdentifier";

    private static final String VC_CLAIM = "vc";
    private static final String MEMBERSHIP_CREDENTIAL_TYPE = "MembershipCredential";
    private static final String HOLDER_IDENTIFIER_CLAIM = "holderIdentifier";

    private HolderIdentifierConstraintFunction() {
    }

    public static <C extends ParticipantAgentPolicyContext> HolderIdentifierConstraintFunction<C> create() {
        return new HolderIdentifierConstraintFunction<>() {
        };
    }

    @Override
    public boolean evaluate(Operator operator, Object rightOperand, Permission permission, C policyContext) {
        if (operator != Operator.EQ && operator != Operator.IS_ANY_OF) {
            policyContext.reportProblem("Invalid operator '%s', only '%s' and '%s' are supported"
                    .formatted(operator, Operator.EQ, Operator.IS_ANY_OF));
            return false;
        }

        var pa = policyContext.participantAgent();
        if (pa == null) {
            policyContext.reportProblem("No ParticipantAgent found on context.");
            return false;
        }

        var credentialResult = getCredentialList(pa);
        if (credentialResult.isEmpty()) {
            policyContext.reportProblem("ParticipantAgent did not contain a '%s' claim or it was empty.".formatted(VC_CLAIM));
            return false;
        }

        var holderIdentifier = credentialResult.get().stream()
                .filter(vc -> vc.getType().stream().anyMatch(t -> t.endsWith(MEMBERSHIP_CREDENTIAL_TYPE)))
                .flatMap(vc -> vc.getCredentialSubject().stream())
                .map(cs -> resolveIdentifier(cs))
                .filter(Objects::nonNull)
                .findFirst();

        if (holderIdentifier.isEmpty()) {
            policyContext.reportProblem("Could not resolve holder identifier from MembershipCredential (checked '%s' claim and credential subject id).".formatted(HOLDER_IDENTIFIER_CLAIM));
            return false;
        }

        var identifier = holderIdentifier.get();

        return switch (operator) {
            case EQ -> identifier.equals(rightOperand.toString());
            case IS_ANY_OF -> rightOperand instanceof Collection<?> allowed &&
                    allowed.stream().anyMatch(v -> identifier.equals(v.toString()));
            default -> false;
        };
    }

    /**
     * Resolves the holder identifier from a credential subject.
     * Prefers the explicit {@code holderIdentifier} claim (survives JSON-LD expansion only if defined
     * in the VC's {@code @context}). Falls back to the credential subject {@code id} (from JWT {@code sub}),
     * which is always available for JWT VCs.
     */
    private String resolveIdentifier(CredentialSubject cs) {
        var fromClaim = cs.getClaims().get(HOLDER_IDENTIFIER_CLAIM);
        if (fromClaim != null) {
            return fromClaim.toString();
        }
        return cs.getId();
    }

    @SuppressWarnings("unchecked")
    private Optional<List<VerifiableCredential>> getCredentialList(ParticipantAgent agent) {
        var vcClaim = agent.getClaims().get(VC_CLAIM);
        if (vcClaim instanceof List<?> list && !list.isEmpty()) {
            return Optional.of((List<VerifiableCredential>) list);
        }
        return Optional.empty();
    }
}
