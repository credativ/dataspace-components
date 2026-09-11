# Architecture

Detailed architecture diagrams for the dataspace-components platform.

---

## 1. Component Architecture

All components and their internal structure.

```mermaid
graph TB
    subgraph Seeders["Initialization Scripts (Python, zero-dependency)"]
        IS_S["issuer_seeder<br/>Sets up credential definitions<br/>& trusted issuers"]
        PS["participant_seeder<br/>Registers participants<br/>in Identity Hub"]
        PRS["provider_seeder<br/>Seeds assets, policies,<br/>contract definitions"]
    end

    subgraph Dashboard["Dashboard"]
        DS["Fastify + React SPA<br/>(TypeScript, Node.js 24, Port 8080)"]
        PGD[("PostgreSQL<br/>(Drizzle ORM,<br/>shared CNPG cluster)")]
        Auth["Session auth<br/>(bcrypt, PG-backed sessions)"]
        DS --- PGD
        DS --- Auth
    end

    subgraph DataspaceCore["Dataspace Core — one instance per dataspace"]
        subgraph IssuerSvc["Issuer Service (:10010–10016, statuslist :6666)"]
            ISS["Eclipse EDC runtime<br/>Extensions: superuser-seed,<br/>request-body-capture"]
            ISDB[("PostgreSQL<br/>(credential definitions<br/>& attestations)")]
            ISS --- ISDB
        end
        ISD["Issuer Dashboard<br/>(Fastify + React SPA, :8080)"]
    end

    subgraph ProviderNS["Provider Participant"]
        subgraph PC_box["EDC Connector (Ports 19191–19194, 19291)"]
            PC["Eclipse EDC runtime"]
            PC_ext["Extensions:<br/>· dcp-impl (VC policy evaluation)<br/>· did-policy (HolderIdentifier policy)<br/>· dsp-bearer-token-compat<br/>· did-example-resolver<br/>· request-body-capture"]
            PC --- PC_ext
        end
        subgraph IHP_box["Identity Hub (Ports 7080–7084)"]
            IHP["Eclipse EDC<br/>Identity Hub"]
            IHP_ext["Extensions:<br/>· superuser-seed<br/>· did-example-resolver<br/>· request-body-capture<br/>· contract-negotiation-scope-compat"]
            VaultP[("HashiCorp Vault<br/>(keys & secrets)")]
            IHP --- IHP_ext
            IHP --- VaultP
        end
        PC --- IHP
    end

    subgraph ConsumerNS["Consumer Participant"]
        subgraph CC_box["EDC Connector (Ports 19191–19194, 19291 · separate namespace)"]
            CC["Eclipse EDC runtime"]
            CC_ext["Extensions:<br/>· dcp-impl (VC policy evaluation)<br/>· did-policy (HolderIdentifier policy)<br/>· dsp-bearer-token-compat<br/>· did-example-resolver<br/>· request-body-capture"]
            CC --- CC_ext
        end
        subgraph IHC_box["Identity Hub (Ports 7080–7084 · separate namespace)"]
            IHC["Eclipse EDC<br/>Identity Hub"]
            IHC_ext["Extensions:<br/>· superuser-seed<br/>· did-example-resolver<br/>· request-body-capture<br/>· contract-negotiation-scope-compat"]
            VaultC[("HashiCorp Vault<br/>(keys & secrets)")]
            IHC --- IHC_ext
            IHC --- VaultC
        end
        CC --- IHC
    end

    subgraph BaSyx["BaSyx Infrastructure — external"]
        KC["Keycloak :9097<br/>(OAuth2 / RBAC)"]
        AAS["AAS Environment :8081"]
        REG["AAS Registry :8082"]
        SREG["Submodel Registry :8083"]
        DISC["AAS Discovery :8084"]
        AAS_UI["AAS Web UI :3000"]
    end

    subgraph Observability["Observability (optional)"]
        OTEL["OpenTelemetry Agent<br/>(auto-instrumentation)"]
        Jaeger["Jaeger<br/>(distributed tracing)"]
        OTEL --> Jaeger
    end

    %% User interactions
    User(["Browser / User"]) -->|"HTTP"| DS
    DS -->|"Management API<br/>(x-api-key)"| PC
    DS -->|"Management API<br/>(x-api-key)"| CC

    %% Seeding
    IS_S -->|"POST credential defs<br/>& trusted issuers"| ISS
    PS -->|"POST participant<br/>& push VCs"| IHP
    PS -->|"POST participant<br/>& push VCs"| IHC
    PRS -->|"POST assets, policies,<br/>contract definitions"| PC

    %% DSP
    PC <-->|"Dataspace Protocol (DSP)<br/>HTTPS"| CC

    %% DCP (VC exchange)
    PC -->|"DCP: request VCs"| IHC
    CC -->|"DCP: request VCs"| IHP

    %% VC issuance
    ISS -->|"issues VCs<br/>(MembershipCredential)"| IHP
    ISS -->|"issues VCs<br/>(MembershipCredential)"| IHC

    %% BaSyx access
    PC -->|"mTLS · OAuth2 token"| AAS
    KC -->|"issues tokens"| PC
    KC -->|"issues tokens"| CC
    KC -->|"secures"| AAS

    %% Telemetry
    PC -.->|"traces"| OTEL
    CC -.->|"traces"| OTEL
    ISS -.->|"traces"| OTEL
```

---

## 2. Consumer-Pull Data Transfer Flow

Step-by-step sequence for a consumer pulling data from the provider via the Dataspace Protocol.

```mermaid
sequenceDiagram
    actor User
    participant DS as Dashboard<br/>Dashboard
    participant CC as Consumer<br/>EDC Connector
    participant IHC as Consumer<br/>Identity Hub
    participant PC as Provider<br/>EDC Connector
    participant IHP as Provider<br/>Identity Hub
    participant KC as Keycloak
    participant AAS as AAS Environment

    Note over User,AAS: Phase 1 — Catalog Discovery

    User->>DS: Query provider catalog
    DS->>CC: GET /v3/catalog/request<br/>(providerUrl, counterPartyId)
    CC->>PC: DSP CatalogRequest
    PC->>IHC: DCP: request MembershipCredential scope
    IHC-->>PC: VP (VerifiablePresentation with VCs)
    PC->>PC: PolicyEngine evaluates MembershipCredential
    PC-->>CC: DSP CatalogResponse (DCAT catalog)
    CC-->>DS: Catalog with datasets
    DS-->>User: Asset list

    Note over User,AAS: Phase 2 — Contract Negotiation

    User->>DS: Initiate negotiation (assetId, offerId)
    DS->>CC: POST /v3/contractnegotiations
    CC->>PC: DSP ContractRequest
    PC->>IHC: DCP: request VC scopes<br/>(MembershipCredential, DataProcessorCredential)
    IHC-->>PC: VP with requested VCs
    PC->>PC: PolicyEngine evaluates<br/>accessPolicy + contractPolicy
    PC-->>CC: DSP ContractAgreement
    CC-->>DS: negotiationId (FINALIZED)
    DS-->>User: Contract Agreement ID

    Note over User,AAS: Phase 3 — Data Transfer (Consumer Pull)

    User->>DS: Initiate transfer<br/>(agreementId, dataDestination)
    DS->>CC: POST /v3/transferprocesses<br/>(type: HttpData-PULL)
    CC->>PC: DSP TransferRequest
    PC->>KC: Request OAuth2 token<br/>(client_credentials)
    KC-->>PC: access_token
    PC-->>CC: DSP TransferStarted<br/>(EDR: endpoint + token)
    CC-->>DS: transferProcessId (STARTED)
    DS->>CC: GET /v3/edrs/{transferProcessId}/dataaddress
    CC-->>DS: Data Plane endpoint + auth token
    DS->>AAS: GET data<br/>(Bearer: token from EDR)
    AAS-->>DS: AAS data payload
    DS-->>User: Data / download link
```

---

## 3. Verifiable Credential Issuance & Policy Evaluation

How credentials are issued and evaluated during contract negotiation.

```mermaid
sequenceDiagram
    participant IS_S as Issuer Seeder<br/>(Python)
    participant PS as Participant Seeder<br/>(Python)
    participant ISS as Issuer Service
    participant IH as Identity Hub<br/>(Provider or Consumer)
    participant PC as EDC Connector<br/>(Provider)
    participant CC as EDC Connector<br/>(Consumer)

    Note over IS_S,ISS: Step 1 — Bootstrap Issuer Service

    IS_S->>ISS: POST attestation definition<br/>(membership-attestation-def, type "membership")
    IS_S->>ISS: POST /api/v1/credentials/definitions<br/>(membership-credential-def)
    IS_S->>ISS: POST /api/v1/trusted-issuers<br/>(did:web:dataspace-issuer)

    Note over PS,IH: Step 2 — Register Participant & Issue Credentials

    PS->>IH: POST /api/identity/v1alpha/participants<br/>(DID, keys)
    ISS->>IH: POST VC (MembershipCredential)<br/>signed by did:web:dataspace-issuer
    IH->>IH: Store VC in credential store<br/>(backed by HashiCorp Vault)

    Note over PC,CC: Step 3 — Policy Evaluation during Negotiation

    CC->>PC: DSP ContractRequest<br/>(consumerDid, offerId)
    PC->>PC: PolicyEngine: scope extraction<br/>MembershipCredential scope required
    PC->>IH: DCP ScopeRequest<br/>(org.eclipse.edc.vc.type:MembershipCredential:read)
    IH-->>PC: VerifiablePresentation (JWT)<br/>containing MembershipCredential

    PC->>PC: Verify VP signature<br/>(trusted issuer: did:web:dataspace-issuer)
    PC->>PC: MembershipCredentialEvaluationFunction:<br/>check MembershipCredential present
    alt Credential valid
        PC-->>CC: DSP ContractAgreement ✓
    else Credential invalid or missing
        PC-->>CC: DSP ContractNegotiationTerminated ✗
    end

    Note over PC,CC: Optional — DataAccess.level evaluation

    PC->>IH: DCP ScopeRequest<br/>(org.eclipse.edc.vc.type:DataProcessorCredential:read)
    IH-->>PC: VP with DataProcessorCredential
    PC->>PC: DataAccessLevelFunction:<br/>check contractVersion present<br/>& level eq rightOperand
```

---

## 4. Kubernetes Deployment Architecture

Production deployment via Helm charts on Kubernetes.

```mermaid
graph TB
    subgraph Cluster["Kubernetes Cluster"]
        subgraph cnpg["Namespace: cnpg-system"]
            CNPG["CloudNativePG Operator<br/>(manages all PostgreSQL clusters)"]
        end

        subgraph core["Namespace: aas-dataspace-*-core<br/>(Dataspace Core — one per dataspace)"]
            ISS_pod["Issuer Service Pod<br/>(image: dataspace-components/issuerservice)"]
            ISS_svc["Service (ClusterIP)"]
            ISS_ing["Ingress<br/>(did:web endpoint)"]
            ISS_pg["PostgreSQL Cluster<br/>(CloudNativePG)"]
            ISS_vault["HashiCorp Vault<br/>(issuer keys)"]
            ISS_pod --- ISS_svc
            ISS_svc --- ISS_ing
            ISS_pod --- ISS_pg
            ISS_pod --- ISS_vault
            CNPG -.->|"manages"| ISS_pg
        end

        subgraph participant["Namespace: aas-dataspace-*-{participant}<br/>(per dataspace participant)"]
            subgraph edc_deploy["EDC Connector Deployment"]
                EDC_pod["EDC Connector Pod<br/>(image: dataspace-components/connector)"]
                EDC_svc["Services:<br/>· API :19191<br/>· Management :19193<br/>· Protocol :19194<br/>· Public :19291"]
                EDC_ing["Ingress<br/>(management + protocol)"]
                EDC_pod --- EDC_svc
                EDC_svc --- EDC_ing
            end

            subgraph ih_deploy["Identity Hub Deployment"]
                IH_pod["Identity Hub Pod<br/>(image: dataspace-components/connector)"]
                IH_svc["Services:<br/>· API :7080<br/>· Identity :7081<br/>· Credentials :7082<br/>· DID :7083<br/>· STS :7084"]
                IH_ing["Ingress<br/>(did:web endpoint)"]
                IH_pod --- IH_svc
                IH_svc --- IH_ing
            end

            Vault_inst["HashiCorp Vault<br/>(participant keys & secrets)"]
            CNPG_inst[("Shared CNPG Cluster<br/>(identityhub + edcdashboard DBs)")]
            EDC_sys["Dashboard Pod<br/>(Fastify + SPA, Port 8080)"]
            EDC_sys_svc["Service + Ingress"]

            EDC_pod --- IH_pod
            EDC_pod --- Vault_inst
            IH_pod --- Vault_inst
            IH_pod --- CNPG_inst
            EDC_sys --- CNPG_inst
            EDC_sys --- EDC_svc
            EDC_sys --- EDC_sys_svc
        end

        subgraph otel_ns["Namespace: observability (optional)"]
            Jaeger_pod["Jaeger<br/>(distributed tracing)"]
            OTEL_col["OpenTelemetry Collector"]
            OTEL_col --> Jaeger_pod
        end
    end

    subgraph External["External Services"]
        KC_ext["Keycloak<br/>(OAuth2 / RBAC)"]
        AAS_ext["BaSyx AAS Stack<br/>(AAS Env, Registry,<br/>Submodel Registry,<br/>Discovery)"]
        Registry["Container Registry<br/>(ghcr.io/credativ/dataspace-components)"]
    end

    EDC_pod -.->|"pull images"| Registry
    IH_pod -.->|"pull images"| Registry
    ISS_pod -.->|"pull images"| Registry
    EDC_sys -.->|"pull images"| Registry

    EDC_pod -->|"OAuth2 token request"| KC_ext
    EDC_pod -->|"mTLS · OAuth2"| AAS_ext
    EDC_pod -.->|"traces"| OTEL_col
    IH_pod -.->|"traces"| OTEL_col
    ISS_pod -.->|"traces"| OTEL_col
```

---

## 5. CI/CD Pipeline

GitHub Actions workflows in `.github/workflows/`. Three categories: **CI** workflows
validate every push / pull request to `main`; **snapshot** workflows run on every push to
`main` and publish timestamp-tagged intermediate builds; **release** publishing promotes a
snapshot to a SemVer release — `promote-release` retags the snapshot images and then
packages + pushes the OCI charts (both from one `release-*` tag). All push to GHCR
(see [`docs/versioning.md`](versioning.md)).

```mermaid
graph LR
    subgraph ci["CI — validate on push / PR to main"]
        CI1["ci-connector<br/>(gradle build + e2e tests)"]
        CI2["ci-edc-dashboard<br/>(npm ci + npm audit)"]
        CI3["ci-issuer-dashboard<br/>(npm ci + npm audit)"]
        CI4["ci-seeders<br/>(pip install + compileall)"]
        CI5["ci-charts<br/>(ct lint + required-values<br/>+ helm-unittest)"]
        CI6["secret-scan<br/>(gitleaks)"]
    end

    subgraph snapshot["Snapshot — on push to main → GHCR"]
        SN1["snapshot-connector<br/>connector/**<br/>→ connector, identity-hub,<br/>issuerservice"]
        SN2["snapshot-edc-dashboard<br/>edc-dashboard/**<br/>→ edc-dashboard"]
        SN3["snapshot-issuer-dashboard<br/>issuer-dashboard/**<br/>→ issuer-dashboard"]
        SN4["snapshot-seeders<br/>seeders/**<br/>→ seeder images"]
        SN5["snapshot-charts<br/>charts/**<br/>→ OCI charts"]
    end

    subgraph release["Release — on release-* git tag → GHCR"]
        PR1["promote-release<br/>tag: release-*<br/>A. retag snapshot images<br/>to release SemVer"]
        PB4["promote-release<br/>(publish-charts job)<br/>B. OCI charts (after A)"]
    end

    Reg["ghcr.io/credativ/<br/>dataspace-components"]

    SN1 & SN2 & SN3 & SN4 -->|"docker buildx<br/>amd64 + arm64"| Reg
    SN5 -->|"helm push (OCI)"| Reg
    PR1 -->|"retag (no rebuild)"| Reg
    PR1 --> PB4
    PB4 -->|"helm push (OCI)"| Reg

    Note1["Release image tag = promoted snapshot as SemVer (+ latest if stable);<br/>chart = SemVer (lockstep with the release)"]
    Note2["Snapshot image tag = &lt;timestamp&gt;-&lt;branch&gt;-&lt;sha&gt; (+ main);<br/>chart = X.Y.Z-&lt;timestamp&gt;.&lt;branch&gt;.g&lt;sha&gt;"]
```
