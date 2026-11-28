import assert from "node:assert/strict";
import test from "node:test";
import { applyPatch } from "diff";
import { parseTerraformFiles } from "../desktop/architecture-reader.mjs";
import { refreshTerraform, terraformPatch } from "../shared/terraform-refresh.mjs";

const vpc = (name, cidr) => `resource "aws_vpc" "${name}" {\n  cidr_block = "${cidr}"\n}\n`;

test("reimport keeps matching positions and identifier while exposing conflicting scalar edits", async () => {
  const old = await parseTerraformFiles([{ name: "main.tf", content: vpc("main", "10.0.0.0/16") + vpc("removed", "10.1.0.0/16") }]);
  const node = old.nodes[0];
  node.x = 342;
  node.label = "Seoul VPC";
  node.props.cidr = "10.2.0.0/16";
  old.presentation = { annotations: { [node.id]: "Reviewed" }, locked: [node.id, old.nodes[1].id] };
  const next = await parseTerraformFiles([{ name: "main.tf", content: vpc("added", "10.4.0.0/16") + vpc("main", "10.3.0.0/16") }]);

  const refreshed = refreshTerraform(old, next);
  assert.deepEqual(refreshed.removed, ["aws_vpc.removed"]);
  assert.deepEqual(refreshed.added, ["aws_vpc.added"]);
  assert.deepEqual(refreshed.conflicts, [{ address: "aws_vpc.main", key: "cidr", available: true }]);
  const retained = refreshed.model.nodes.find(entry => entry.address === "aws_vpc.main");
  assert.equal(retained.id, node.id);
  assert.equal(retained.x, 342);
  assert.equal(retained.label, "Seoul VPC");
  assert.equal(retained.props.cidr, "10.3.0.0/16");
  assert.deepEqual(refreshed.model.presentation.locked, [node.id]);
  assert.equal(refreshed.model.presentation.annotations[node.id], "Reviewed");
  const keeping = refreshTerraform(old, next, true).model.nodes.find(entry => entry.id === node.id);
  assert.equal(keeping.props.cidr, "10.2.0.0/16");
  assert.equal(keeping.original.cidr, "10.3.0.0/16");
});

test("patch output changes only selected project-relative files", async () => {
  const code = vpc("main", "10.0.0.0/16");
  const baseline = await parseTerraformFiles([{ name: "main.tf", content: code }]);
  const update = structuredClone(baseline);
  update.sources[0].content = "# retained main\n" + code;
  update.nodes[0].props.cidr = "10.8.0.0/16";
  const patch = terraformPatch(update, baseline, ["main.tf"]);
  assert.match(patch, /^diff --git a\/main\.tf b\/main\.tf/);
  assert.equal(applyPatch(code, patch), update.sources[0].content);
  assert.doesNotMatch(patch, /zz_xdocs/);
  const override = terraformPatch(update, baseline, ["zz_xdocs_override.tf.json"]);
  assert.match(override, /^diff --git a\/zz_xdocs_override\.tf\.json b\/zz_xdocs_override\.tf\.json\nnew file mode 100644\n--- \/dev\/null/);
  assert.match(override, /10\.8\.0\.0\/16/);
});
