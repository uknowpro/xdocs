terraform {
  required_version = ">= 1.5, < 2.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = "ap-northeast-2"
}

variable "isolate_nat_a" {
  type        = bool
  description = "During an AZ-a NAT incident, send new AZ-a connections through the AZ-c NAT. Existing connections are re-established by clients."
  default     = false
}

resource "aws_vpc" "workload" {
  cidr_block         = "10.42.0.0/16"
  enable_dns_support = true
  tags               = { Name = "xdocs-workload" }
}

resource "aws_vpc" "egress" {
  cidr_block         = "10.43.0.0/16"
  enable_dns_support = true
  tags               = { Name = "xdocs-egress" }
}

resource "aws_subnet" "workload_a" {
  vpc_id            = aws_vpc.workload.id
  availability_zone = "ap-northeast-2a"
  cidr_block        = "10.42.1.0/24"
  tags              = { Name = "workload-a" }
}

resource "aws_subnet" "transit_a" {
  vpc_id            = aws_vpc.egress.id
  availability_zone = "ap-northeast-2a"
  cidr_block        = "10.43.1.0/24"
  tags              = { Name = "transit-a" }
}

resource "aws_subnet" "public_a" {
  vpc_id            = aws_vpc.egress.id
  availability_zone = "ap-northeast-2a"
  cidr_block        = "10.43.11.0/24"
  tags              = { Name = "public-a" }
}

resource "aws_subnet" "workload_c" {
  vpc_id            = aws_vpc.workload.id
  availability_zone = "ap-northeast-2c"
  cidr_block        = "10.42.2.0/24"
  tags              = { Name = "workload-c" }
}

resource "aws_subnet" "transit_c" {
  vpc_id            = aws_vpc.egress.id
  availability_zone = "ap-northeast-2c"
  cidr_block        = "10.43.2.0/24"
  tags              = { Name = "transit-c" }
}

resource "aws_subnet" "public_c" {
  vpc_id            = aws_vpc.egress.id
  availability_zone = "ap-northeast-2c"
  cidr_block        = "10.43.12.0/24"
  tags              = { Name = "public-c" }
}

resource "aws_ec2_transit_gateway" "seoul" {
  description                     = "Seoul isolated egress"
  default_route_table_association = "disable"
  default_route_table_propagation = "disable"
}

resource "aws_ec2_transit_gateway_vpc_attachment" "workload" {
  transit_gateway_id                              = aws_ec2_transit_gateway.seoul.id
  vpc_id                                          = aws_vpc.workload.id
  subnet_ids                                      = [aws_subnet.workload_a.id, aws_subnet.workload_c.id]
  transit_gateway_default_route_table_association = false
  transit_gateway_default_route_table_propagation = false
}

resource "aws_ec2_transit_gateway_vpc_attachment" "egress" {
  transit_gateway_id                              = aws_ec2_transit_gateway.seoul.id
  vpc_id                                          = aws_vpc.egress.id
  subnet_ids                                      = [aws_subnet.transit_a.id, aws_subnet.transit_c.id]
  transit_gateway_default_route_table_association = false
  transit_gateway_default_route_table_propagation = false
}

resource "aws_ec2_transit_gateway_route_table" "outbound" {
  transit_gateway_id = aws_ec2_transit_gateway.seoul.id
}

resource "aws_ec2_transit_gateway_route_table_association" "outbound" {
  transit_gateway_attachment_id  = aws_ec2_transit_gateway_vpc_attachment.workload.id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.outbound.id
}

resource "aws_ec2_transit_gateway_route" "outbound" {
  destination_cidr_block         = "0.0.0.0/0"
  transit_gateway_attachment_id  = aws_ec2_transit_gateway_vpc_attachment.egress.id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.outbound.id
}

resource "aws_ec2_transit_gateway_route_table" "return" {
  transit_gateway_id = aws_ec2_transit_gateway.seoul.id
}

resource "aws_ec2_transit_gateway_route_table_association" "return" {
  transit_gateway_attachment_id  = aws_ec2_transit_gateway_vpc_attachment.egress.id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.return.id
}

resource "aws_ec2_transit_gateway_route" "return" {
  destination_cidr_block         = aws_vpc.workload.cidr_block
  transit_gateway_attachment_id  = aws_ec2_transit_gateway_vpc_attachment.workload.id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.return.id
}

resource "aws_internet_gateway" "egress" {
  vpc_id = aws_vpc.egress.id
}

resource "aws_route_table" "workload" {
  vpc_id = aws_vpc.workload.id
}

resource "aws_route" "workload" {
  route_table_id         = aws_route_table.workload.id
  destination_cidr_block = "0.0.0.0/0"
  transit_gateway_id     = aws_ec2_transit_gateway.seoul.id
  depends_on             = [aws_ec2_transit_gateway_vpc_attachment.workload]
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.egress.id
}

resource "aws_route" "internet" {
  route_table_id         = aws_route_table.public.id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id             = aws_internet_gateway.egress.id
}

resource "aws_route" "return" {
  route_table_id         = aws_route_table.public.id
  destination_cidr_block = aws_vpc.workload.cidr_block
  transit_gateway_id     = aws_ec2_transit_gateway.seoul.id
  depends_on             = [aws_ec2_transit_gateway_vpc_attachment.egress]
}

resource "aws_eip" "nat_a" {
  domain = "vpc"
}

resource "aws_nat_gateway" "zone_a" {
  allocation_id = aws_eip.nat_a.id
  subnet_id     = aws_subnet.public_a.id
  depends_on    = [aws_internet_gateway.egress]
}

resource "aws_route_table" "transit_a" {
  vpc_id = aws_vpc.egress.id
}

resource "aws_route" "transit_a" {
  route_table_id         = aws_route_table.transit_a.id
  destination_cidr_block = "0.0.0.0/0"
  nat_gateway_id         = var.isolate_nat_a ? aws_nat_gateway.zone_c.id : aws_nat_gateway.zone_a.id
}

resource "aws_route_table_association" "workload_a" {
  subnet_id      = aws_subnet.workload_a.id
  route_table_id = aws_route_table.workload.id
}

resource "aws_route_table_association" "transit_a" {
  subnet_id      = aws_subnet.transit_a.id
  route_table_id = aws_route_table.transit_a.id
}

resource "aws_route_table_association" "public_a" {
  subnet_id      = aws_subnet.public_a.id
  route_table_id = aws_route_table.public.id
}

resource "aws_eip" "nat_c" {
  domain = "vpc"
}

resource "aws_nat_gateway" "zone_c" {
  allocation_id = aws_eip.nat_c.id
  subnet_id     = aws_subnet.public_c.id
  depends_on    = [aws_internet_gateway.egress]
}

resource "aws_route_table" "transit_c" {
  vpc_id = aws_vpc.egress.id
}

resource "aws_route" "transit_c" {
  route_table_id         = aws_route_table.transit_c.id
  destination_cidr_block = "0.0.0.0/0"
  nat_gateway_id         = aws_nat_gateway.zone_c.id
}

resource "aws_route_table_association" "workload_c" {
  subnet_id      = aws_subnet.workload_c.id
  route_table_id = aws_route_table.workload.id
}

resource "aws_route_table_association" "transit_c" {
  subnet_id      = aws_subnet.transit_c.id
  route_table_id = aws_route_table.transit_c.id
}

resource "aws_route_table_association" "public_c" {
  subnet_id      = aws_subnet.public_c.id
  route_table_id = aws_route_table.public.id
}
