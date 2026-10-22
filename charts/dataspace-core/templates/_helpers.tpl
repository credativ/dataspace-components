{{- /* SPDX-License-Identifier: Apache-2.0 */ -}}

{{/*
Expand the name of the chart.
*/}}
{{- define "dataspace-core.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this (by the DNS naming spec).
If release name contains chart name it will be used as a full name.
*/}}
{{- define "dataspace-core.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "dataspace-core.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "dataspace-core.labels" -}}
helm.sh/chart: {{ include "dataspace-core.chart" . }}
{{ include "dataspace-core.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "dataspace-core.selectorLabels" -}}
app.kubernetes.io/name: {{ include "dataspace-core.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "dataspace-core.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "dataspace-core.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}


{{/*
Generate did string based on values
*/}}

{{- define "dataspace-core.issuer-did" -}}
{{- printf "did:web:%s%s" .Values.ingress.hostname ( .Values.issuerservice.didSubpath | replace "/" ":" ) }}
{{- end }}

{{/*
Validate required values are set.
Call this at the top of deployment.yaml to fail fast on missing secrets.
*/}}
{{- define "dataspace-core.validateRequiredValues" -}}
{{- if not .Values.issuerservice.superuserKey }}
  {{- fail "issuerservice.superuserKey must be set. Format: base64(username).base64(password) — e.g. printf '%s.%s' $(echo -n 'user' | base64) $(echo -n 'password' | base64)" }}
{{- end }}
{{- end }}

{{/*
Name of the Kubernetes Secret where OpenBao init credentials are stored.
Derived from the release name by default; override via
openbao.server.extraEnvironmentVars.BAO_INIT_SECRET_NAME.
*/}}
{{- define "dataspace-core.openbaoInitSecretName" -}}
{{- .Values.openbao.server.extraEnvironmentVars.BAO_INIT_SECRET_NAME | default (printf "%s-openbao-credentials" .Release.Name) -}}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "dataspace-core-nginx.serviceAccountName" -}}
{{- if .Values.nginx.serviceAccount.create }}
{{- default (include "dataspace-core-nginx.fullname" .) .Values.nginx.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.nginx.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
OTLP/gRPC endpoint for trace export. When jaeger.enabled=true, derives the
address of this chart's own local Jaeger instance from the release name.
Otherwise falls back to opentelemetry.otlpEndpoint, which must be set
explicitly to an external/shared OTLP collector.
*/}}
{{- define "dataspace-core.otlpEndpoint" -}}
{{- if .Values.jaeger.enabled -}}
{{- printf "http://%s-jaeger:4317" .Release.Name -}}
{{- else -}}
{{- .Values.opentelemetry.otlpEndpoint -}}
{{- end -}}
{{- end }}

{{/*
Generate proxy environment variables from global.proxySettings.
Produces http_proxy, https_proxy, no_proxy and JAVA_TOOL_OPTIONS.
noProxy is reused for Java nonProxyHosts with commas replaced by pipes.
*/}}
{{- define "dataspace-core.proxyEnv" -}}
{{- $p := .Values.global.proxySettings -}}
{{- if and $p $p.host $p.port -}}
{{- $url := printf "http://%s:%s" $p.host (toString $p.port) }}
- name: http_proxy
  value: {{ $url | quote }}
- name: https_proxy
  value: {{ $url | quote }}
{{- if $p.noProxy }}
- name: no_proxy
  value: {{ $p.noProxy | quote }}
{{- end }}
{{- $javaOpts := printf "-Dhttp.proxyHost=%s -Dhttp.proxyPort=%s -Dhttps.proxyHost=%s -Dhttps.proxyPort=%s" $p.host (toString $p.port) $p.host (toString $p.port) -}}
{{- if $p.noProxy -}}
{{- $noProxyJava := $p.noProxy | replace "," "|" -}}
{{- $javaOpts = printf "%s -Dhttp.nonProxyHosts=%s -Dhttps.nonProxyHosts=%s" $javaOpts $noProxyJava $noProxyJava -}}
{{- end }}
- name: JAVA_TOOL_OPTIONS
  value: {{ $javaOpts | quote }}
{{- end }}
{{- end }}
