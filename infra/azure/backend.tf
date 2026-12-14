# Written by bootstrap-state.sh. Nothing here is secret, so commit it.
terraform {
  backend "azurerm" {
    resource_group_name  = "rg-tfstate"
    storage_account_name = "sttodoprod41e93b07"
    container_name       = "tfstate"
    key                  = "todoprod.tfstate"
    use_azuread_auth     = true
  }
}
