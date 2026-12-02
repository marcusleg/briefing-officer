{{/*
Expand the name of the chart.
*/}}
{{- define "briefing-officer.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this (by the DNS naming spec).
If release name contains chart name it will be used as a full name.
*/}}
{{- define "briefing-officer.fullname" -}}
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
{{- define "briefing-officer.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "briefing-officer.labels" -}}
helm.sh/chart: {{ include "briefing-officer.chart" . }}
{{ include "briefing-officer.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "briefing-officer.selectorLabels" -}}
app.kubernetes.io/name: {{ include "briefing-officer.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "briefing-officer.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "briefing-officer.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Public URL the application is reached at.
*/}}
{{- define "briefing-officer.baseUrl" -}}
{{- if .Values.baseUrl -}}
{{- .Values.baseUrl -}}
{{- else if .Values.httpRoute.hostnames -}}
{{- printf "https://%s/" (first .Values.httpRoute.hostnames) -}}
{{- else -}}
{{- "http://localhost:3000/" -}}
{{- end -}}
{{- end }}

{{/*
The networks the application refuses to fetch Reader-supplied URLs from, as a
JSON array: fetchDeniedNetworks when set, otherwise the application's built-in
default. Keep the default in step with DEFAULT_DENIED_NETWORKS in
src/lib/network/deniedNetworks.ts.
*/}}
{{- define "briefing-officer.deniedNetworks" -}}
{{- if kindIs "slice" .Values.fetchDeniedNetworks -}}
{{- toJson .Values.fetchDeniedNetworks -}}
{{- else if kindIs "invalid" .Values.fetchDeniedNetworks -}}
{{- toJson (list
  "0.0.0.0/8" "10.0.0.0/8" "100.64.0.0/10" "127.0.0.0/8" "169.254.0.0/16"
  "172.16.0.0/12" "192.0.0.0/24" "192.0.2.0/24" "192.88.99.0/24"
  "192.168.0.0/16" "198.18.0.0/15" "198.51.100.0/24" "203.0.113.0/24"
  "224.0.0.0/4" "240.0.0.0/4"
  "::/128" "::1/128" "64:ff9b:1::/48" "100::/64" "2001::/32" "2001:db8::/32"
  "2002::/16" "fc00::/7" "fe80::/10" "fec0::/10" "ff00::/8") -}}
{{- else -}}
{{- fail "fetchDeniedNetworks must be a list of networks, or null for the default" -}}
{{- end -}}
{{- end }}
