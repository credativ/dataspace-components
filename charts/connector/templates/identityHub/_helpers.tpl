{{- /* SPDX-License-Identifier: Apache-2.0 */ -}}

{{/*
Expand the name of the chart.
*/}}
{{- define "edc-connector-identity-hub.name" -}}
{{- printf "%s-identity-hub" (include "edc-connector.name" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this (by the DNS naming spec).
If release name contains chart name it will be used as a full name.
*/}}
{{- define "edc-connector-identity-hub.fullname" -}}
{{- printf "%s-identity-hub" (include "edc-connector.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "edc-connector-identity-hub.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "edc-connector-identity-hub.labels" -}}
helm.sh/chart: {{ include "edc-connector-identity-hub.chart" . }}
{{ include "edc-connector-identity-hub.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "edc-connector-identity-hub.selectorLabels" -}}
app.kubernetes.io/name: {{ include "edc-connector-identity-hub.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "edc-connector-identity-hub.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "edc-connector-identity-hub.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}
