{{- /* SPDX-License-Identifier: Apache-2.0 */ -}}

{{/*
common.waitForPostgres - initContainer that blocks until a CNPG "-rw" Service
accepts TCP connections on port 5432, so the main container never races the
Cluster's own bootstrap and gets restarted by Kubernetes after a hard crash.

Usage:
{{ include "common.waitForPostgres" (dict "host" (printf "%s-rw" (include "edc-connector.fullname" .)) "waitForDb" .Values.waitForDb) | nindent 8 }}
(placed as the sole/only entry under a "initContainers:" key, sibling of "containers:")
*/}}
{{- define "common.waitForPostgres" -}}
{{- if .waitForDb.enabled -}}
- name: wait-for-postgres
  image: {{ .waitForDb.image }}
  command:
    - sh
    - -c
    - |
      elapsed=0
      until nc -z -w2 {{ .host }} 5432; do
        elapsed=$((elapsed+2))
        if [ "$elapsed" -ge {{ .waitForDb.timeoutSeconds }} ]; then
          echo "Timed out after {{ .waitForDb.timeoutSeconds }}s waiting for {{ .host }}:5432" >&2
          exit 1
        fi
        echo "Waiting for {{ .host }}:5432 to accept connections... (${elapsed}s)"
        sleep 2
      done
{{- end }}
{{- end -}}

{{/*
common.waitForPostgresAuth - initContainer that blocks until a specific role
can authenticate against a specific database, e.g. one provisioned via a CNPG
Database/DatabaseRole CR on a Cluster it doesn't own the bootstrap of. The
Cluster's "-rw" Service (see common.waitForPostgres) accepts TCP connections
as soon as the Cluster itself is healthy, but that's before CNPG has
necessarily finished reconciling an additional Database/DatabaseRole
declared on top of it - the app then hard-crashes on "password
authentication failed" instead of a plain connection refusal.

Usage:
{{ include "common.waitForPostgresAuth" (dict "host" (printf "%s-rw" (include "edc-connector.fullname" .)) "database" "identityhub" "secretName" "..." "waitForDb" .Values.waitForDb) | nindent 8 }}
*/}}
{{- define "common.waitForPostgresAuth" -}}
{{- if .waitForDb.enabled -}}
- name: wait-for-postgres-auth
  image: {{ .waitForDb.postgresClientImage }}
  env:
    - name: PGHOST
      value: {{ .host | quote }}
    - name: PGDATABASE
      value: {{ .database | quote }}
    - name: PGUSER
      valueFrom:
        secretKeyRef:
          name: {{ .secretName }}
          key: username
    - name: PGPASSWORD
      valueFrom:
        secretKeyRef:
          name: {{ .secretName }}
          key: password
  command:
    - sh
    - -c
    - |
      elapsed=0
      until psql -c 'SELECT 1' >/dev/null 2>&1; do
        elapsed=$((elapsed+2))
        if [ "$elapsed" -ge {{ .waitForDb.timeoutSeconds }} ]; then
          echo "Timed out after {{ .waitForDb.timeoutSeconds }}s waiting to authenticate as $PGUSER against $PGHOST/$PGDATABASE" >&2
          exit 1
        fi
        echo "Waiting to authenticate as $PGUSER against $PGHOST/$PGDATABASE... (${elapsed}s)"
        sleep 2
      done
{{- end }}
{{- end -}}
