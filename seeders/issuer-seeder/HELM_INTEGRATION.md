# Helm Integration für Issuer Seeder

Dieser Seeder kann als **Kubernetes Job** oder als **initContainer** in das Helm Chart des EDC Issuer Service eingebunden werden.

## 1. Konfiguration über Umgebungsvariablen

Die Konfiguration erfolgt über Secrets oder ConfigMaps:

```yaml
env:
  - name: ISSUER_KEY
    valueFrom:
      secretKeyRef:
        name: edc-issuer-secrets
        key: api-key
  - name: ISSUER_DOMAIN
    value: "issuer.example.com"
  - name: ISSUER_DID
    value: "did:web:issuer.example.com:issuer"
  - name: DEFINITIONS_DIR
    value: "/app/definitions"
```

## 2. Einbinden der Definitionen (Volume Mounts)

Die JSON-Definitionen sollten über eine `ConfigMap` bereitgestellt werden:

```yaml
volumes:
  - name: definitions-volume
    configMap:
      name: issuer-definitions-config

volumeMounts:
  - name: definitions-volume
    mountPath: /app/definitions/attestations
    subPath: attestations
  - name: definitions-volume
    mountPath: /app/definitions/credentials
    subPath: credentials
  - name: definitions-volume
    mountPath: /app/definitions/participants
    subPath: participants
```

## 3. Deployment-Optionen

### Als Init-Container (Empfohlen)
Sorgt dafür, dass der Issuer bereit ist, bevor der Service startet.

```yaml
initContainers:
  - name: issuer-seeder
    image: my-registry/issuer-seeder:latest
    args: ["--sync", "-v"] # Sync-Modus mit verbose output
    envFrom:
      - configMapRef:
          name: issuer-seeder-config
    volumeMounts:
      - name: definitions-volume
        mountPath: /app/definitions
```

### Als Kubernetes Job
Nützlich für nachträgliche Konfigurationsänderungen.

```yaml
apiVersion: batch/v1
kind: Job
metadata:
  name: issuer-initialization
spec:
  template:
    spec:
      containers:
      - name: seeder
        image: my-registry/issuer-seeder:latest
        args: ["--sync"]
        # ... env and volumeMounts
      restartPolicy: OnFailure
```

## 4. Lokale Tests mit Docker

```bash
docker build -t issuer-seeder .
docker run --rm \
  -e ISSUER_KEY="my-key" \
  -e ISSUER_DOMAIN="localhost:8080" \
  -e ISSUER_DID="did:web:localhost:8080:issuer" \
  -v $(pwd)/definitions:/app/definitions \
  issuer-seeder --sync --debug
```
