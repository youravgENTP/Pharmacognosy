import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { compareMnemonicContent, MnemonicSaveError, persistMnemonicContent, type MnemonicContent } from "@/lib/mnemonic-save";

const imageId = "00000000-0000-4000-8000-000000000001";
const content = (): MnemonicContent => ({
  items: [{ id: "parent", text: "기억", html: "<strong>기억</strong>", bold: true, children: [{ id: "child", text: "하위", italic: true }] }],
  blocks: [
    { id: "text", type: "text", content: { text: "설명", html: "<u>설명</u>" } },
    { id: "image", type: "image", mediaAssetId: imageId, size: "medium", widthPercent: 45, xPercent: 12, yPx: 8, anchorItemId: "child", anchorSide: "after", align: "right" },
  ],
});

test("mnemonic comparison ignores object key order recursively", () => {
  const expected = content();
  const reordered = {
    blocks: [
      { content: { html: "<u>설명</u>", text: "설명" }, type: "text", id: "text" },
      { align: "right", anchorSide: "after", anchorItemId: "child", yPx: 8, xPercent: 12, widthPercent: 45, size: "medium", mediaAssetId: imageId, type: "image", id: "image" },
    ],
    items: [{ children: [{ italic: true, text: "하위", id: "child" }], bold: true, html: "<strong>기억</strong>", text: "기억", id: "parent" }],
  };
  assert.equal(compareMnemonicContent(expected, reordered).equal, true);
});

test("mnemonic comparison detects array order and nested child changes", () => {
  const expected = content();
  const reordered = structuredClone(expected);
  reordered.blocks.reverse();
  assert.equal(compareMnemonicContent(expected, reordered).equal, false);

  const changed = structuredClone(expected);
  changed.items[0]!.children![0]!.text = "변경";
  assert.ok(compareMnemonicContent(expected, changed).differences.includes("items[0].children[0].text"));
});

test("mnemonic comparison detects rich text and image placement changes", () => {
  const expected = content();
  const richText = structuredClone(expected);
  richText.items[0]!.html = "<em>기억</em>";
  assert.ok(compareMnemonicContent(expected, richText).differences.includes("items[0].html"));

  const image = structuredClone(expected);
  const block = image.blocks[1];
  if (block?.type === "image") block.xPercent = 30;
  assert.ok(compareMnemonicContent(expected, image).differences.includes("blocks[1].xPercent"));
});

test("validation responses expose field paths without including mnemonic content", async () => {
  await assert.rejects(
    persistMnemonicContent(async () => new Response(JSON.stringify({
      error: "Invalid mnemonic payload",
      code: "VALIDATION_ERROR",
      issues: [{ path: ["blocks", 1, "mediaAssetId"], message: "Invalid UUID" }],
    }), { status: 400 }), "/mnemonic", content()),
    (error: unknown) => error instanceof MnemonicSaveError
      && error.kind === "validation"
      && error.paths.includes("blocks.1.mediaAssetId")
      && error.message.includes("Invalid UUID"),
  );
});

test("network failure preserves the draft and a retry can verify the same content", async () => {
  const draft = content();
  const original = structuredClone(draft);
  let attempts = 0;
  const request = async () => {
    attempts += 1;
    if (attempts === 1) throw new TypeError("offline");
    return new Response(JSON.stringify({ id: "saved", userId: "me", userName: "Me", isMine: true, updatedAt: new Date(0).toISOString(), blocks: draft.blocks, items: draft.items }), { status: 200 });
  };
  await assert.rejects(persistMnemonicContent(request, "/mnemonic", draft), (error: unknown) => error instanceof MnemonicSaveError && error.kind === "network");
  assert.deepEqual(draft, original);
  assert.equal((await persistMnemonicContent(request, "/mnemonic", draft) as { id?: string }).id, "saved");
});

test("autosave queues revisions, blocks author switching on failure, and keeps close verification", async () => {
  const [versions, editor] = await Promise.all([
    readFile(new URL("../components/drug-mnemonic-versions.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/drug-editor.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(versions, /window\.setTimeout\(\(\) => void save\(next, expectedRevision\), 700\)/);
  assert.match(versions, /saveQueue\.current\.then\(run, run\)/);
  assert.match(versions, /revision\.current === expectedRevision/);
  assert.match(versions, /status !== "saved"[\s\S]*!await save\(contentRef\.current, revision\.current\)\) return/);
  assert.match(versions, /저장 실패 · 재시도/);
  assert.match(versions, /await preferenceQueue\.current;[\s\S]*return contentSaved/);
  assert.match(editor, /const mnemonicSaved = await \(mnemonicManualSave\.current\?\.\(\)/);
  assert.match(editor, /if \(!mnemonicSaved\) return \{ ok: false/);
});
