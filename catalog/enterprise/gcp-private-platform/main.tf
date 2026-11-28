terraform {
  required_version = ">= 1.5, < 2.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 7.6"
    }
  }
}

variable "host_project" {
  type = string
}

variable "service_project" {
  type = string
}

variable "region" {
  type    = string
  default = "asia-northeast3"
}

variable "producer_attachment" {
  type        = string
  description = "Approved service attachment URI in the same region as the consumer endpoint."
}

variable "private_dns_domain" {
  type        = string
  description = "An organization-controlled DNS suffix with a trailing dot."
}

provider "google" {
  project = var.host_project
  region  = var.region
}

data "google_project" "service" {
  project_id = var.service_project
}

locals {
  gke_agent   = "serviceAccount:service-${data.google_project.service.number}@container-engine-robot.iam.gserviceaccount.com"
  cloud_agent = "serviceAccount:${data.google_project.service.number}@cloudservices.gserviceaccount.com"
}

# Existing projects need Compute, GKE and Cloud DNS APIs enabled and their service identities provisioned.
resource "google_compute_shared_vpc_host_project" "platform" {
  project = var.host_project
}

resource "google_compute_network" "platform" {
  project                 = google_compute_shared_vpc_host_project.platform.project
  name                    = "private-platform"
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "workload" {
  project                  = var.host_project
  name                     = "private-workload"
  region                   = var.region
  network                  = google_compute_network.platform.id
  ip_cidr_range            = "10.54.0.0/22"
  private_ip_google_access = true
  secondary_ip_range {
    range_name    = "pods"
    ip_cidr_range = "10.60.0.0/16"
  }
  secondary_ip_range {
    range_name    = "services"
    ip_cidr_range = "10.61.0.0/20"
  }
}

resource "google_compute_subnetwork" "endpoint" {
  project       = var.host_project
  name          = "private-endpoints"
  region        = var.region
  network       = google_compute_network.platform.id
  ip_cidr_range = "10.54.4.0/24"
}

resource "google_compute_shared_vpc_service_project" "platform" {
  host_project    = google_compute_shared_vpc_host_project.platform.project
  service_project = data.google_project.service.project_id
}

resource "google_project_iam_member" "host_agent" {
  project = google_compute_shared_vpc_host_project.platform.project
  role    = "roles/container.hostServiceAgentUser"
  member  = local.gke_agent
}

resource "google_compute_subnetwork_iam_member" "workload_access" {
  for_each   = toset([local.gke_agent, local.cloud_agent])
  project    = var.host_project
  region     = var.region
  subnetwork = google_compute_subnetwork.workload.name
  role       = "roles/compute.networkUser"
  member     = each.value
}

resource "google_service_account" "nodes" {
  project      = data.google_project.service.project_id
  account_id   = "private-platform-nodes"
  display_name = "Private platform nodes"
}

resource "google_project_iam_member" "nodes" {
  project = data.google_project.service.project_id
  role    = "roles/container.defaultNodeServiceAccount"
  member  = "serviceAccount:${google_service_account.nodes.email}"
}

resource "google_container_cluster" "platform" {
  project                  = google_compute_shared_vpc_service_project.platform.service_project
  name                     = "private-platform"
  location                 = var.region
  network                  = google_compute_network.platform.id
  subnetwork               = google_compute_subnetwork.workload.id
  networking_mode          = "VPC_NATIVE"
  remove_default_node_pool = true
  initial_node_count       = 1
  deletion_protection      = true
  ip_allocation_policy {
    cluster_secondary_range_name  = google_compute_subnetwork.workload.secondary_ip_range[0].range_name
    services_secondary_range_name = google_compute_subnetwork.workload.secondary_ip_range[1].range_name
  }
  private_cluster_config {
    enable_private_nodes    = true
    enable_private_endpoint = true
    master_ipv4_cidr_block  = "172.20.10.0/28"
  }
  release_channel {
    channel = "REGULAR"
  }
  workload_identity_config {
    workload_pool = "${data.google_project.service.project_id}.svc.id.goog"
  }
  depends_on = [google_project_iam_member.host_agent, google_compute_subnetwork_iam_member.workload_access]
}

resource "google_container_node_pool" "platform" {
  project    = data.google_project.service.project_id
  name       = "workload-nodes"
  location   = var.region
  cluster    = google_container_cluster.platform.name
  node_count = 1
  node_config {
    service_account = google_service_account.nodes.email
    oauth_scopes    = ["https://www.googleapis.com/auth/cloud-platform"]
    workload_metadata_config {
      mode = "GKE_METADATA"
    }
  }
  depends_on = [google_project_iam_member.nodes]
}

resource "google_compute_address" "consumer" {
  project      = var.host_project
  region       = var.region
  name         = "consumer-service"
  address_type = "INTERNAL"
  subnetwork   = google_compute_subnetwork.endpoint.id
}

resource "google_compute_forwarding_rule" "consumer" {
  project                 = var.host_project
  region                  = var.region
  name                    = "consumer-service"
  network                 = google_compute_network.platform.id
  ip_address              = google_compute_address.consumer.id
  load_balancing_scheme   = ""
  target                  = var.producer_attachment
  allow_psc_global_access = false
}

resource "google_dns_managed_zone" "services" {
  project     = var.host_project
  name        = "services-private"
  dns_name    = var.private_dns_domain
  visibility  = "private"
  private_visibility_config {
    networks {
      network_url = google_compute_network.platform.id
    }
  }
}

resource "google_dns_record_set" "consumer" {
  project      = var.host_project
  name         = "orders.${google_dns_managed_zone.services.dns_name}"
  managed_zone = google_dns_managed_zone.services.name
  type         = "A"
  ttl          = 60
  rrdatas      = [google_compute_address.consumer.address]
  depends_on   = [google_compute_forwarding_rule.consumer]
}
