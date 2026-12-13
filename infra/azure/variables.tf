variable "subscription_id" {
  type = string
}

variable "location" {
  type    = string
  default = "eastus"
}

variable "image" {
  type    = string
  default = "ghcr.io/adejayi0602/todoprod:0.3.0"
}
