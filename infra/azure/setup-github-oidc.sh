#!/usr/bin/env bash
# Lets GitHub Actions sign in to Azure without a password (OIDC).
#
# It creates an identity for GitHub in Microsoft Entra ID, trusts only one
# GitHub environment of one repo, and gives that identity access to only the
# app's resource group and the Terraform state storage.
#
# Usage:  ./infra/azure/setup-github-oidc.sh
# Needs:  az login, and bootstrap-state.sh already run
#
# Safe to run again: it reuses whatever already exists.
set -euo pipefail

# Override any of these for another project.
REPO="${REPO:-adejayi0602/todoprod}"      # must be a public repo
GH_ENV="${GH_ENV:-production}"            # the GitHub environment to trust
APP_RG="${APP_RG:-rg-todoprod}"
STATE_RG="${STATE_RG:-rg-tfstate}"
APP_NAME="${APP_NAME:-github-${REPO#*/}}"

# az may run in Docker, which would swallow the answer typed at the prompt below.
az() { command az "$@" </dev/null; }

cd "$(dirname "$0")"

# --- 1. Work out exactly who to trust ----------------------------------------
# GitHub repos created after 15 July 2026 identify themselves with permanent ID
# numbers, so nobody can take over a deleted name and be trusted by mistake.
REPO_JSON=$(curl -fsS "https://api.github.com/repos/$REPO")
REPO_ID=$(printf '%s' "$REPO_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
OWNER_ID=$(printf '%s' "$REPO_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin)["owner"]["id"])')
SUBJECT="repo:${REPO%/*}@${OWNER_ID}/${REPO#*/}@${REPO_ID}:environment:${GH_ENV}"

SUB_ID=$(az account show --query id -o tsv)
TENANT_ID=$(az account show --query tenantId -o tsv)
APP_RG_ID=$(az group show -n "$APP_RG" --query id -o tsv)
SA=$(grep storage_account_name backend.tf | cut -d'"' -f2)
SA_ID=$(az storage account show -n "$SA" -g "$STATE_RG" --query id -o tsv)

echo "Identity to create:  $APP_NAME"
echo "Trusts only:         $SUBJECT"
echo "Access:              Contributor on $APP_RG"
echo "                     Storage Blob Data Contributor on $SA"
read -r -p "Continue? [y/N] " answer
[[ "$answer" == "y" || "$answer" == "Y" ]] || { echo "Stopped. Nothing was created."; exit 0; }

# --- 2. The identity ---------------------------------------------------------
echo "Creating the identity..."
CLIENT_ID=$(az ad app list --filter "displayName eq '$APP_NAME'" --query "[0].appId" -o tsv)
if [[ -z "$CLIENT_ID" ]]; then
  CLIENT_ID=$(az ad app create --display-name "$APP_NAME" \
    --sign-in-audience AzureADMyOrg --query appId -o tsv)
fi

# The service principal is the part of the identity that can be given access.
SP_ID=$(az ad sp list --filter "appId eq '$CLIENT_ID'" --query "[0].id" -o tsv)
if [[ -z "$SP_ID" ]]; then
  SP_ID=$(az ad sp create --id "$CLIENT_ID" --query id -o tsv)
fi

# --- 3. The trust ------------------------------------------------------------
echo "Trusting GitHub..."
CRED_NAME="github-$GH_ENV"
CURRENT=$(az ad app federated-credential list --id "$CLIENT_ID" \
  --query "[?name=='$CRED_NAME'].subject" -o tsv)
if [[ -z "$CURRENT" ]]; then
  az ad app federated-credential create --id "$CLIENT_ID" -o none --parameters "{
    \"name\": \"$CRED_NAME\",
    \"issuer\": \"https://token.actions.githubusercontent.com\",
    \"subject\": \"$SUBJECT\",
    \"audiences\": [\"api://AzureADTokenExchange\"]
  }"
elif [[ "$CURRENT" != "$SUBJECT" ]]; then
  echo "$CRED_NAME already trusts something else: $CURRENT" >&2
  echo "Check it in the Azure portal before going on." >&2
  exit 1
fi

# --- 4. The access -----------------------------------------------------------
echo "Giving it access..."
az role assignment create \
  --assignee-object-id "$SP_ID" --assignee-principal-type ServicePrincipal \
  --role "Contributor" --scope "$APP_RG_ID" -o none
az role assignment create \
  --assignee-object-id "$SP_ID" --assignee-principal-type ServicePrincipal \
  --role "Storage Blob Data Contributor" --scope "$SA_ID" -o none

echo
echo "Done. Add these as secrets in the '$GH_ENV' environment on GitHub:"
echo "  AZURE_CLIENT_ID        $CLIENT_ID"
echo "  AZURE_TENANT_ID        $TENANT_ID"
echo "  AZURE_SUBSCRIPTION_ID  $SUB_ID"
