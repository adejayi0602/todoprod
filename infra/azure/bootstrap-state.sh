#!/usr/bin/env bash
# Creates the Azure Storage account that holds Terraform's state, then writes
# backend.tf so Terraform knows where it is. It does not move any state.
#
# Usage:  ./infra/azure/bootstrap-state.sh
# Needs:  az login
#
# Safe to run again: the storage account name is worked out from your
# subscription ID, so it is the same every time.
set -euo pipefail

# Override any of these for another project, for example:
#   PROJECT=myapp LOC=northeurope ./bootstrap-state.sh
PROJECT="${PROJECT:-todoprod}"        # lowercase letters and digits, 14 at most
LOC="${LOC:-eastus}"
STATE_RG="${STATE_RG:-rg-tfstate}"    # separate from the app, so it survives terraform destroy
CONTAINER="${CONTAINER:-tfstate}"

# az may run in Docker, which would swallow the answer typed at the prompt below.
az() { command az "$@" </dev/null; }

# Work from this script's folder, wherever it was started from.
cd "$(dirname "$0")"

if [[ ! "$PROJECT" =~ ^[a-z0-9]{1,14}$ ]]; then
  echo "PROJECT must be 1-14 lowercase letters or digits, got: $PROJECT" >&2
  exit 1
fi

# --- 1. Which subscription, and what name ------------------------------------
SUB_ID=$(az account show --query id -o tsv)
SUB_NAME=$(az account show --query name -o tsv)

# Storage account names must be unique across all of Azure, 3-24 characters.
SUFFIX=$(printf '%s' "$SUB_ID" | shasum -a 256 | cut -c1-8)
SA="st${PROJECT}${SUFFIX}"

# Never silently point Terraform at a different state file.
if [[ -f backend.tf ]] && ! grep -q "\"$SA\"" backend.tf; then
  echo "backend.tf already exists and uses a different storage account. Nothing was changed." >&2
  exit 1
fi

echo "Subscription:     $SUB_NAME"
echo "Resource group:   $STATE_RG ($LOC)"
echo "Storage account:  $SA"
read -r -p "Create these? [y/N] " answer
[[ "$answer" == "y" || "$answer" == "Y" ]] || { echo "Stopped. Nothing was created."; exit 0; }

# --- 2. Resource group and storage account -----------------------------------
echo "Creating the resource group..."
az group create -n "$STATE_RG" -l "$LOC" -o none

echo "Creating the storage account..."
az storage account create -n "$SA" -g "$STATE_RG" -l "$LOC" \
  --sku Standard_LRS --kind StorageV2 \
  --min-tls-version TLS1_2 \
  --allow-blob-public-access false \
  --allow-shared-key-access false \
  -o none

# Keeps earlier versions of the state, in case it is ever damaged.
az storage account blob-service-properties update \
  --account-name "$SA" -g "$STATE_RG" --enable-versioning true -o none

# --- 3. Let the signed-in user read and write the state ----------------------
echo "Giving you access to the state..."
ME=$(az ad signed-in-user show --query id -o tsv)
SA_ID=$(az storage account show -n "$SA" -g "$STATE_RG" --query id -o tsv)
az role assignment create \
  --assignee-object-id "$ME" --assignee-principal-type User \
  --role "Storage Blob Data Contributor" --scope "$SA_ID" -o none

# New access takes a few minutes to reach all of Azure, so keep trying.
echo "Creating the container (can take a few minutes while access is applied)..."
for attempt in {1..20}; do
  if error=$(az storage container create -n "$CONTAINER" \
      --account-name "$SA" --auth-mode login -o none 2>&1); then
    break
  fi
  if [[ "$attempt" == 20 ]]; then
    echo "Could not create the container. Last error:" >&2
    echo "$error" >&2
    exit 1
  fi
  sleep 15
done

# --- 4. Tell Terraform where the state lives ---------------------------------
cat > backend.tf <<EOF
# Written by bootstrap-state.sh. Nothing here is secret, so commit it.
terraform {
  backend "azurerm" {
    resource_group_name  = "$STATE_RG"
    storage_account_name = "$SA"
    container_name       = "$CONTAINER"
    key                  = "$PROJECT.tfstate"
    use_azuread_auth     = true
  }
}
EOF

echo
echo "Done. backend.tf now points at $SA."
echo "Next, in infra/azure:  terraform init -migrate-state"
