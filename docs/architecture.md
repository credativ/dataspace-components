# Architecture

Detailed architecture diagrams for the dataspace-components platform.

---

## 1. Component Architecture

All components and their internal structure.

```mermaid
graph TB
    subgraph Seeders["Initialization Scripts (Python, zero-dependency)"]
        IS_S["issuer_seeder\nSets up credential definitions\n& trusted issuers"]
        PS["participant_seeder\nRegisters participants\nin Identity Hub"]
        PRS["provider_seeder\nSeeds assets, policies,\ncontract definitions"]
    end

    subgraph Dashboard["Dashboard"]
        DS["Fastify + React SPA\n(TypeScript, Node.js 24, Port 8080)"]
        PGD[("PostgreSQL\n(Drizzle ORM,\nshared CNPG cluster)")]
        Auth["Session auth\n(bcrypt, PG-backed sessions)"]
        DS --- PGD
        DS --- Auth
    end

    subgraph DataspaceCore["Dataspace Core — one instance per dataspace"]
        subgraph IssuerSvc["Issuer Service (:9876)"]
            ISS["Eclipse EDC runtime\nwith superuser-seed extension"]
            ISDB[("PostgreSQL\n(credential definitions\n& attestations)")]
            ISS --- ISDB
        end
        RS["Registration Service"]
    end

    subgraph ProviderNS["Provider Participant"]
        subgraph PC_box["EDC Connector (Ports 19191–19194, 19291)"]
            PC["Eclipse EDC runtime"]
            PC_ext["Extensions:\n· dcp-impl (VC policy evaluation)\n· dsp-bearer-token-compat\n· contract-negotiation-scope-compat\n· mtls-client-cert\n· did-example-resolver\n· request-body-capture"]
            PC --- PC_ext
        end
        subgraph IHP_box["Identity Hub (Ports 19292–19295)"]
            IHP["Eclipse EDC\nIdentity Hub"]
            VaultP[("HashiCorp Vault\n(keys & secrets)")]
            IHP --- VaultP
        end
        PC --- IHP
    end

    subgraph ConsumerNS["Consumer Participant"]
        subgraph CC_box["EDC Connector (Ports 29191–29194, 29291)"]
            CC["Eclipse EDC runtime"]
            CC_ext["Extensions:\n· dcp-impl (VC policy evaluation)\n· dsp-bearer-token-compat\n· contract-negotiation-scope-compat\n· mtls-client-cert\n· did-example-resolver\n· request-body-capture"]
            CC --- CC_ext
        end
        subgraph IHC_box["Identity Hub (Ports 29292–29295)"]
            IHC["Eclipse EDC\nIdentity Hub"]
            VaultC[("HashiCorp Vault\n(keys & secrets)")]
            IHC --- VaultC
        end
        CC --- IHC
    end

    subgraph BaSyx["BaSyx Infrastructure — external"]
        KC["Keycloak :9097\n(OAuth2 / RBAC)"]
        AAS["AAS Environment :8081"]
        REG["AAS Registry :8082"]
        SREG["Submodel Registry :8083"]
        DISC["AAS Discovery :8084"]
        AAS_UI["AAS Web UI :3000"]
    end

    subgraph Observability["Observability (optional)"]
        OTEL["OpenTelemetry Agent\n(auto-instrumentation)"]
        Jaeger["Jaeger\n(distributed tracing)"]
        OTEL --> Jaeger
    end

    %% User interactions
    User(["Browser / User"]) -->|"HTTP"| DS
    DS -->|"Management API\n(x-api-key)"| PC
    DS -->|"Management API\n(x-api-key)"| CC

    %% Seeding
    IS_S -->|"POST credential defs\n& trusted issuers"| ISS
    PS -->|"POST participant\n& push VCs"| IHP
    PS -->|"POST participant\n& push VCs"| IHC
    PRS -->|"POST assets, policies,\ncontract definitions"| PC

    %% DSP
    PC <-->|"Dataspace Protocol (DSP)\nHTTPS"| CC

    %% DCP (VC exchange)
    PC -->|"DCP: request VCs"| IHC
    CC -->|"DCP: request VCs"| IHP

    %% VC issuance
    ISS -->|"issues VCs\n(MembershipCredential)"| IHP
    ISS -->|"issues VCs\n(MembershipCredential)"| IHC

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
    participant ISDB as PostgreSQL<br/>(attestations)
    participant IH as Identity Hub<br/>(Provider or Consumer)
    participant PC as EDC Connector<br/>(Provider)
    participant CC as EDC Connector<br/>(Consumer)

    Note over IS_S,ISS: Step 1 — Bootstrap Issuer Service

    IS_S->>ISS: POST /api/v1/credentials/definitions<br/>(membership-credential-def)
    IS_S->>ISS: POST /api/v1/trusted-issuers<br/>(did:web:dataspace-issuer)
    IS_S->>ISDB: INSERT membership_attestations<br/>(participantId, membership.since)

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
    PC->>PC: MembershipCredentialEvaluationFunction:<br/>check membership.since ≤ now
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
            CNPG["CloudNativePG Operator\n(manages all PostgreSQL clusters)"]
        end

        subgraph core["Namespace: aas-dataspace-*-core\n(Dataspace Core — one per dataspace)"]
            ISS_pod["Issuer Service Pod\n(image: dataspace-components/issuerservice)"]
            ISS_svc["Service (ClusterIP)"]
            ISS_ing["Ingress\n(did:web endpoint)"]
            ISS_pg["PostgreSQL Cluster\n(CloudNativePG)"]
            ISS_vault["HashiCorp Vault\n(issuer keys)"]
            ISS_pod --- ISS_svc
            ISS_svc --- ISS_ing
            ISS_pod --- ISS_pg
            ISS_pod --- ISS_vault
            CNPG -.->|"manages"| ISS_pg
        end

        subgraph participant["Namespace: aas-dataspace-*-{participant}\n(per dataspace participant)"]
            subgraph edc_deploy["EDC Connector Deployment"]
                EDC_pod["EDC Connector Pod\n(image: dataspace-components/connector)"]
                EDC_svc["Services:\n· API :19191\n· Management :19193\n· Protocol :19194\n· Public :19291"]
                EDC_ing["Ingress\n(management + protocol)"]
                EDC_pod --- EDC_svc
                EDC_svc --- EDC_ing
            end

            subgraph ih_deploy["Identity Hub Deployment"]
                IH_pod["Identity Hub Pod\n(image: dataspace-components/connector)"]
                IH_svc["Services:\n· API :19292\n· Management :19294\n· Identity API :19295"]
                IH_ing["Ingress\n(did:web endpoint)"]
                IH_pod --- IH_svc
                IH_svc --- IH_ing
            end

            Vault_inst["HashiCorp Vault\n(participant keys & secrets)"]
            CNPG_inst[("Shared CNPG Cluster\n(identityhub + edcsystem DBs)")]
            EDC_sys["Dashboard Pod\n(Fastify + SPA, Port 8080)"]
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
            Jaeger_pod["Jaeger\n(distributed tracing)"]
            OTEL_col["OpenTelemetry Collector"]
            OTEL_col --> Jaeger_pod
        end
    end

    subgraph External["External Services"]
        KC_ext["Keycloak\n(OAuth2 / RBAC)"]
        AAS_ext["BaSyx AAS Stack\n(AAS Env, Registry,\nSubmodel Registry,\nDiscovery)"]
        Registry["Container Registry\n(ghcr.io/credativ/dataspace-components)"]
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

GitLab CI/CD pipeline stages for building and packaging all components.

```mermaid
graph LR
    subgraph build["Stage: build"]
        B1["build:connector\n(Gradle)"]
        B2["build:issuerservice\n(Gradle)"]
        B3["build:identity-hub\n(Gradle)"]
    end

    subgraph package["Stage: package"]
        P1["package:connector\n(Docker BuildKit\namd64 + arm64)"]
        P2["package:issuerservice\n(Docker BuildKit\namd64 + arm64)"]
        P3["package:identity-hub\n(Docker BuildKit\namd64 + arm64)"]
    end

    subgraph test_stage["Stage: test"]
        T1["helm unittest\n(dataspace-core)"]
        T2["helm unittest\n(edc-connector)"]
        T3["test:required-values\n(fail-fast validation)"]
    end

    subgraph chart_stage["Stage: chart"]
        C1["chart:lint\n(helm lint)"]
        C2["chart:package\n(helm package)"]
        C3["chart:push\n(OCI registry)"]
    end

    B1 --> P1
    B2 --> P2
    B3 --> P3
    P1 --> T1
    P2 --> T1
    P3 --> T1
    T1 --> C1
    T2 --> C1
    T3 --> C1
    C1 --> C2 --> C3

    Note1["Image tag:\n{edc-version}-{branch}-{commit-sha}"]
```
