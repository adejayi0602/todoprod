terraform {
  required_version = ">= 1.6"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
}

provider "azurerm" {
  features {}
  subscription_id                 = var.subscription_id
  resource_provider_registrations = "none"
}

# A folder that holds everything for this app
resource "azurerm_resource_group" "rg" {
  name     = "rg-todoprod"
  location = var.location
}

# Where the app's logs go. The daily cap keeps costs predictable.
resource "azurerm_log_analytics_workspace" "logs" {
  name                = "log-todoprod"
  location            = azurerm_resource_group.rg.location
  resource_group_name = azurerm_resource_group.rg.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
  daily_quota_gb      = 0.5
}

# The shared space that container apps run in
resource "azurerm_container_app_environment" "env" {
  name                       = "cae-todoprod"
  location                   = azurerm_resource_group.rg.location
  resource_group_name        = azurerm_resource_group.rg.name
  log_analytics_workspace_id = azurerm_log_analytics_workspace.logs.id
  workload_profile {
    name                  = "Consumption"
    workload_profile_type = "Consumption"
  }
}

# The app itself
resource "azurerm_container_app" "app" {
  name                         = "todoprod"
  resource_group_name          = azurerm_resource_group.rg.name
  container_app_environment_id = azurerm_container_app_environment.env.id
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"

  template {
    min_replicas = 0 # scale to zero when idle, so it costs nothing then
    max_replicas = 1 # tasks are kept in memory, so only one copy

    container {
      name   = "todoprod"
      image  = var.image
      cpu    = 0.25
      memory = "0.5Gi"

      env {
        name  = "PORT"
        value = "3000"
      }

      liveness_probe {
        transport = "HTTP"
        port      = 3000
        path      = "/healthz"
      }
    }
  }

  # Releases choose the version (see release.yml), so Terraform leaves it alone.
  lifecycle {
    ignore_changes = [template[0].container[0].image]
  }

  # How the internet reaches the app
  ingress {
    external_enabled = true
    target_port      = 3000
    traffic_weight {
      percentage      = 100
      latest_revision = true
    }
  }
}
