{{- /* SPDX-License-Identifier: Apache-2.0 */ -}}

{{/*
Expand the name of the chart.
*/}}
{{- define "dataspace-core-issuer-dashboard.name" -}}
{{- printf "%s-issuer-dashboard" (include "dataspace-core.name" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this (by the DNS naming spec).
*/}}
{{- define "dataspace-core-issuer-dashboard.fullname" -}}
{{- printf "%s-issuer-dashboard" (include "dataspace-core.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "dataspace-core-issuer-dashboard.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "dataspace-core-issuer-dashboard.labels" -}}
helm.sh/chart: {{ include "dataspace-core-issuer-dashboard.chart" . }}
{{ include "dataspace-core-issuer-dashboard.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "dataspace-core-issuer-dashboard.selectorLabels" -}}
app.kubernetes.io/name: {{ include "dataspace-core-issuer-dashboard.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "dataspace-core-issuer-dashboard.serviceAccountName" -}}
{{- if .Values.issuerDashboard.serviceAccount.create }}
{{- default (include "dataspace-core-issuer-dashboard.fullname" .) .Values.issuerDashboard.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.issuerDashboard.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Derive the Issuer Service base URL (scheme + hostname + subpath) the dashboard targets.
If issuerDashboard.issuerDomain is set, it is used as-is. Otherwise the URL is
derived from issuerSeeder.issuerHostname (falling back to ingress.hostname) and
ingress.subpath, using https when ingress.tls=true, http otherwise.
*/}}
{{- define "dataspace-core-issuer-dashboard.issuerDomain" -}}
{{- if .Values.issuerDashboard.issuerDomain -}}
{{- .Values.issuerDashboard.issuerDomain -}}
{{- else -}}
{{- $hostname := coalesce .Values.issuerSeeder.issuerHostname .Values.ingress.hostname -}}
{{- $scheme := ternary "https" "http" .Values.ingress.tls -}}
{{- $subpath := .Values.ingress.subpath | default "" -}}
{{- printf "%s://%s%s" $scheme $hostname $subpath -}}
{{- end -}}
{{- end }}
