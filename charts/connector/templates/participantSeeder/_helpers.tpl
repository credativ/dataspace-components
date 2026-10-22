{{- /* SPDX-License-Identifier: Apache-2.0 */ -}}

{{/*
Expand the name of the chart.
*/}}
{{- define "edc-connector-participant-seeder.name" -}}
{{- printf "%s-participant-seeder" (include "edc-connector.name" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
*/}}
{{- define "edc-connector-participant-seeder.fullname" -}}
{{- printf "%s-participant-seeder" (include "edc-connector.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "edc-connector-participant-seeder.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "edc-connector-participant-seeder.labels" -}}
helm.sh/chart: {{ include "edc-connector-participant-seeder.chart" . }}
{{ include "edc-connector-participant-seeder.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "edc-connector-participant-seeder.selectorLabels" -}}
app.kubernetes.io/name: {{ include "edc-connector-participant-seeder.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "edc-connector-participant-seeder.serviceAccountName" -}}
{{- if .Values.participantSeeder.serviceAccount.create }}
{{- default (include "edc-connector-participant-seeder.fullname" .) .Values.participantSeeder.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.participantSeeder.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Derive the IdentityHub base URL (scheme + hostname + subpath).
If participantSeeder.ingress.hostname is set, use it; otherwise fall back to identityHub.ingress.hostname.
Uses https when identityHub.ingress.tls=true, http otherwise.
The Python seeder app appends the API paths (e.g. /api/identity/v1alpha/participants) itself.
*/}}
{{- define "edc-connector-participant-seeder.identityHubURL" -}}
{{- $hostname := coalesce .Values.participantSeeder.ingress.hostname .Values.identityHub.ingress.hostname .Values.ingress.hostname -}}
{{- $scheme := ternary "https" "http" .Values.identityHub.ingress.tls -}}
{{- $subpath := .Values.identityHub.ingress.subpath | default "" -}}
{{- printf "%s://%s%s" $scheme $hostname $subpath -}}
{{- end }}
