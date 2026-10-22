{{- /* SPDX-License-Identifier: Apache-2.0 */ -}}

{{/*
Expand the name of the chart.
*/}}
{{- define "edc-connector.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this (by the DNS naming spec).
If release name contains chart name it will be used as a full name.
*/}}
{{- define "edc-connector.fullname" -}}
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
{{- define "edc-connector.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "edc-connector.labels" -}}
helm.sh/chart: {{ include "edc-connector.chart" . }}
{{ include "edc-connector.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "edc-connector.selectorLabels" -}}
app.kubernetes.io/name: {{ include "edc-connector.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "edc-connector.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "edc-connector.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Name of the Kubernetes Secret where OpenBao init credentials are stored.
Derived from the release name by default; override via
openbao.server.extraEnvironmentVars.BAO_INIT_SECRET_NAME.
*/}}
{{- define "edc-connector.openbaoInitSecretName" -}}
{{- .Values.openbao.server.extraEnvironmentVars.BAO_INIT_SECRET_NAME | default (printf "%s-openbao-credentials" .Release.Name) -}}
{{- end }}

{{/*
Derive the DID Web identifier for this participant.
Computed from identityHub.ingress.hostname (falling back to ingress.hostname) and
identityHub.ingress.subpath. Each non-empty path segment becomes a colon-separated
component: /foo/bar → did:web:<host>:foo:bar.
*/}}
{{- define "edc-connector.participantDID" -}}
{{- $hostname := .Values.identityHub.ingress.hostname | default .Values.ingress.hostname -}}
{{- $subpath := .Values.identityHub.ingress.subpath | default "" -}}
{{- if $subpath -}}
{{- $segments := $subpath | trimPrefix "/" | replace "/" ":" -}}
did:web:{{ $hostname }}:{{ $segments }}
{{- else -}}
did:web:{{ $hostname }}
{{- end -}}
{{- end }}

{{/*
Derive the STS token URL for this participant.
Computed from identityHub hostname, subpath, and the configured STS service path.
*/}}
{{- define "edc-connector.stsTokenURL" -}}
{{- $hostname := .Values.identityHub.ingress.hostname | default .Values.ingress.hostname -}}
{{- $subpath := .Values.identityHub.ingress.subpath | default "" -}}
{{- $stsPath := .Values.identityHub.services.sts.path -}}
https://{{ $hostname }}{{ $subpath }}{{ $stsPath }}/token
{{- end }}

{{/*
Derive the OTLP gRPC endpoint for the Jaeger collector.
When jaeger.enabled is true, the subchart service is at <release-name>-jaeger:4317
in the same namespace. Otherwise, falls back to opentelemetry.jaegerEndpoint.
*/}}
{{- define "edc-connector.otlpEndpoint" -}}
{{- if .Values.jaeger.enabled -}}
{{- printf "http://%s-jaeger:4317" .Release.Name -}}
{{- else -}}
{{- .Values.opentelemetry.jaegerEndpoint -}}
{{- end -}}
{{- end }}

{{/*
Generate proxy environment variables from global.proxySettings.
Produces http_proxy, https_proxy, no_proxy and JAVA_TOOL_OPTIONS.
noProxy is reused for Java nonProxyHosts with commas replaced by pipes.
*/}}
{{- define "edc-connector.proxyEnv" -}}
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
