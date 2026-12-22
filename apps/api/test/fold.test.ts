import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import pg from "pg";
import { config } from "../src/config.ts";
import { fold, foldedWords } from "../src/lib/fold.ts";

const db = new pg.Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 2000 });
const reachable = await db.query("SELECT 1").then(() => true, () => false);
after(() => db.end());

test("folding cases shared with the extractor", () => {
  const path = new URL("../../../packages/contracts/fixtures/search-folding.json", import.meta.url);
  for (const [text, folded] of JSON.parse(readFileSync(path, "utf8")).cases) {
    assert.equal(fold(text), folded, text);
    assert.equal(foldedWords(text).map((w) => w.text).join(" "), folded, text);
  }
});

test("a word's place covers its marks", () => {
  const text = "قَالَ ﷺ: «الْعِلْمُ»";
  assert.deepEqual(foldedWords(text).map((w) => text.slice(w.start, w.end)), ["قَالَ", "ﷺ", "ﷺ", "ﷺ", "ﷺ", "الْعِلْمُ"]);
});

test("every stored block folds as the extractor folded it", { skip: !reachable }, async () => {
  const { rows } = await db.query(
    "SELECT text, text_search FROM blocks WHERE document_id IN (SELECT current_document_id FROM works)");
  assert.ok(rows.length > 0);
  for (const r of rows) {
    assert.equal(fold(r.text), r.text_search);
    assert.equal(foldedWords(r.text).map((w) => w.text).join(" "), r.text_search);
  }
});
