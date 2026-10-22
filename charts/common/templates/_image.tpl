{{- /* SPDX-License-Identifier: Apache-2.0 */ -}}

{{/*
common.image — render a fully qualified reference for a first-party image.

Takes a per-image dict {registry, repository, tag} plus the root context so the
global override can be read. `global.imageRegistry`, when set, overrides the
per-image `registry` (the registry base for every first-party image at once, e.g.
to mirror them into a private registry for an air-gapped install). The tag falls
back to the chart appVersion, matching the previous inline behaviour.

Usage:
  image: {{ include "common.image" (dict "image" .Values.image "context" $) | quote }}
  image: {{ include "common.image" (dict "image" .Values.identityHub.image "context" $) | quote }}
*/}}
{{- define "common.image" -}}
{{- $img := .image -}}
{{- $registry := (.context.Values.global).imageRegistry | default $img.registry -}}
{{- $tag := $img.tag | default .context.Chart.AppVersion -}}
{{- printf "%s/%s:%s" $registry $img.repository $tag -}}
{{- end -}}
