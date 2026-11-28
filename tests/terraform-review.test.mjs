import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { parse } from "@cdktn/hcl2json";
import { newArchitecture, newComponent, generateArchitecture, componentTransforms, architectureExample } from "../shared/architecture.mjs";
import { nativeTerraform } from "../shared/terraform-hcl.mjs";
import { loadSchemaPack, packedResource } from "../shared/schema-pack.mjs";
import { projectSources } from "../desktop/local-modules.mjs";
import { parseTerraformFiles } from "../desktop/architecture-reader.mjs";
import { comparePlanReviews, planModuleTarget, reviewPlan } from "../shared/plan-review.mjs";
import { dependentPaths } from "../shared/dependency-impact.mjs";

test("new Terraform HCL preserves declared values and required provider, module, and resource block types", async () => {
  const m=newArchitecture();
  const vpc=newComponent("aws_vpc");
  const subnet=newComponent("aws_subnet");
  const storage=newComponent("azurerm_storage_account");
  const group=newComponent("azurerm_resource_group");
  const avmGroup=newComponent("avm_resource_group");
  const avmVnet=newComponent("avm_virtual_network");
  vpc.props.name="Literal ${var.should_not_evaluate} and %{ if true }";
  subnet.props.vpc=vpc.id;
  storage.props.group=group.id;
  storage.props.name="xdcsstorage42";
  avmVnet.props.group=avmGroup.id;
  m.nodes=[vpc,subnet,storage,group,avmGroup,avmVnet];
  const native=generateArchitecture(m,"terraform-hcl");
  const legacy=generateArchitecture(m,"terraform");
  assert.deepEqual(native.errors,[]);
  assert.deepEqual(legacy.errors,[]);
  const hcl=native.files["terraform/main.tf"];
  const json=JSON.parse(legacy.files["terraform/main.tf.json"]);
  const decoded=await parse("main.tf",hcl);
  const one = value => Array.isArray(value) ? value[0] : value;
  for (const [name,modules] of Object.entries(json.module)) assert.deepEqual(one(decoded.module[name]),modules);
  for(const [kind,instances] of Object.entries(json.resource)) {
    for(const [name,props] of Object.entries(instances)) {
      const found=one(decoded.resource[kind][name]);
      assert.deepEqual(found,props,kind+"."+name);
    }
  }
  assert.match(hcl,/features \{\}/);
  assert.match(hcl,/vpc_id = aws_vpc\.[\w]+\.id/);
  assert.match(hcl,/required_providers \{/);
  const example=generateArchitecture(architectureExample(),"terraform-hcl");
  assert.equal(example.files["terraform/xdocs-preserved.tf.json"],undefined);
  assert.match(example.files["terraform/main.tf"],/metadata_options \{/);
  assert.match(example.files["terraform/main.tf"],/root_block_device \{/);
  assert.ok(await parse("example.tf",example.files["terraform/main.tf"]));
  const mixed = nativeTerraform({resource:{aws_s3_bucket:{one:{bucket:'prefix-${var.attrs["one"]}'}}}});
  assert.match(mixed.hcl,/bucket = "prefix-\$\{var\.attrs\["one"\]\}"/);
  assert.ok(await parse("mixed.tf",mixed.hcl));
});

test("local Terraform sources recurse into shared folders and link deeply nested plan addresses", async t => {
  const root=await mkdtemp(path.join(os.tmpdir(),"xdocs-tf-local-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await Promise.all(["modules/wrapper","modules/network"].map(dir=>mkdir(path.join(root,dir),{recursive:true})));
  await writeFile(path.join(root,"main.tf"),[
    'module "wrapper" { source = "./modules/wrapper" }',
    'resource "aws_subnet" "app" { vpc_id = module.wrapper.network }',
  ].join("\n"));
  await writeFile(path.join(root,"modules/wrapper","main.tf"),[
    'module "vpc" { source = "../network" }',
    'output "network" { value = module.vpc.network }',
  ].join("\n"));
  await writeFile(path.join(root,"modules/network","main.tf"),[
    'resource "aws_vpc" "main" { cidr_block = "10.0.0.0/16" }',
    'output "network" { value = aws_vpc.main.id }',
  ].join("\n"));
  const get = (full,name)=>readFile(full,"utf8").then(content=>({name,content}));
  const files=await projectSources(root,get);
  assert.deepEqual(files.map(file=>file.name),["main.tf","modules/wrapper/main.tf","modules/network/main.tf"]);
  const model=await parseTerraformFiles(files);
  const app=model.nodes.find(node=>node.address==="aws_subnet.app");
  assert.equal(app.moduleTrace.steps[0].address,"module.wrapper.module.vpc.network");
  assert.equal(app.moduleTrace.target,"module.wrapper.module.vpc.aws_vpc.main");
  assert.equal(app.moduleTrace.targetFile,"modules/network/main.tf");
  const nested=planModuleTarget({module:'module.wrapper["a.b"].module.vpc[0]',declaration:"aws_vpc.main"},model);
  assert.equal(nested.address,"module.wrapper.module.vpc");
  assert.equal(nested.file,app.moduleTrace.targetFile);
  assert.equal(generateArchitecture(model,"terraform-hcl").files["terraform/modules/network/main.tf"],files[2].content);
  await writeFile(path.join(root,"modules/network","cyclic.tf"),'module "wrapper" { source = "../wrapper" }');
  await assert.rejects(projectSources(root,get),/순환/);
  await rm(path.join(root,"modules/network","cyclic.tf"));
  await writeFile(path.join(root,"escape.tf"),'module "outside" { source = "../outside" }');
  await assert.rejects(projectSources(root,get),/선택한 프로젝트/);
  await rm(path.join(root,"escape.tf"));
  if (process.platform !== "win32") {
    await symlink(path.join(root,"modules/network"),path.join(root,"linked"),"dir");
    await writeFile(path.join(root,"linked.tf"),'module "linked" { source = "./linked" }');
    await assert.rejects(projectSources(root,get),/심볼릭/);
  }
});

test("plan comparison masks both sides even if a sensitive field did not change in one plan", () => {
  const plan = (before,after,sensitive) => reviewPlan({format_version:"1.2",resource_changes:[{
    address:'aws_instance.app["blue"]',change:{actions:["update"],before,after,after_sensitive:sensitive},
  }]});
  const a=plan({token:"old-secret",size:1},{token:"new-secret",size:2},{});
  const b=plan({token:"unchanged",size:2},{token:"unchanged",size:3},{token:true});
  const [change]=comparePlanReviews(a,b);
  assert.equal(change.fields.find(field=>field.key==="token").from.before,"민감 값");
  assert.equal(change.fields.find(field=>field.key==="size").to.after,"3");
  assert.doesNotMatch(JSON.stringify(change),/old-secret|new-secret|unchanged/);
});

test("transitive impact handles a cycle and chooses a short dependency path", () => {
  const edges=[{source:"vm",target:"subnet"},{source:"subnet",target:"vpc"},{source:"vpc",target:"vm"},
    {source:"lb",target:"vm"},{source:"lb",target:"subnet"},{source:"other",target:"unrelated"}];
  assert.deepEqual([...dependentPaths(edges,new Set(["vpc"]))],[
    ["subnet",["subnet","vpc"]],["vm",["vm","subnet","vpc"]],["lb",["lb","subnet","vpc"]],
  ]);
});

test("offline provider and module packs select exact versions and retain nested block kinds", () => {
  const pack=loadSchemaPack({format:"xdocs.schema/v1",name:"AWS workspace",providers:[{
    source:"registry.terraform.io/hashicorp/aws",version:"6.1.0",resource_schemas:{aws_example:{block:{
      attributes:{spec:{optional:true,nested_type:{nesting_mode:"single",attributes:{enabled:{optional:true,type:"bool"}}}}},
      block_types:{rule:{nesting_mode:"list",min_items:1,block:{attributes:{name:{required:true,type:"string"}}}}},
    }}},
  }],modules:[{source:"Azure/avm-res-network-virtualnetwork/azurerm",version:"0.23.0",
    inputs:[{name:"parent_id",type:"string",required:true,default:"omitted"}],outputs:[{name:"resource_id"}]}]});
  const node=packedResource(pack,"aws_example","aws","6.1.0");
  assert.equal(node.fields.spec[3],"attribute");
  assert.equal(node.fields.rule[3],"block");
  assert.equal(node.shapes[node.fields.rule[0][1]].name[1],true);
  assert.equal(packedResource(pack,"aws_example","aws","5.1.0"),undefined);
  assert.equal(pack.modules.get("azure/avm-res-network-virtualnetwork/azurerm@0.23.0").inputs[0].default,undefined);
  assert.equal(componentTransforms(newComponent("aws_vpc")).cloudformation,true);
  assert.equal(componentTransforms(newComponent("k8s_deployment")).helm,true);
  assert.equal(componentTransforms({kind:"aws_vpc",imported:true}).terraform,"original");
});
