import { test } from "node:test";
import assert from "node:assert/strict";
import { convert } from "./engine.mjs";
test("flowcharts produce editable labels and arrow bindings", async () => {
  const d = await convert("flowchart LR\n A[Start] --> B[Save]");
  assert(
    d.elements.some(
      (e) => e.type === "text" && e.text === "Start" && e.containerId === "A",
    ),
  );
  assert(
    d.elements.find((e) => e.type === "arrow").endBinding.elementId === "B",
  );
  assert.equal(d.mindspace.mermaid, "flowchart LR\n A[Start] --> B[Save]");
});
test("invalid and excessive source fails safely", async () => {
  await assert.rejects(convert("x".repeat(32769)));
  await assert.rejects(convert("flowchart LR\nclick A javascript:alert(1)"));
  await assert.rejects(convert("this is not Mermaid"));
});

test("ER diagrams retain finite text geometry for complete labels", async () => {
  const d = await convert(
    "erDiagram\n Vaults { uuid Id PK\n string OwnerSubject }",
  );
  const texts = d.elements.filter((e) => e.type === "text");
  assert(texts.some((e) => e.text === "OwnerSubject"));
  for (const e of texts) {
    assert(Number.isFinite(e.width) && e.width > 0);
    assert(Number.isFinite(e.height) && e.height > 0);
  }
});
