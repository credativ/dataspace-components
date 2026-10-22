{{- /* SPDX-License-Identifier: Apache-2.0 */ -}}

{{/*
Expand the name of the chart.
*/}}
{{- define "dataspace-core-issuer-seeder.name" -}}
{{- printf "%s-issuer-seeder" (include "dataspace-core.name" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
*/}}
{{- define "dataspace-core-issuer-seeder.fullname" -}}
{{- printf "%s-issuer-seeder" (include "dataspace-core.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "dataspace-core-issuer-seeder.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "dataspace-core-issuer-seeder.labels" -}}
helm.sh/chart: {{ include "dataspace-core-issuer-seeder.chart" . }}
{{ include "dataspace-core-issuer-seeder.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "dataspace-core-issuer-seeder.selectorLabels" -}}
app.kubernetes.io/name: {{ include "dataspace-core-issuer-seeder.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "dataspace-core-issuer-seeder.serviceAccountName" -}}
{{- if .Values.issuerSeeder.serviceAccount.create }}
{{- default (include "dataspace-core-issuer-seeder.fullname" .) .Values.issuerSeeder.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.issuerSeeder.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Derive the issuer base URL (scheme + hostname + subpath) the seeder targets.
If issuerSeeder.issuerHostname is set (e.g. an in-cluster Service host:port for
bypass/e2e), use it; otherwise fall back to ingress.hostname.
Uses https when ingress.tls=true, http otherwise.
The Python seeder appends the API paths (e.g. /api/identity/... or /api/admin/...) itself.
*/}}
{{- define "dataspace-core-issuer-seeder.issueradminURL" -}}
{{- $hostname := coalesce .Values.issuerSeeder.issuerHostname .Values.ingress.hostname -}}
{{- $scheme := ternary "https" "http" .Values.ingress.tls -}}
{{- $subpath := .Values.ingress.subpath | default "" -}}
{{- printf "%s://%s%s" $scheme $hostname $subpath -}}
{{- end }}
