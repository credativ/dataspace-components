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
