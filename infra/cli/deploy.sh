#!/usr/bin/env bash
# Stand up the Azure deployment described by `infra/bicep/` from the Azure CLI.
#
# The Bicep is the source of truth (003, FR-012). This script is the CLI equivalent for an
# operator who cannot run `az deployment group create`, or who wants to see each step. It is
# idempotent: every resource is created only when absent, the database is left alone once it has
# a connection string, and re-running it reconciles the settings.
#
# Required:
#   RG                          resource group (created if absent)
#   GITHUB_OWNER, GITHUB_REPO   repository coordinates for the OIDC federated credentials
#   DOCUMENTDB_ADMIN_LOGIN      DocumentDB administrator login
#   DOCUMENTDB_ADMIN_PASSWORD   DocumentDB administrator password (single-quote it in the shell)
#
# Optional (defaults in brackets):
#   LOCATION [polandcentral]  NAME_PREFIX [bookspace]  ENV_NAME [dev]  GITHUB_ENV [$ENV_NAME]
#   IMAGE_TAG [main]          CUSTOM_DOMAIN ['']       PLAN_SKU [P0v3]  DB_TIER [M10]
#   DB_HA [Disabled]          ACR_AUTH [admin]         SEED_REFERENCE_DATA [true]
#   JWT_SECRET [preserved or generated]                PROVISION_API_SLOT_ENDPOINT [false]
#
# ACR_AUTH=admin is the CLI default because `az webapp create --acr-identity` has been observed
# not to persist `acrUserManagedIdentityID` on an existing app. The Bicep sets it at create time
# and is the identity-only path; set ACR_AUTH=identity to try the same from the CLI.
#
# Usage:
#   RG=rg-bookspace-dev GITHUB_OWNER=MIBuczek GITHUB_REPO=book-space \
#   DOCUMENTDB_ADMIN_LOGIN=bookspaceadmin DOCUMENTDB_ADMIN_PASSWORD='...' \
#   bash infra/cli/deploy.sh

set -euo pipefail

RG="${RG:?set RG}"
GITHUB_OWNER="${GITHUB_OWNER:?set GITHUB_OWNER}"
GITHUB_REPO="${GITHUB_REPO:?set GITHUB_REPO}"
DOCUMENTDB_ADMIN_LOGIN="${DOCUMENTDB_ADMIN_LOGIN:?set DOCUMENTDB_ADMIN_LOGIN}"
DOCUMENTDB_ADMIN_PASSWORD="${DOCUMENTDB_ADMIN_PASSWORD:?set DOCUMENTDB_ADMIN_PASSWORD}"

LOCATION="${LOCATION:-polandcentral}"
NAME_PREFIX="${NAME_PREFIX:-bookspace}"
ENV_NAME="${ENV_NAME:-dev}"
GITHUB_ENV="${GITHUB_ENV:-$ENV_NAME}"
IMAGE_TAG="${IMAGE_TAG:-main}"
CUSTOM_DOMAIN="${CUSTOM_DOMAIN:-}"
PLAN_SKU="${PLAN_SKU:-P0v3}"
DB_TIER="${DB_TIER:-M10}"
DB_HA="${DB_HA:-Disabled}"
ACR_AUTH="${ACR_AUTH:-admin}"
SEED_REFERENCE_DATA="${SEED_REFERENCE_DATA:-true}"
PROVISION_API_SLOT_ENDPOINT="${PROVISION_API_SLOT_ENDPOINT:-false}"
JWT_SECRET="${JWT_SECRET:-}"

ARM="https://management.azure.com"
API_VER=2024-11-01
MONGO_API_VER=2026-06-01
VNET_PREFIX=10.20.0.0/16

SUFFIX="${NAME_PREFIX}-${ENV_NAME}"
VNET="vnet-${SUFFIX}"
PLAN="plan-${SUFFIX}"
API_APP="app-${SUFFIX}-api"
UI_APP="app-${SUFFIX}-ui"
CLUSTER="mongo-${SUFFIX}"
ACR_NAME="acr${NAME_PREFIX}${ENV_NAME}"
ACR_NAME="${ACR_NAME//-/}"
ACR_PULL_IDENTITY="id-${SUFFIX}-acr"
GITHUB_IDENTITY="id-${SUFFIX}-github"

SUB_ID=$(az account show --query id -o tsv)
TENANT_ID=$(az account show --query tenantId -o tsv)
RG_ID="/subscriptions/${SUB_ID}/resourceGroups/${RG}"
TAGS=(application=book-space environment="$ENV_NAME" managed-by=az-cli)

log() { printf '\n==> %s\n' "$*"; }
site_id() { printf '%s/providers/Microsoft.Web/sites/%s' "$RG_ID" "$1"; }
slot_id() { printf '%s/slots/%s' "$(site_id "$1")" "$2"; }

site_exists() {
  az rest --method get --url "${ARM}$(site_id "$1")?api-version=${API_VER}" -o none 2>/dev/null
}

slot_exists() {
  az rest --method get --url "${ARM}$(slot_id "$1" "$2")?api-version=${API_VER}" -o none 2>/dev/null
}

rest_patch() {
  az rest --method patch --url "${ARM}$1?api-version=${API_VER}" --body "$2" -o none
}

restart_site() {
  az rest --method post --url "${ARM}$1/restart?api-version=${API_VER}" -o none
}

get_settings() {
  az rest --method post --url "${ARM}$1/config/appsettings/list?api-version=${API_VER}" -o json
}

put_settings() {
  az rest --method put --url "${ARM}$1/config/appsettings?api-version=${API_VER}" --body @"$2" -o none
}

merge_settings() {
  local path="$1" extra="$2" base
  base=$(mktemp)
  get_settings "$path" >"$base"
  jq --argjson extra "$extra" '.properties += $extra' "$base" >"${base}.out"
  put_settings "$path" "${base}.out"
  rm -f "$base" "${base}.out"
}

ensure_subnet() {
  local name="$1" prefix="$2" delegate="$3"
  if az network vnet subnet show -g "$RG" --vnet-name "$VNET" -n "$name" -o none 2>/dev/null; then
    return
  fi
  if [ "$delegate" = "web" ]; then
    az network vnet subnet create -g "$RG" --vnet-name "$VNET" -n "$name" \
      --address-prefixes "$prefix" --delegations Microsoft.Web/serverFarms -o none
  else
    az network vnet subnet create -g "$RG" --vnet-name "$VNET" -n "$name" \
      --address-prefixes "$prefix" -o none
  fi
}

ensure_vnet() {
  az network vnet create -g "$RG" -n "$VNET" --address-prefixes "$VNET_PREFIX" \
    --tags "${TAGS[@]}" -o none 2>/dev/null || true
  # The two `*-staging-integration` subnets are reserved: App Service allows two regional VNet
  # integrations per plan, so the staging slots share their parent's subnet (see app-service.bicep).
  ensure_subnet snet-fe-integration 10.20.0.0/24 web
  ensure_subnet snet-fe-staging-integration 10.20.1.0/24 web
  ensure_subnet snet-be-integration 10.20.2.0/24 web
  ensure_subnet snet-be-staging-integration 10.20.3.0/24 web
  ensure_subnet snet-pe-backend 10.20.4.0/24 none
  ensure_subnet snet-pe-database 10.20.5.0/24 none
}

ensure_dns_zone() {
  local zone="$1"
  az network private-dns zone create -g "$RG" -n "$zone" --tags "${TAGS[@]}" -o none 2>/dev/null || true
  az network private-dns link vnet create -g "$RG" -z "$zone" -n "${VNET}-link" \
    -v "$VNET" -e false -o none 2>/dev/null || true
}

ensure_acr() {
  az acr create -g "$RG" -n "$ACR_NAME" --sku Basic --public-network-enabled true \
    --tags "${TAGS[@]}" -o none 2>/dev/null || true
  az acr update -n "$ACR_NAME" --public-network-enabled true -o none
  ACR_LOGIN_SERVER=$(az acr show -n "$ACR_NAME" --query loginServer -o tsv)
  ACR_ID=$(az acr show -n "$ACR_NAME" --query id -o tsv)
  if [ "$ACR_AUTH" = "admin" ]; then
    az acr update -n "$ACR_NAME" --admin-enabled true -o none
    ACR_USER=$(az acr credential show -n "$ACR_NAME" --query username -o tsv)
    ACR_PASS=$(az acr credential show -n "$ACR_NAME" --query 'passwords[0].value' -o tsv)
  else
    az acr update -n "$ACR_NAME" --admin-enabled false -o none
  fi
}

ensure_identity() {
  az identity create -g "$RG" -n "$ACR_PULL_IDENTITY" --tags "${TAGS[@]}" -o none 2>/dev/null || true
  ACR_PULL_ID=$(az identity show -g "$RG" -n "$ACR_PULL_IDENTITY" --query id -o tsv)
  ACR_PULL_PRINCIPAL=$(az identity show -g "$RG" -n "$ACR_PULL_IDENTITY" --query principalId -o tsv)
  az role assignment create --assignee-object-id "$ACR_PULL_PRINCIPAL" \
    --assignee-principal-type ServicePrincipal --role AcrPull --scope "$ACR_ID" \
    -o none 2>/dev/null || true

  az identity create -g "$RG" -n "$GITHUB_IDENTITY" --tags "${TAGS[@]}" -o none 2>/dev/null || true
  GITHUB_CLIENT_ID=$(az identity show -g "$RG" -n "$GITHUB_IDENTITY" --query clientId -o tsv)
  GITHUB_PRINCIPAL=$(az identity show -g "$RG" -n "$GITHUB_IDENTITY" --query principalId -o tsv)
  az role assignment create --assignee-object-id "$GITHUB_PRINCIPAL" \
    --assignee-principal-type ServicePrincipal --role Contributor --scope "$RG_ID" \
    -o none 2>/dev/null || true

  az identity federated-credential create --identity-name "$GITHUB_IDENTITY" -g "$RG" \
    -n "github-${GITHUB_ENV}" --issuer https://token.actions.githubusercontent.com \
    --subject "repo:${GITHUB_OWNER}/${GITHUB_REPO}:environment:${GITHUB_ENV}" \
    --audiences api://AzureADTokenExchange -o none 2>/dev/null || true

  # `build-and-push` has no `environment:`, so GitHub presents the branch subject, not the
  # environment subject. Both credentials are needed.
  az identity federated-credential create --identity-name "$GITHUB_IDENTITY" -g "$RG" \
    -n github-main --issuer https://token.actions.githubusercontent.com \
    --subject "repo:${GITHUB_OWNER}/${GITHUB_REPO}:ref:refs/heads/main" \
    --audiences api://AzureADTokenExchange -o none 2>/dev/null || true
}

ensure_cluster() {
  CLUSTER_URL="${ARM}${RG_ID}/providers/Microsoft.DocumentDB/mongoClusters/${CLUSTER}?api-version=${MONGO_API_VER}"
  local conn state raw
  conn=$(az rest --method get --url "$CLUSTER_URL" --query 'properties.connectionString' -o tsv 2>/dev/null || true)
  if [ -z "$conn" ] || [ "$conn" = "null" ]; then
    local body
    body=$(jq -n \
      --arg loc "$LOCATION" \
      --arg user "$DOCUMENTDB_ADMIN_LOGIN" \
      --arg pass "$DOCUMENTDB_ADMIN_PASSWORD" \
      --arg tier "$DB_TIER" \
      --arg ha "$DB_HA" \
      '{location:$loc, properties:{administrator:{userName:$user,password:$pass}, serverVersion:"8.0", sharding:{shardCount:1}, compute:{tier:$tier}, highAvailability:{targetMode:$ha}, storage:{sizeGb:32}, publicNetworkAccess:"Disabled"}}')
    az rest --method put --url "$CLUSTER_URL" --body "$body" -o none
  fi
  state=""
  for _ in $(seq 1 90); do
    state=$(az rest --method get --url "$CLUSTER_URL" --query 'properties.provisioningState' -o tsv 2>/dev/null || true)
    [ "$state" = "Succeeded" ] && break
    sleep 10
  done
  [ "$state" = "Succeeded" ] || { echo "cluster did not reach Succeeded (last: $state)" >&2; exit 1; }

  raw=$(az rest --method get --url "$CLUSTER_URL" --query 'properties.connectionString' -o tsv)
  if [ -z "$raw" ] || [ "$raw" = "null" ]; then
    echo "cluster connection string is not available" >&2
    exit 1
  fi
  ENC_USER=$(jq -rn --arg v "$DOCUMENTDB_ADMIN_LOGIN" '$v|@uri')
  ENC_PASS=$(jq -rn --arg v "$DOCUMENTDB_ADMIN_PASSWORD" '$v|@uri')
  DB_URI="${raw//<user>/$ENC_USER}"
  DB_URI="${DB_URI//<password>/$ENC_PASS}"
}

ensure_plan() {
  az appservice plan create -g "$RG" -n "$PLAN" --is-linux --sku "$PLAN_SKU" \
    --tags "${TAGS[@]}" -o none 2>/dev/null || true
}

ensure_vnet_integration() {
  local app="$1" slot="$2" subnet="$3" base
  if [ -n "$slot" ]; then base="$(slot_id "$app" "$slot")"; else base="$(site_id "$app")"; fi
  local subnet_id="${RG_ID}/providers/Microsoft.Network/virtualNetworks/${VNET}/subnets/${subnet}"
  az rest --method put --url "${ARM}${base}/networkConfig/virtualNetwork?api-version=${API_VER}" \
    --body "{\"properties\":{\"subnetResourceId\":\"${subnet_id}\"}}" -o none
}

ensure_webapp() {
  local app="$1" image="$2" public="$3" subnet="$4" acr_flag=false
  if [ "$ACR_AUTH" = "identity" ]; then acr_flag=true; fi
  if ! site_exists "$app"; then
    az webapp create -g "$RG" -n "$app" -p "$PLAN" \
      --container-image-name "${image}:${IMAGE_TAG}" \
      --container-registry-url "https://${ACR_LOGIN_SERVER}" \
      --acr-use-identity --acr-identity "$ACR_PULL_ID" \
      --assign-identity "$ACR_PULL_ID" \
      --public-network-access "$public" --https-only true --tags "${TAGS[@]}" -o none
  fi
  rest_patch "$(site_id "$app")" "{\"properties\":{\"siteConfig\":{\"linuxFxVersion\":\"DOCKER|${ACR_LOGIN_SERVER}/${image}:${IMAGE_TAG}\",\"alwaysOn\":true,\"ftpsState\":\"Disabled\",\"acrUseManagedIdentityCreds\":${acr_flag}}}}"
  ensure_vnet_integration "$app" "" "$subnet"
}

ensure_slot() {
  local app="$1" subnet="$2" image acr_flag=false
  if [ "$ACR_AUTH" = "identity" ]; then acr_flag=true; fi
  if ! slot_exists "$app" staging; then
    az webapp deployment slot create -g "$RG" -n "$app" --slot staging \
      --configuration-source "$app" -o none
  fi
  if [ "$ACR_AUTH" = "identity" ]; then
    az webapp identity assign -g "$RG" -n "$app" --slot staging \
      --identities "$ACR_PULL_ID" -o none 2>/dev/null || true
  fi
  image=$(az rest --method get --url "${ARM}$(site_id "$app")?api-version=${API_VER}" \
    --query 'properties.siteConfig.linuxFxVersion' -o tsv)
  rest_patch "$(slot_id "$app" staging)" "{\"properties\":{\"siteConfig\":{\"linuxFxVersion\":\"${image}\",\"alwaysOn\":true,\"ftpsState\":\"Disabled\",\"acrUseManagedIdentityCreds\":${acr_flag}}}}"
  ensure_vnet_integration "$app" staging "$subnet"
}

ensure_a_record() {
  local zone="$1" name="$2" ip="$3" current
  current=$(az network private-dns record-set a show -g "$RG" -z "$zone" -n "$name" \
    --query 'aRecords[0].ipv4Address' -o tsv 2>/dev/null || true)
  if [ "$current" != "$ip" ]; then
    az network private-dns record-set a add-record -g "$RG" -z "$zone" -n "$name" -a "$ip" -o none
  fi
}

ensure_private_endpoint() {
  local name="$1" target="$2" group="$3" subnet="$4" zone="$5" record="$6" ip
  if ! az network private-endpoint show -g "$RG" -n "$name" -o none 2>/dev/null; then
    az network private-endpoint create -g "$RG" -n "$name" --vnet-name "$VNET" --subnet "$subnet" \
      --private-connection-resource-id "$target" --group-id "$group" \
      --connection-name "${name}-connection" --tags "${TAGS[@]}" -o none
  fi
  az network private-endpoint dns-zone-group create -g "$RG" --endpoint-name "$name" -n default \
    --private-dns-zone "$zone" --zone-name "$group" -o none 2>/dev/null || true
  ip=$(az network private-endpoint show -g "$RG" -n "$name" \
    --query 'customDnsConfigs[0].ipAddresses[0]' -o tsv 2>/dev/null || true)
  if [ -n "$ip" ] && [ "$ip" != "None" ]; then
    ensure_a_record "$zone" "$record" "$ip"
  fi
}

ensure_srv_record() {
  local zone=privatelink.mongocluster.cosmos.azure.com
  local name="_mongodb._tcp.${CLUSTER}"
  local target="${CLUSTER}.${zone}"
  # `mongodb+srv://` resolves the cluster through the SRV record, not only the A record the zone
  # group creates. Without it the driver cannot resolve the cluster and the API hangs on boot.
  az rest --method put \
    --url "${ARM}/subscriptions/${SUB_ID}/resourceGroups/${RG}/providers/Microsoft.Network/privateDnsZones/${zone}/SRV/${name}?api-version=2018-09-01" \
    --body "{\"properties\":{\"ttl\":3600,\"srvRecords\":[{\"priority\":0,\"weight\":0,\"port\":10260,\"target\":\"${target}\"}]}}" \
    -o none
}

configure_apps() {
  local acr_json='{}' api_json ui_json
  if [ "$ACR_AUTH" = "admin" ]; then
    acr_json=$(jq -n --arg u "$ACR_USER" --arg p "$ACR_PASS" \
      '{DOCKER_REGISTRY_SERVER_USERNAME:$u, DOCKER_REGISTRY_SERVER_PASSWORD:$p}')
  fi
  api_json=$(jq -n \
    --arg url "https://${ACR_LOGIN_SERVER}" \
    --arg db "$DB_URI" \
    --arg jwt "$JWT_SECRET" \
    --arg seed "$SEED_REFERENCE_DATA" \
    --argjson acr "$acr_json" \
    '{WEBSITES_PORT:"3000", DOCKER_REGISTRY_SERVER_URL:$url, WEBSITE_DNS_SERVER:"168.63.129.16", WEBSITE_VNET_ROUTE_ALL:"1", DB_URI:$db, JWT_SECRET:$jwt, SEED_REFERENCE_DATA:$seed} + $acr')
  ui_json=$(jq -n \
    --arg url "https://${ACR_LOGIN_SERVER}" \
    --arg upstream "https://${API_APP}.azurewebsites.net" \
    --argjson acr "$acr_json" \
    '{WEBSITES_PORT:"80", DOCKER_REGISTRY_SERVER_URL:$url, API_UPSTREAM:$upstream, WEBSITE_DNS_SERVER:"168.63.129.16", WEBSITE_VNET_ROUTE_ALL:"1"} + $acr')

  merge_settings "$(site_id "$API_APP")" "$api_json"
  merge_settings "$(slot_id "$API_APP" staging)" "$api_json"
  merge_settings "$(site_id "$UI_APP")" "$ui_json"
  merge_settings "$(slot_id "$UI_APP" staging)" "$ui_json"

  restart_site "$(site_id "$API_APP")"
  restart_site "$(slot_id "$API_APP" staging)"
  restart_site "$(site_id "$UI_APP")"
  restart_site "$(slot_id "$UI_APP" staging)"
}

summary() {
  cat <<EOF

Deployment complete.

  Resource group : ${RG} (${LOCATION})
  UI             : https://${UI_APP}.azurewebsites.net
  API            : https://${API_APP}.azurewebsites.net (private; reachable only via the UI proxy)
  Registry       : ${ACR_LOGIN_SERVER}
  Database       : ${CLUSTER}.mongocluster.cosmos.azure.com (private)
  Images         : book-space-ui:${IMAGE_TAG}, book-space-server:${IMAGE_TAG}

GitHub repository variables for release.yml:
  AZURE_CLIENT_ID       = ${GITHUB_CLIENT_ID}
  AZURE_TENANT_ID       = ${TENANT_ID}
  AZURE_SUBSCRIPTION_ID = ${SUB_ID}

Next:
  1. Push a commit to main (or run release.yml) so the images are built and pushed.
  2. Open https://${UI_APP}.azurewebsites.net/ and https://${UI_APP}.azurewebsites.net/api/buildings.
  3. Set SEED_REFERENCE_DATA=false after the first successful boot.
  4. The Bicep (infra/bicep) is the source of truth and pulls with the managed identity. This
     script defaults to the ACR admin because \`az webapp create\` has been observed not to
     persist acrUserManagedIdentityID; set ACR_AUTH=identity to try the identity path.
EOF
}

log "resource group and providers"
az group create -n "$RG" -l "$LOCATION" -o none 2>/dev/null || true
for ns in Microsoft.Web Microsoft.DocumentDB Microsoft.ContainerRegistry Microsoft.Network Microsoft.ManagedIdentity; do
  az provider register --namespace "$ns" --wait -o none 2>/dev/null || true
done

log "network and private DNS zones"
ensure_vnet
ensure_dns_zone privatelink.azurewebsites.net
ensure_dns_zone privatelink.mongocluster.cosmos.azure.com

log "container registry"
ensure_acr

log "identities and role assignments"
ensure_identity

log "Azure DocumentDB"
ensure_cluster

log "App Service plan and web apps"
ensure_plan
ensure_webapp "$API_APP" book-space-server Disabled snet-be-integration
ensure_webapp "$UI_APP" book-space-ui Enabled snet-fe-integration

log "staging slots"
ensure_slot "$API_APP" snet-be-integration
ensure_slot "$UI_APP" snet-fe-integration

log "private endpoints and DNS records"
ensure_private_endpoint "pe-${SUFFIX}-api" "$(site_id "$API_APP")" sites \
  snet-pe-backend privatelink.azurewebsites.net "$API_APP"
if [ "$PROVISION_API_SLOT_ENDPOINT" = "true" ]; then
  ensure_private_endpoint "pe-${SUFFIX}-api-staging" "$(slot_id "$API_APP" staging)" sites \
    snet-pe-backend privatelink.azurewebsites.net "${API_APP}-staging"
fi
ensure_private_endpoint "pe-${SUFFIX}-mongo" "${RG_ID}/providers/Microsoft.DocumentDB/mongoClusters/${CLUSTER}" \
  MongoCluster snet-pe-database privatelink.mongocluster.cosmos.azure.com "$CLUSTER"
ensure_srv_record

log "application settings"
if [ -z "$JWT_SECRET" ]; then
  JWT_SECRET=$(az rest --method post \
    --url "${ARM}$(site_id "$API_APP")/config/appsettings/list?api-version=${API_VER}" \
    --query 'properties.JWT_SECRET' -o tsv 2>/dev/null || true)
  if [ -z "$JWT_SECRET" ] || [ "$JWT_SECRET" = "None" ]; then
    JWT_SECRET=$(openssl rand -base64 48)
  fi
fi
configure_apps

log "custom domain"
if [ -n "$CUSTOM_DOMAIN" ]; then
  az rest --method put \
    --url "${ARM}$(site_id "$UI_APP")/hostNameBindings/${CUSTOM_DOMAIN}?api-version=${API_VER}" \
    --body "{\"properties\":{\"siteName\":\"${UI_APP}\",\"customHostNameDnsRecordType\":\"CName\",\"hostNameType\":\"Verified\"}}" \
    -o none
fi

summary
