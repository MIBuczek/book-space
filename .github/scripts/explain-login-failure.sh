#!/usr/bin/env bash
# Explain a failed `azure/login` step (#260).
#
# Both release jobs call this after a login that failed, so the operator sees the ids that were
# presented and the federated-credential subject the identity must carry, instead of a wall of
# AADSTS text with a masked identifier in it.
#
# The client id is printed in short form on purpose: `azure/login` registers it with
# `core.setSecret`, so echoing the full value is replaced by `***` in the log. Masking matches the
# whole string, so a prefix/suffix survives — and it is enough to compare against
# `az identity list --query "[].clientId"`.
#
# Usage: explain-login-failure.sh <job>    (build-and-push | deploy)

set -euo pipefail

job="${1:?usage: explain-login-failure.sh <job>}"

short() {
  local value="${1:-}"
  if [ -z "$value" ]; then
    printf '<unset>'
  elif [ "${#value}" -gt 12 ]; then
    printf '%s…%s' "${value:0:8}" "${value: -4}"
  else
    printf '%s' "$value"
  fi
}

repo="${GITHUB_REPOSITORY:-<owner>/<repo>}"

case "$job" in
  build-and-push) subject="repo:${repo}:ref:refs/heads/main" ;;
  deploy) subject="repo:${repo}:environment:production" ;;
  *) echo "unknown job '$job'" >&2; exit 2 ;;
esac

cat <<TEXT
The workflow presented:
  client id      : $(short "${AZURE_CLIENT_ID:-}")
  tenant id      : ${AZURE_TENANT_ID:-<unset>}
  subscription id: ${AZURE_SUBSCRIPTION_ID:-<unset>}

AADSTS700016 means that client id is not an identity in that tenant: the deployment has been torn
down, the identity was deleted, or the id belongs to another tenant.

AADSTS70021 means the identity exists but carries no federated credential for the subject this job
presents, ${subject}. A deployment from infra/bicep/params/dev.bicepparam creates
environment:dev instead, which this workflow cannot use.

Provision the deployment and set the eight variables: docs/operations.md,
"Provision, park and tear down".
TEXT
