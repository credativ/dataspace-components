// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { belongsToParticipant, didB64, substitutePlaceholders } from '../src/services/identityHubService.js';

const cfg = {
  participantKey: 'key',
  participantDomain: 'https://host/participant-a',
  participantEdcDomain: 'https://host/participant-a/edc',
  participantDid: 'did:web:host:participant-a',
  issuerDid: 'did:web:host:issuer',
};

describe('didB64', () => {
  it('base64-encodes a DID', () => {
    expect(didB64('did:web:example')).toBe(Buffer.from('did:web:example').toString('base64'));
  });
});

describe('substitutePlaceholders', () => {
  it('replaces all seeder placeholders', () => {
    const out = substitutePlaceholders(
      {
        issuer: '${ISSUER_DID}',
        holder: '${PARTICIPANT_DID}',
        holderB64: '${PARTICIPANT_DID_BASE64}',
        domain: '${PARTICIPANT_DOMAIN}',
      },
      cfg,
    ) as Record<string, string>;

    expect(out.issuer).toBe(cfg.issuerDid);
    expect(out.holder).toBe(cfg.participantDid);
    expect(out.holderB64).toBe(didB64(cfg.participantDid));
    expect(out.domain).toBe(cfg.participantDomain);
  });

  it('leaves unrelated content intact', () => {
    const out = substitutePlaceholders({ a: 1, b: 'plain' }, cfg) as Record<string, unknown>;
    expect(out).toEqual({ a: 1, b: 'plain' });
  });
});

describe('belongsToParticipant', () => {
  const did = 'did:web:host:participant-a';

  it('matches on participantContextId when present', () => {
    expect(belongsToParticipant({ participantContextId: did }, did)).toBe(true);
    expect(belongsToParticipant({ participantContextId: 'other' }, did)).toBe(false);
  });

  it('falls back to nested verifiableCredential.credential.credentialSubject.id', () => {
    const cred = { verifiableCredential: { credential: { credentialSubject: { id: did } } } };
    expect(belongsToParticipant(cred, did)).toBe(true);
    expect(belongsToParticipant(cred, 'other')).toBe(false);
  });

  it('handles a credentialSubject array', () => {
    const cred = { credential: { credentialSubject: [{ id: 'x' }, { id: did }] } };
    expect(belongsToParticipant(cred, did)).toBe(true);
  });

  it('includes credentials whose ownership cannot be determined', () => {
    expect(belongsToParticipant({}, did)).toBe(true);
    expect(belongsToParticipant({ credential: { credentialSubject: {} } }, did)).toBe(true);
    expect(belongsToParticipant({ credential: { credentialSubject: { name: 'no-id' } } }, did)).toBe(true);
  });
});
