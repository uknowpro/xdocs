import test from "node:test";
import assert from "node:assert/strict";
import { generateArchitecture, newArchitecture, newComponent, validateArchitecture } from "../shared/architecture.mjs";
import { boundaryLayout } from "../shared/network-boundaries.mjs";
import { copyFragment } from "../shared/architecture-fragment.mjs";
import { orthogonalRoute } from "../shared/orthogonal-route.mjs";

test("automatic arrangement packs subnet peers inside the original VPC", () => {
  const vpc = newComponent("aws_vpc");
  const subnets = ["10.20.1.0/24","10.20.2.0/24"].map((cidr,index) => {
    const node = newComponent("aws_subnet");
    return { ...node, label:"Subnet " + index, props:{...node.props,cidr,vpc:vpc.id,availability_zone:"ap-northeast-2a"} };
  });
  vpc.props.cidr="10.20.0.0/16";
  const original = { ...newArchitecture(), nodes:[vpc,...subnets] };
  const before = boundaryLayout(original);
  const shown = { arrangements:{[vpc.id]:"columns"} };
  const arranged = validateArchitecture({ ...original, presentation:shown, diagramViews:[{
    id:"550e8400-e29b-41d4-a716-446655440000",name:"Review",mode:"boundary",scale:"fit",zoom:0.7,presentation:shown,
  }] });
  const layout = boundaryLayout(arranged);
  const [owner,left,right] = layout.boxes;
  assert.deepEqual([...layout.parents],[...before.parents]);
  assert.ok(left.x+left.w < right.x && left.y === right.y);
  assert.ok(left.x > owner.x && right.x+right.w < owner.x+owner.w);
  assert.ok(layout.height < before.height);
  assert.deepEqual(generateArchitecture(arranged,"terraform"),generateArchitecture(original,"terraform"));
  assert.throws(() => validateArchitecture({ ...arranged, diagramViews:[{...arranged.diagramViews[0],zoom:Infinity}] }),/저장된 도면/);
});

test("reference lines use an outside orthogonal corridor when a resource blocks the direct line", () => {
  const blocks = [{x:42,y:20,w:30,h:30}];
  const path = orthogonalRoute([10,35],[100,35],blocks,{width:128,height:120});
  assert.deepEqual(path[0],[10,35]);
  assert.deepEqual(path.at(-1),[100,35]);
  assert.ok(path.length >= 4);
  for(let i=1; i<path.length; i++) {
    const [x,y]=path[i-1], [otherX,otherY]=path[i];
    assert.ok(x===otherX || y===otherY);
    assert.ok(!blocks.some(({x:left,y:top,w,h}) =>
      Math.max(x,otherX)>=left && Math.min(x,otherX)<=left+w &&
      Math.max(y,otherY)>=top && Math.min(y,otherY)<=top+h));
  }
});

test("boundary duplication remaps internal links while retaining an external address", () => {
  const parent = newComponent("aws_vpc");
  const child = newComponent("aws_subnet");
  child.props.vpc = parent.id;
  const generic = newComponent("aws_internet_gateway");
  generic.props.arguments = JSON.stringify({vpc_id:"${aws_vpc."+parent.id+".id}",tags:{reference:"${aws_vpc.n_other.id}"}});
  const fragment = copyFragment([parent,child,generic],[parent,child,generic],true);
  const [copy,copiedChild,copiedGeneric] = fragment;
  assert.notEqual(parent.id,copy.id);
  assert.notEqual(parent.label,copy.label);
  assert.notEqual(parent.props.name,copy.props.name);
  assert.equal(copiedChild.props.vpc,copy.id);
  assert.equal(JSON.parse(copiedGeneric.props.arguments).vpc_id,"${aws_vpc."+copy.id+".id}");
  assert.equal(JSON.parse(copiedGeneric.props.arguments).tags.reference,"${aws_vpc.n_other.id}");
});
