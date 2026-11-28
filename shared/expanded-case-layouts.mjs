const frame = (label,x,y,w,h) => ["frame",label,x,y,w,h];
const shape = (address,label,x,y,w=170,h=42) => [address,label,x,y,w,h];

function awsZone(zone, y) {
  const letter = zone.toUpperCase();
  return [
    frame("Availability Zone 2" + zone,574,y,560,215),
    shape("aws_subnet.transit_" + zone,"TGW attachment subnet",588,y+31,175,169),
    shape("aws_route.transit_" + zone,"NAT default route",600,y+106,150),
    shape("aws_subnet.public_" + zone,"Public NAT subnet",780,y+31,230,169),
    shape("aws_nat_gateway.zone_" + zone,"NAT " + letter,799,y+80,191),
    shape("aws_eip.nat_" + zone,"NAT " + letter + " Elastic IP",799,y+143,191),
  ];
}
function azureRegion(region,y) {
  const label = region === "primary" ? "Korea Central · primary" : "Japan East · recovery";
  return [
    frame(label,25,y,1102,206),
    shape("module.spoke_" + region,"AVM application spoke",40,y+34,430,158),
    shape("azurerm_subnet_route_table_association." + region,"Private subnet association",57,y+81,205),
    shape("azurerm_route." + region,"Spoke default route",276,y+81,175),
    shape("azurerm_virtual_network_peering.spoke_" + region,"Cross-subscription peering",146,y+138,258),
    shape("module.hub_" + region,"AVM connectivity hub",486,y+34,623,158),
    shape("azurerm_firewall." + region,"Azure Firewall",507,y+82,180),
    shape("azurerm_firewall_policy." + region,"Firewall policy",706,y+82,176),
    shape("azurerm_firewall_policy_rule_collection_group." + region,"Approved HTTPS FQDNs",899,y+82,191),
    shape("azurerm_private_dns_zone_virtual_network_link." + region,"Private DNS link",617,y+138,260),
  ];
}
export const expandedCases = {
  "seoul-transit-egress":{
    boxes:[
      frame("AWS · Asia Pacific (Seoul)",8,8,1150,559),
      shape("aws_vpc.workload","Private workload VPC",24,49,265,478),
      shape("aws_subnet.workload_a","Private workload · 2a",45,113,223),
      shape("aws_subnet.workload_c","Private workload · 2c",45,336,223),
      shape("aws_route.workload","Default route to TGW",45,213,223),
      frame("Transit routing",305,49,240,482),
      shape("aws_ec2_transit_gateway.seoul","Seoul Transit Gateway",323,88,204),
      shape("aws_ec2_transit_gateway_vpc_attachment.workload","Workload attachment · A/C",323,158,204),
      shape("aws_ec2_transit_gateway_route.outbound","Outbound table · default",323,232,204),
      shape("aws_ec2_transit_gateway_route.return","Return table · workload CIDR",323,308,204),
      shape("aws_ec2_transit_gateway_vpc_attachment.egress","Egress attachment · A/C",323,385,204),
      shape("aws_vpc.egress","Central egress VPC",559,49,585,493),
      ...awsZone("a",80), ...awsZone("c",301),
      shape("aws_internet_gateway.egress","Internet GW",1018,224,112),
      shape("aws_route.internet","IGW route",1018,137,112),
      shape("aws_route.return","Return to TGW",1018,392,112),
    ],
    links:[
      ["aws_route.workload","aws_ec2_transit_gateway.seoul","transit_gateway_id"],
      ["aws_ec2_transit_gateway_route.outbound","aws_ec2_transit_gateway_vpc_attachment.egress","default"],
      ["aws_ec2_transit_gateway_route.return","aws_ec2_transit_gateway_vpc_attachment.workload","return"],
      ["aws_ec2_transit_gateway_vpc_attachment.egress","aws_subnet.transit_a","subnet_ids"],
      ["aws_ec2_transit_gateway_vpc_attachment.egress","aws_subnet.transit_c","subnet_ids"],
      ["aws_route.transit_a","aws_nat_gateway.zone_a","normal"],
      ["aws_route.transit_a","aws_nat_gateway.zone_c","operator switch",true],
      ["aws_route.transit_c","aws_nat_gateway.zone_c","normal"],
      ["aws_nat_gateway.zone_a","aws_eip.nat_a","allocation_id"],
      ["aws_nat_gateway.zone_c","aws_eip.nat_c","allocation_id"],
      ["aws_route.internet","aws_internet_gateway.egress","gateway_id"],
    ],
  },
  "azure-avm-dns-recovery":{
    boxes:[
      frame("Azure · applications and connectivity subscriptions",8,8,1144,591),
      ...azureRegion("primary",49), ...azureRegion("recovery",270),
      shape("azurerm_private_dns_zone.services","Connectivity subscription · shared private DNS",43,494,610,91),
      shape("azurerm_private_dns_a_record.service","Orders · selectable regional IP",64,531,300),
      shape("op:verify","Verify healthy target, then switch DNS",719,527,385),
    ],
    links:[
      ...["primary","recovery"].flatMap(region=>[
        ["azurerm_route." + region,"azurerm_firewall." + region,"next hop"],
        ["azurerm_firewall." + region,"azurerm_firewall_policy." + region,"policy"],
        ["azurerm_firewall_policy_rule_collection_group." + region,"azurerm_firewall_policy." + region,"allow rules"],
        ["azurerm_private_dns_zone_virtual_network_link." + region,"module.spoke_" + region,"VNet link"],
        ["azurerm_private_dns_zone_virtual_network_link." + region,"azurerm_private_dns_zone.services","DNS zone"],
      ]),
      ["azurerm_private_dns_a_record.service","op:verify","manual cutover",true],
    ],
  },
  "gcp-private-platform":{
    boxes:[
      frame("Google Cloud · private platform / asia-northeast3",8,8,1144,546),
      shape("google_compute_shared_vpc_host_project.platform","Host project · platform networking",24,52,746,474),
      shape("google_compute_network.platform","Shared VPC",42,88,712,421),
      shape("google_compute_subnetwork.workload","GKE subnet · pod and service ranges",62,147,316,105),
      shape("google_compute_subnetwork.endpoint","PSC endpoint subnet",408,147,320,201),
      shape("google_compute_address.consumer","Internal endpoint address",425,192,282),
      shape("google_compute_forwarding_rule.consumer","PSC consumer forwarding rule",425,261,282),
      shape("google_project_iam_member.host_agent","Host Service Agent User",62,290,316),
      shape("google_compute_subnetwork_iam_member.workload_access","Subnet Network User",62,353,316),
      shape("google_dns_managed_zone.services","Private Cloud DNS",408,374,320,117),
      shape("google_dns_record_set.consumer","Orders · private A record",425,431,282),
      shape("google_compute_shared_vpc_service_project.platform","Service project · workloads",793,52,330,474),
      shape("google_container_cluster.platform","Regional private GKE cluster",812,126,289),
      shape("google_container_node_pool.platform","Workload nodes · dedicated identity",812,213,289),
      shape("google_service_account.nodes","GKE node service account",812,284,289),
      shape("op:producer","Publisher · approved service attachment",812,428,289),
    ],
    links:[
      ["google_container_cluster.platform","google_compute_subnetwork.workload","subnetwork"],
      ["google_container_cluster.platform","google_project_iam_member.host_agent","host agent"],
      ["google_container_node_pool.platform","google_service_account.nodes","node identity"],
      ["google_compute_forwarding_rule.consumer","google_compute_address.consumer","endpoint IP"],
      ["google_dns_record_set.consumer","google_compute_address.consumer","A record"],
      ["google_compute_forwarding_rule.consumer","op:producer","existing publisher",true],
    ],
  },
};
