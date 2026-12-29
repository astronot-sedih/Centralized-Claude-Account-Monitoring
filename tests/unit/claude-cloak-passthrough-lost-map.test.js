// Regression for the "_ide" leak reported against decolua/9router#3828.
//
// On the Claude subscription path the router suffixes caller tools with
// CLAUDE_TOOL_SUFFIX ("_ide") so the request looks like Claude Code, and strips
// the suffix again on the way back. The strip is driven by a per-request
// toolNameMap. When a seat is Anthropic-typed and the answer streams, the
// response takes the SAME-FORMAT passthrough, and there the strip ran only
// `if (toolNameMap?.size)`. Once that map is lost — a retry, a reconnect, a
// later turn — nothing restored the name, so the caller received
// `write_artifact_ide`, did not recognise it, and refused. The agent then
// retried with the same name, and the leaked name was sent back as a tool
// declaration, which the router cloaked again: `write_artifact_ide_ide`.
//
// decloakStreamChunk() already carries the last-resort suffix strip. These
// tests pin that the passthrough path uses it even with no map, and that it
// does NOT fire for providers that do not cloak.
import { describe, it, expect } from "vitest";
import { createPassthroughStreamWithLogger } from "../../open-sse/utils/stream.js";

async function drain(stream) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += decoder.decode(value, { stream: true });
  }
  return out;
}

// A Claude streaming tool_use block, the shape the suffix leaks through.
async function run({ provider, toolName, toolNameMap = null }) {
  const chunk = {
    type: "content_block_start",
    index: 0,
    content_block: { type: "tool_use", id: "toolu_1", name: toolName, input: {} },
  };
  const sse = `event: content_block_start\ndata: ${JSON.stringify(chunk)}\n\n`;
  const stream = createPassthroughStreamWithLogger(provider, null, "claude-sonnet-5-6", "c1", null, null, null, toolNameMap);
  const writer = stream.writable.getWriter();
  const read = drain(stream.readable);
  await writer.write(new TextEncoder().encode(sse));
  await writer.close();
  return read;
}

describe("claude cloaking — passthrough strips _ide when the tool name map is gone", () => {
  it("restores the caller's name with no map at all", async () => {
    const out = await run({ provider: "claude", toolName: "write_artifact_ide" });
    expect(out).toContain('"name":"write_artifact"');
    expect(out).not.toContain("write_artifact_ide");
  });

  it("restores a doubly cloaked name, which is what a poisoned transcript carries", async () => {
    const out = await run({ provider: "claude", toolName: "write_artifact_ide_ide" });
    expect(out).not.toContain("_ide_ide");
  });

  it("still prefers the map when one is present", async () => {
    const map = new Map([["write_artifact_ide", "write_artifact"]]);
    const out = await run({ provider: "claude", toolName: "write_artifact_ide", toolNameMap: map });
    expect(out).toContain('"name":"write_artifact"');
  });

  it("leaves a Claude Code native name alone — decoys must reach the client unresolved", async () => {
    const out = await run({ provider: "claude", toolName: "Bash" });
    expect(out).toContain('"name":"Bash"');
  });

  it("does not touch a provider that never cloaks, even if a tool ends in _ide", async () => {
    const out = await run({ provider: "openrouter", toolName: "open_in_ide" });
    expect(out).toContain('"name":"open_in_ide"');
  });
});
