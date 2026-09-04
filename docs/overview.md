# How It Works

A prose overview of how the dataspace-components platform operates: the roles involved,
the protocols they speak, and the lifecycle of a data exchange — from initial setup to a
completed transfer. It is meant to be read top-to-bottom before diving into the
diagram-level [`architecture.md`](architecture.md) or the hands-on
[`quick-start.md`](quick-start.md).

---

## The idea in one paragraph

A *dataspace* lets independent organizations exchange data with each other without giving up
control over it. Instead of copying data into a central platform, every organization keeps its
own data and runs a *connector* that offers the data under machine-readable usage rules
(*policies*). A consumer discovers what is on offer, negotiates a contract that satisfies those
policies, and only then receives access to the data. Trust between parties is not assumed — it is
proven cryptographically with *Verifiable Credentials*. This project provides the building blocks
to run such a dataspace on top of the [Eclipse Dataspace Components (EDC)](https://eclipse-edc.github.io/docs/).

---

## Roles

A running dataspace is made up of a small number of roles. A single organization can play more
than one of them at the same time.

- **Participant** — an organization that takes part in the dataspace. Each participant has a
  stable decentralized identity (`did:web:…`) and runs its own connector and Identity Hub.
- **Provider** — a participant that *offers* data. It publishes *assets*, attaches *policies* to
  them, and bundles both into *contract definitions* that describe under which conditions the data
  may be consumed.
- **Consumer** — a participant that *wants* data. It browses providers' catalogs, negotiates
  contracts, and pulls the data once a contract is in place.
- **Issuer / Dataspace Core** — a single, dataspace-wide authority that issues Verifiable
  Credentials (for example a `MembershipCredential` proving a participant belongs to the
  dataspace). There is exactly one Dataspace Core per dataspace; every participant trusts the
  issuer's identity.

Provider and Consumer are *roles*, not fixed installations: the same connector can act as a
provider for some assets and a consumer for others.

---

## Components behind the roles

Each participant runs three cooperating pieces (see [`architecture.md`](architecture.md) for the
full diagram):

- **EDC Connector** — the workhorse. It speaks the dataspace protocols to other connectors,
  evaluates policies, and moves data through its control plane and data plane.
- **Identity Hub** — the participant's credential wallet. It stores the participant's Verifiable
  Credentials and answers presentation requests from counterparties.
- **Dashboard** — a web UI for operators to manage assets, policies, contracts, negotiations, and
  transfers, and to browse remote catalogs. It talks to the connector's management API.

The Dataspace Core additionally runs the **Issuer Service**, which issues credentials and manages
credential definitions.

---

## The protocols, in words

Two protocols carry all cross-participant traffic:

- **DSP — Dataspace Protocol.** The business-level protocol between two connectors. It covers
  *catalog requests* (what data is on offer), *contract negotiation* (agreeing on usage rules),
  and *transfer processes* (setting up the actual data flow). DSP is spoken provider-connector to
  consumer-connector over HTTPS.
- **DCP — Decentralized Claims Protocol.** The trust layer. Before a connector honors a request,
  it asks the counterparty's Identity Hub to *present* the required Verifiable Credentials, then
  verifies that they were signed by a trusted issuer. DCP is how "is this counterparty really a
  member of the dataspace?" gets answered without a central login.

On top of these sits **policy-based access control**. Policies are expressed in
[ODRL](https://www.w3.org/TR/odrl-model/) and evaluated by the connector's policy engine against
the credentials a counterparty presents. In this platform, access decisions come down to a small,
well-defined set of constraints (membership, holder identity, data-access level) — see
[`edc-policies.md`](edc-policies.md) for the exact keys, operators, and ready-to-use examples.

---

## Lifecycle of a data exchange

From an empty cluster to a completed transfer, the flow is always the same four stages. The
diagram-level sequence for stages 2–4 lives in [`architecture.md`](architecture.md); here is the
narrative.

### 1. Seeding (one-time setup)

Before any exchange can happen, the dataspace has to be bootstrapped. The **issuer seeder**
registers credential definitions and trusted issuers in the Issuer Service. The **participant
seeder** registers each participant in its Identity Hub and requests the credentials it needs (for
example a `MembershipCredential`), which the Issuer Service then issues and pushes into the hub.
The **provider seeder** loads the provider's assets, policies, and contract definitions. In
Kubernetes this happens automatically through Helm-hook Jobs — see
[`auto-seeding.md`](auto-seeding.md).

### 2. Catalog discovery

The consumer asks its connector for a provider's catalog. The consumer connector sends a DSP
*catalog request* to the provider connector, which uses DCP to check the consumer's membership
credential before answering. The response is a catalog of datasets the consumer is allowed to see.

### 3. Contract negotiation

The consumer picks an asset and starts a negotiation. The provider connector re-evaluates the
relevant policies (access policy and contract policy) against the consumer's presented credentials.
If the credentials satisfy the policies, the negotiation is *finalized* and both sides hold a
*contract agreement*; otherwise it is terminated.

### 4. Data transfer (consumer pull)

With an agreement in hand, the consumer starts a *transfer process*. The provider issues an
*Endpoint Data Reference (EDR)* — an endpoint plus a short-lived access token. The consumer's data
plane uses the EDR to pull the actual data (for example an Asset Administration Shell payload from
a BaSyx backend). The data never passes through a central broker; it flows directly from the
provider's data source to the consumer.

---

## Where to go next

| You want to… | Read |
|---|---|
| See the component, flow, and deployment diagrams | [`architecture.md`](architecture.md) |
| Deploy a dataspace and run your first transfer | [`quick-start.md`](quick-start.md) |
| Understand and write access policies | [`edc-policies.md`](edc-policies.md) |
| Bootstrap issuers and participants automatically | [`auto-seeding.md`](auto-seeding.md) |
| Browse all documentation by topic | [`README.md`](README.md) |
