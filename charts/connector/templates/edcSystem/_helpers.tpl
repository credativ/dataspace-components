{{/*
Expand the name of the chart.
*/}}
{{- define "edc-connector-edc-system.name" -}}
{{- printf "%s-edc-system" (include "edc-connector.name" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this (by the DNS naming spec).
If release name contains chart name it will be used as a full name.
*/}}
{{- define "edc-connector-edc-system.fullname" -}}
{{- printf "%s-edc-system" (include "edc-connector.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "edc-connector-edc-system.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "edc-connector-edc-system.labels" -}}
helm.sh/chart: {{ include "edc-connector-edc-system.chart" . }}
{{ include "edc-connector-edc-system.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "edc-connector-edc-system.selectorLabels" -}}
app.kubernetes.io/name: {{ include "edc-connector-edc-system.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Derive the EDC provider base URL.
If edcSystem.edcProvider.baseURL is set, it is used as-is.
Otherwise the URL is derived from ingress.hostname and ingress.subpath,
using https when ingress.tls=true, http otherwise.
*/}}
{{- define "edc-connector-edc-system.edcProviderBaseURL" -}}
{{- if .Values.edcSystem.edcProvider.baseURL -}}
{{- .Values.edcSystem.edcProvider.baseURL -}}
{{- else -}}
{{- $scheme := ternary "https" "http" .Values.ingress.tls -}}
{{- printf "%s://%s%s" $scheme .Values.ingress.hostname .Values.ingress.subpath -}}
{{- end -}}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "edc-connector-edc-system.serviceAccountName" -}}
{{- if .Values.edcSystem.serviceAccount.create }}
{{- default (include "edc-connector-edc-system.fullname" .) .Values.edcSystem.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.edcSystem.serviceAccount.name }}
{{- end }}
{{- end }}
