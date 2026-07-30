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

import org.eclipse.edc.iam.verifiablecredentials.spi.model.CredentialSubject;
import org.eclipse.edc.iam.verifiablecredentials.spi.model.VerifiableCredential;
import org.eclipse.edc.participant.spi.ParticipantAgent;
import org.eclipse.edc.participant.spi.ParticipantAgentPolicyContext;
import org.eclipse.edc.policy.model.Operator;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class HolderIdentifierConstraintFunctionTest {

    private final HolderIdentifierConstraintFunction<ParticipantAgentPolicyContext> function =
            HolderIdentifierConstraintFunction.create();

    @Test
    void evaluate_eq_matchesDid() {
        var ctx = contextWith(membershipCredential("did:web:company.example.com"));

        assertThat(function.evaluate(Operator.EQ, "did:web:company.example.com", null, ctx)).isTrue();
        verify(ctx, never()).reportProblem(anyString());
    }

    @Test
    void evaluate_eq_matchesBpn() {
        var ctx = contextWith(membershipCredential("BPNL0000000001XX"));

        assertThat(function.evaluate(Operator.EQ, "BPNL0000000001XX", null, ctx)).isTrue();
        verify(ctx, never()).reportProblem(anyString());
    }

    @Test
    void evaluate_eq_noMatch() {
        var ctx = contextWith(membershipCredential("did:web:company.example.com"));

        assertThat(function.evaluate(Operator.EQ, "did:web:other.example.com", null, ctx)).isFalse();
        verify(ctx, never()).reportProblem(anyString());
    }

    @Test
    void evaluate_isAnyOf_matchedInList() {
        var ctx = contextWith(membershipCredential("did:web:company-a.example.com"));
        var allowList = List.of("did:web:company-a.example.com", "did:web:company-b.example.com");

        assertThat(function.evaluate(Operator.IS_ANY_OF, allowList, null, ctx)).isTrue();
        verify(ctx, never()).reportProblem(anyString());
    }

    @Test
    void evaluate_isAnyOf_notInList() {
        var ctx = contextWith(membershipCredential("did:web:company-c.example.com"));
        var allowList = List.of("did:web:company-a.example.com", "did:web:company-b.example.com");

        assertThat(function.evaluate(Operator.IS_ANY_OF, allowList, null, ctx)).isFalse();
        verify(ctx, never()).reportProblem(anyString());
    }

    @Test
    void evaluate_isAnyOf_mixedDidAndBpn() {
        var ctx = contextWith(membershipCredential("BPNL0000000001XX"));
        var allowList = List.of("did:web:company-a.example.com", "BPNL0000000001XX");

        assertThat(function.evaluate(Operator.IS_ANY_OF, allowList, null, ctx)).isTrue();
    }

    @ParameterizedTest
    @EnumSource(value = Operator.class, names = {"GT", "GEQ", "LT", "LEQ", "NEQ"})
    void evaluate_unsupportedOperator_returnsFalseWithProblem(Operator operator) {
        var ctx = contextWith(membershipCredential("did:web:company.example.com"));

        assertThat(function.evaluate(operator, "did:web:company.example.com", null, ctx)).isFalse();
        verify(ctx).reportProblem(anyString());
    }

    @Test
    void evaluate_nullParticipantAgent_returnsFalseWithProblem() {
        var ctx = mock(ParticipantAgentPolicyContext.class);
        when(ctx.participantAgent()).thenReturn(null);

        assertThat(function.evaluate(Operator.EQ, "did:web:company.example.com", null, ctx)).isFalse();
        verify(ctx).reportProblem(anyString());
    }

    @Test
    void evaluate_noVcClaim_returnsFalseWithProblem() {
        var ctx = contextWithClaims(Map.of());

        assertThat(function.evaluate(Operator.EQ, "did:web:company.example.com", null, ctx)).isFalse();
        verify(ctx).reportProblem(anyString());
    }

    @Test
    void evaluate_emptyVcList_returnsFalseWithProblem() {
        var ctx = contextWithClaims(Map.of("vc", List.of()));

        assertThat(function.evaluate(Operator.EQ, "did:web:company.example.com", null, ctx)).isFalse();
        verify(ctx).reportProblem(anyString());
    }

    @Test
    void evaluate_noMembershipCredential_returnsFalseWithProblem() {
        var otherVc = credential("SomeOtherCredential", "did:web:company.example.com");
        var ctx = contextWith(otherVc);

        assertThat(function.evaluate(Operator.EQ, "did:web:company.example.com", null, ctx)).isFalse();
        verify(ctx).reportProblem(anyString());
    }

    @Test
    void evaluate_holderIdentifierDroppedByJsonLd_fallsBackToCredentialSubjectId() {
        // Simulates the case where JSON-LD expansion drops holderIdentifier because
        // it is not defined in the VC's @context (e.g., only https://www.w3.org/2018/credentials/v1).
        // The credential subject id (from JWT sub claim) is used as fallback.
        var subject = mock(CredentialSubject.class);
        when(subject.getClaims()).thenReturn(Map.of()); // holderIdentifier dropped by JSON-LD
        when(subject.getId()).thenReturn("did:web:company.example.com");

        var vc = mock(VerifiableCredential.class);
        when(vc.getType()).thenReturn(List.of("VerifiableCredential", "MembershipCredential"));
        when(vc.getCredentialSubject()).thenReturn(List.of(subject));

        var ctx = contextWithClaims(Map.of("vc", List.of(vc)));

        assertThat(function.evaluate(Operator.EQ, "did:web:company.example.com", null, ctx)).isTrue();
        verify(ctx, never()).reportProblem(anyString());
    }

    @Test
    void evaluate_holderIdentifierClaimTakesPrecedenceOverSubjectId() {
        var subject = mock(CredentialSubject.class);
        when(subject.getClaims()).thenReturn(Map.of("holderIdentifier", "BPNL0000000001XX"));
        when(subject.getId()).thenReturn("did:web:company.example.com");

        var vc = mock(VerifiableCredential.class);
        when(vc.getType()).thenReturn(List.of("VerifiableCredential", "MembershipCredential"));
        when(vc.getCredentialSubject()).thenReturn(List.of(subject));

        var ctx = contextWithClaims(Map.of("vc", List.of(vc)));

        assertThat(function.evaluate(Operator.EQ, "BPNL0000000001XX", null, ctx)).isTrue();
    }

    @Test
    void evaluate_neitherClaimNorSubjectId_returnsFalseWithProblem() {
        var subject = mock(CredentialSubject.class);
        when(subject.getClaims()).thenReturn(Map.of());
        when(subject.getId()).thenReturn(null);

        var vc = mock(VerifiableCredential.class);
        when(vc.getType()).thenReturn(List.of("VerifiableCredential", "MembershipCredential"));
        when(vc.getCredentialSubject()).thenReturn(List.of(subject));

        var ctx = contextWithClaims(Map.of("vc", List.of(vc)));

        assertThat(function.evaluate(Operator.EQ, "did:web:company.example.com", null, ctx)).isFalse();
        verify(ctx).reportProblem(anyString());
    }

    // --- helpers ---

    private ParticipantAgentPolicyContext contextWith(VerifiableCredential vc) {
        return contextWithClaims(Map.of("vc", List.of(vc)));
    }

    private ParticipantAgentPolicyContext contextWithClaims(Map<String, Object> claims) {
        var agent = mock(ParticipantAgent.class);
        when(agent.getClaims()).thenReturn(claims);

        var ctx = mock(ParticipantAgentPolicyContext.class);
        when(ctx.participantAgent()).thenReturn(agent);
        return ctx;
    }

    private VerifiableCredential membershipCredential(String holderIdentifier) {
        return credential("MembershipCredential", holderIdentifier);
    }

    private VerifiableCredential credential(String type, String holderIdentifier) {
        var subject = mock(CredentialSubject.class);
        when(subject.getClaims()).thenReturn(Map.of("holderIdentifier", holderIdentifier));

        var vc = mock(VerifiableCredential.class);
        when(vc.getType()).thenReturn(List.of("VerifiableCredential", type));
        when(vc.getCredentialSubject()).thenReturn(List.of(subject));
        return vc;
    }
}
