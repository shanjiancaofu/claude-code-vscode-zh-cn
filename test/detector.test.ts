import assert from "node:assert/strict";
import test from "node:test";
import { createFakeExtension, cleanupFakeExtension } from "./helpers";
import { detectLatestExtension, detectStagedExtension, inspectExtension } from "../src/core/detector";
import { promises as fs } from "node:fs";
import path from "node:path";

test("staged update must be newer, registered, complete and match its manifest", async () => {
  const fixture = await createFakeExtension("2.1.99");
  const parent = path.dirname(fixture.root);
  const folder = "anthropic.claude-code-2.1.100-linux-x64";
  const next = path.join(parent, folder);
  const registry = path.join(parent, "extensions.json");
  const detect = () => detectStagedExtension(fixture.root, "2.1.99");
  try {
    await fs.writeFile(registry, JSON.stringify([{ identifier: { id: "anthropic.claude-code" },
      relativeLocation: folder, version: "2.1.100" }]));
    assert.equal(await detect(), undefined);
    await fs.cp(fixture.root, next, { recursive: true });
    assert.equal(await detect(), undefined);
    await fs.writeFile(path.join(next, "package.json"), JSON.stringify({
      publisher: "Anthropic", name: "claude-code", version: "2.1.100"
    }));
    assert.equal((await detect())?.path, await fs.realpath(next));
    assert.equal(await detectStagedExtension(next, "2.1.100"), undefined);
    await fs.writeFile(registry, "[]");
    assert.equal(await detect(), undefined);
  } finally {
    await cleanupFakeExtension(fixture.root);
  }
});

test("detector accepts only a valid Anthropic Claude Code directory", async () => {
  const fixture = await createFakeExtension();
  try {
    const inspected = await inspectExtension(fixture.root);
    assert.equal(inspected?.version, "2.1.183");
    assert.equal((await detectLatestExtension(fixture.root)).path, fixture.root);
  } finally {
    await cleanupFakeExtension(fixture.root);
  }
});
