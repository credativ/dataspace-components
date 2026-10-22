{{- /* SPDX-License-Identifier: Apache-2.0 */ -}}

{{/*
{{ include "common.ingress.class" ( dict "ingress" .Values.path.to.ingress "context" $) }}
*/}}
{{- define "common.ingress.class" -}}
{{- $className := .ingress.className | default (.context.Values.global).defaultIngressClassName | default "" -}}
{{- if $className -}}
  {{- if (eq "-" $className) -}}
      {{ printf "ingressClassName: \"\"" }}
  {{- else -}}
      {{ printf "ingressClassName: %s" $className }}
  {{- end -}}
{{- end -}}
{{- end -}}

{{/*
{{ include "common.ingress.annotations" ( dict "ingress" .Values.path.to.ingress "context" $) }}
*/}}
{{- define "common.ingress.annotations" -}}
{{- $annotations := .ingress.annotations | default (.context.Values.global).defaultIngressAnnotations | default "" -}}
{{- if $annotations -}}
  {{ printf "annotations:"}}
  {{- toYaml $annotations | nindent 2 }}
{{- end -}}
{{- end -}}

{{/*
{{ include "common.imagepullsecrets" $) }}
*/}}
{{- define "common.imagepullsecrets" -}}
{{- $imagePullSecrets := .Values.imagePullSecrets | default .Values.global.defaultImagePullSecrets | default "" -}}
{{- if $imagePullSecrets -}}
  {{ printf "imagePullSecrets:"}}
  {{- toYaml $imagePullSecrets | nindent 2 }}
{{- end -}}
{{- end -}}