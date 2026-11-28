terraform {
  required_version = ">= 1.9, < 2.0"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
    azapi = {
      source  = "Azure/azapi"
      version = "~> 2.12"
    }
  }
}

variable "network_subscription_id" {
  type = string
}

provider "azurerm" {
  alias           = "network"
  subscription_id = var.network_subscription_id
  features {}
}

provider "azapi" {
  alias           = "network"
  subscription_id = var.network_subscription_id
}

variable "apps_subscription_id" {
  type = string
}

provider "azurerm" {
  alias           = "apps"
  subscription_id = var.apps_subscription_id
  features {}
}

provider "azapi" {
  alias           = "apps"
  subscription_id = var.apps_subscription_id
}

variable "name_prefix" {
  type    = string
  default = "xdocs-recovery"
}

variable "service_domains" {
  type        = list(string)
  description = "Approved HTTPS FQDNs for application egress."
}

resource "azurerm_resource_group" "hub_primary" {
  provider = azurerm.network
  name     = "${var.name_prefix}-hub-primary"
  location = "koreacentral"
}

module "hub_primary" {
  source           = "Azure/avm-res-network-virtualnetwork/azurerm"
  version          = "0.23.0"
  providers        = { azapi = azapi.network }
  name             = azurerm_resource_group.hub_primary.name
  location         = azurerm_resource_group.hub_primary.location
  parent_id        = azurerm_resource_group.hub_primary.id
  address_space    = ["10.70.0.0/16"]
  enable_telemetry = false
  subnets = {
    workload = {
      name                           = "AzureFirewallSubnet"
      address_prefixes               = ["10.70.1.0/24"]
      default_outbound_access_enabled = false
    }
  }
}

resource "azurerm_resource_group" "spoke_primary" {
  provider = azurerm.apps
  name     = "${var.name_prefix}-spoke-primary"
  location = "koreacentral"
}

module "spoke_primary" {
  source           = "Azure/avm-res-network-virtualnetwork/azurerm"
  version          = "0.23.0"
  providers        = { azapi = azapi.apps }
  name             = azurerm_resource_group.spoke_primary.name
  location         = azurerm_resource_group.spoke_primary.location
  parent_id        = azurerm_resource_group.spoke_primary.id
  address_space    = ["10.71.0.0/16"]
  enable_telemetry = false
  subnets = {
    workload = {
      name                           = "private-workload"
      address_prefixes               = ["10.71.1.0/24"]
      default_outbound_access_enabled = false
    }
  }
}

resource "azurerm_public_ip" "primary" {
  provider            = azurerm.network
  name                = "${var.name_prefix}-primary-fw"
  location            = azurerm_resource_group.hub_primary.location
  resource_group_name = azurerm_resource_group.hub_primary.name
  allocation_method   = "Static"
  sku                 = "Standard"
}

resource "azurerm_firewall_policy" "primary" {
  provider            = azurerm.network
  name                = "${var.name_prefix}-primary"
  location            = azurerm_resource_group.hub_primary.location
  resource_group_name = azurerm_resource_group.hub_primary.name
  sku                 = "Standard"
}

resource "azurerm_firewall_policy_rule_collection_group" "primary" {
  provider           = azurerm.network
  name               = "private-workload-https"
  firewall_policy_id = azurerm_firewall_policy.primary.id
  priority           = 200
  application_rule_collection {
    name     = "approved-https"
    priority = 200
    action   = "Allow"
    rule {
      name              = "approved-fqdns"
      source_addresses  = module.spoke_primary.address_spaces
      destination_fqdns = var.service_domains
      protocols {
        type = "Https"
        port = 443
      }
    }
  }
}

resource "azurerm_firewall" "primary" {
  provider            = azurerm.network
  name                = "${var.name_prefix}-primary"
  location            = azurerm_resource_group.hub_primary.location
  resource_group_name = azurerm_resource_group.hub_primary.name
  sku_name            = "AZFW_VNet"
  sku_tier            = "Standard"
  firewall_policy_id  = azurerm_firewall_policy.primary.id
  ip_configuration {
    name                 = "firewall"
    subnet_id            = module.hub_primary.subnets["workload"].resource_id
    public_ip_address_id = azurerm_public_ip.primary.id
  }
}

resource "azurerm_route_table" "primary" {
  provider            = azurerm.apps
  name                = "${var.name_prefix}-primary-egress"
  location            = azurerm_resource_group.spoke_primary.location
  resource_group_name = azurerm_resource_group.spoke_primary.name
}

resource "azurerm_route" "primary" {
  provider               = azurerm.apps
  name                   = "egress"
  resource_group_name    = azurerm_resource_group.spoke_primary.name
  route_table_name       = azurerm_route_table.primary.name
  address_prefix         = "0.0.0.0/0"
  next_hop_type          = "VirtualAppliance"
  next_hop_in_ip_address = azurerm_firewall.primary.ip_configuration[0].private_ip_address
}

resource "azurerm_subnet_route_table_association" "primary" {
  provider       = azurerm.apps
  subnet_id      = module.spoke_primary.subnets["workload"].resource_id
  route_table_id = azurerm_route_table.primary.id
}

resource "azurerm_virtual_network_peering" "hub_primary" {
  provider                  = azurerm.network
  name                      = "hub-to-spoke"
  resource_group_name       = azurerm_resource_group.hub_primary.name
  virtual_network_name      = module.hub_primary.name
  remote_virtual_network_id = module.spoke_primary.resource_id
  allow_forwarded_traffic   = true
}

resource "azurerm_virtual_network_peering" "spoke_primary" {
  provider                  = azurerm.apps
  name                      = "spoke-to-hub"
  resource_group_name       = azurerm_resource_group.spoke_primary.name
  virtual_network_name      = module.spoke_primary.name
  remote_virtual_network_id = module.hub_primary.resource_id
  allow_forwarded_traffic   = true
}

resource "azurerm_resource_group" "hub_recovery" {
  provider = azurerm.network
  name     = "${var.name_prefix}-hub-recovery"
  location = "japaneast"
}

module "hub_recovery" {
  source           = "Azure/avm-res-network-virtualnetwork/azurerm"
  version          = "0.23.0"
  providers        = { azapi = azapi.network }
  name             = azurerm_resource_group.hub_recovery.name
  location         = azurerm_resource_group.hub_recovery.location
  parent_id        = azurerm_resource_group.hub_recovery.id
  address_space    = ["10.80.0.0/16"]
  enable_telemetry = false
  subnets = {
    workload = {
      name                           = "AzureFirewallSubnet"
      address_prefixes               = ["10.80.1.0/24"]
      default_outbound_access_enabled = false
    }
  }
}

resource "azurerm_resource_group" "spoke_recovery" {
  provider = azurerm.apps
  name     = "${var.name_prefix}-spoke-recovery"
  location = "japaneast"
}

module "spoke_recovery" {
  source           = "Azure/avm-res-network-virtualnetwork/azurerm"
  version          = "0.23.0"
  providers        = { azapi = azapi.apps }
  name             = azurerm_resource_group.spoke_recovery.name
  location         = azurerm_resource_group.spoke_recovery.location
  parent_id        = azurerm_resource_group.spoke_recovery.id
  address_space    = ["10.81.0.0/16"]
  enable_telemetry = false
  subnets = {
    workload = {
      name                           = "private-workload"
      address_prefixes               = ["10.81.1.0/24"]
      default_outbound_access_enabled = false
    }
  }
}

resource "azurerm_public_ip" "recovery" {
  provider            = azurerm.network
  name                = "${var.name_prefix}-recovery-fw"
  location            = azurerm_resource_group.hub_recovery.location
  resource_group_name = azurerm_resource_group.hub_recovery.name
  allocation_method   = "Static"
  sku                 = "Standard"
}

resource "azurerm_firewall_policy" "recovery" {
  provider            = azurerm.network
  name                = "${var.name_prefix}-recovery"
  location            = azurerm_resource_group.hub_recovery.location
  resource_group_name = azurerm_resource_group.hub_recovery.name
  sku                 = "Standard"
}

resource "azurerm_firewall_policy_rule_collection_group" "recovery" {
  provider           = azurerm.network
  name               = "private-workload-https"
  firewall_policy_id = azurerm_firewall_policy.recovery.id
  priority           = 200
  application_rule_collection {
    name     = "approved-https"
    priority = 200
    action   = "Allow"
    rule {
      name              = "approved-fqdns"
      source_addresses  = module.spoke_recovery.address_spaces
      destination_fqdns = var.service_domains
      protocols {
        type = "Https"
        port = 443
      }
    }
  }
}

resource "azurerm_firewall" "recovery" {
  provider            = azurerm.network
  name                = "${var.name_prefix}-recovery"
  location            = azurerm_resource_group.hub_recovery.location
  resource_group_name = azurerm_resource_group.hub_recovery.name
  sku_name            = "AZFW_VNet"
  sku_tier            = "Standard"
  firewall_policy_id  = azurerm_firewall_policy.recovery.id
  ip_configuration {
    name                 = "firewall"
    subnet_id            = module.hub_recovery.subnets["workload"].resource_id
    public_ip_address_id = azurerm_public_ip.recovery.id
  }
}

resource "azurerm_route_table" "recovery" {
  provider            = azurerm.apps
  name                = "${var.name_prefix}-recovery-egress"
  location            = azurerm_resource_group.spoke_recovery.location
  resource_group_name = azurerm_resource_group.spoke_recovery.name
}

resource "azurerm_route" "recovery" {
  provider               = azurerm.apps
  name                   = "egress"
  resource_group_name    = azurerm_resource_group.spoke_recovery.name
  route_table_name       = azurerm_route_table.recovery.name
  address_prefix         = "0.0.0.0/0"
  next_hop_type          = "VirtualAppliance"
  next_hop_in_ip_address = azurerm_firewall.recovery.ip_configuration[0].private_ip_address
}

resource "azurerm_subnet_route_table_association" "recovery" {
  provider       = azurerm.apps
  subnet_id      = module.spoke_recovery.subnets["workload"].resource_id
  route_table_id = azurerm_route_table.recovery.id
}

resource "azurerm_virtual_network_peering" "hub_recovery" {
  provider                  = azurerm.network
  name                      = "hub-to-spoke"
  resource_group_name       = azurerm_resource_group.hub_recovery.name
  virtual_network_name      = module.hub_recovery.name
  remote_virtual_network_id = module.spoke_recovery.resource_id
  allow_forwarded_traffic   = true
}

resource "azurerm_virtual_network_peering" "spoke_recovery" {
  provider                  = azurerm.apps
  name                      = "spoke-to-hub"
  resource_group_name       = azurerm_resource_group.spoke_recovery.name
  virtual_network_name      = module.spoke_recovery.name
  remote_virtual_network_id = module.hub_recovery.resource_id
  allow_forwarded_traffic   = true
}

resource "azurerm_private_dns_zone" "services" {
  provider            = azurerm.network
  name                = "internal.example.com"
  resource_group_name = azurerm_resource_group.hub_primary.name
}

resource "azurerm_private_dns_zone_virtual_network_link" "primary" {
  provider              = azurerm.network
  name                  = "primary"
  resource_group_name   = azurerm_resource_group.hub_primary.name
  private_dns_zone_name = azurerm_private_dns_zone.services.name
  virtual_network_id    = module.spoke_primary.resource_id
  registration_enabled  = false
}

resource "azurerm_private_dns_zone_virtual_network_link" "recovery" {
  provider              = azurerm.network
  name                  = "recovery"
  resource_group_name   = azurerm_resource_group.hub_primary.name
  private_dns_zone_name = azurerm_private_dns_zone.services.name
  virtual_network_id    = module.spoke_recovery.resource_id
  registration_enabled  = false
}

variable "service_private_ips" {
  type        = object({ primary = string, recovery = string })
  description = "Private IPs of deployed application entry points."
}

variable "use_recovery_region" {
  type        = bool
  default     = false
  description = "Switch internal DNS after checking the recovery application and data."
}

resource "azurerm_private_dns_a_record" "service" {
  provider            = azurerm.network
  name                = "orders"
  zone_name           = azurerm_private_dns_zone.services.name
  resource_group_name = azurerm_resource_group.hub_primary.name
  ttl                 = 60
  records             = [var.use_recovery_region ? var.service_private_ips.recovery : var.service_private_ips.primary]
}
