import assert from "node:assert/strict";
import { test } from "node:test";
import { utf16Offsets } from "../src/lib/offsets.ts";
import { toPages } from "../src/modules/books/mapper.ts";
import type { BlockRow } from "../src/modules/books/repository.ts";
import { insideRoot } from "../src/modules/files/routes.ts";

test("offsets count code points on the way in and UTF-16 units on the way out", () => {
  const text = "😀 اللہ (1)";
  const at = utf16Offsets(text); // the marker is code points 7..10
  assert.equal(text.slice(at(7), at(10)), "(1)");
  assert.equal(at(10), text.length);
  assert.equal(utf16Offsets("اللہ")(3), 3);
});

test("source files outside the library folder are refused", () => {
  assert.equal(insideRoot("/data", "a/ب.pdf"), "a/ب.pdf");
  assert.equal(insideRoot("/data", "/data/x.pdf"), "x.pdf");
  for (const id of ["../etc/passwd", "/etc/passwd", "a/../../x.pdf", "", "/data"]) {
    assert.equal(insideRoot("/data", id), null, id);
  }
});

test("pages: blank and lost pages appear, footnotes are apart, spill-over is marked", () => {
  const block = (ordinal: number, page: number, over: Partial<BlockRow> = {}): BlockRow => ({
    ordinal, section_ordinal: 1, kind: "paragraph", level: null, label: null, lang: "ar", direction: "rtl",
    page_start: page, page_end: page, text: "نص", annotations: [], table_pos: null, ...over,
  });
  const pages = toPages(4, 6, [
    block(7, 4, { kind: "footnote", label: "1" }), block(8, 4, { page_end: 5 }), block(9, 6),
  ], [{ ordinal: 1, parent_ordinal: 0, level: 1, page: 4, title_ur: "عنوان", title_ar: null, title_roman: null }], [5]);
  assert.deepEqual(pages.map((p) => [p.page, p.section?.id ?? null, p.textLost, p.blocks.map((b) => b.id), p.footnotes.map((f) => f.id)]), [
    [4, 1, false, [8], [7]], [5, null, true, [], []], [6, 1, false, [9], []],
  ]);
  assert.equal(pages[0]!.blocks[0]!.pageEnd, 5);
});
