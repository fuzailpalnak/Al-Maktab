/**
 * Golden checks over the real library: needs the compose database (skipped without it), and the PDFs
 * for the file tests. The API connects as the read-only role, so nothing here can change data.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { get } from "node:http";
import { after, before, describe, test } from "node:test";
import { brotliDecompressSync } from "node:zlib";
import type { Book, BookDetail, BookList, Page, PageWindow, Topic } from "@almaktab/contracts";
import pg from "pg";
import { buildApp } from "../src/app.ts";
import { config } from "../src/config.ts";

const settings = { ...config, logLevel: "silent", corsOrigins: ["http://reader.test"] };
const db = new pg.Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 2000 });
const reachable = await db.query("SELECT 1").then(() => true, () => false);

describe("library", { skip: reachable ? false : "database not reachable" }, () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let books: Book[];
  before(async () => {
    app = await buildApp(settings);
    books = (await app.inject("/v1/books?limit=200")).json<BookList>().books;
  });
  after(async () => { await app.close(); await db.end(); });

  const pagesOf = async (book: Book): Promise<Page[]> => {
    const pages: Page[] = [];
    for (let from: number | null = 1; from !== null;) {
      const res: { statusCode: number; body: string } = await app.inject(`/v1/books/${book.id}/pages?from=${from}&limit=50`);
      assert.equal(res.statusCode, 200, `${book.name} from ${from}: ${res.body}`);
      const window: PageWindow = JSON.parse(res.body);
      pages.push(...window.pages);
      from = window.nextFrom;
    }
    return pages;
  };

  test("the list pages through every book once", async () => {
    const seen: number[] = [];
    for (let next: number | null = 0; next !== null;) {
      const list: BookList = (await app.inject(`/v1/books?limit=4&after=${next}`)).json();
      seen.push(...list.books.map((b) => b.id));
      next = list.nextAfter;
    }
    assert.ok(books.length > 0);
    assert.deepEqual(seen, books.map((b) => b.id));
  });

  test("the topics together carry every block of a book once, and every footnote", async () => {
    for (const book of books) {
      const { topics, toc } = (await app.inject(`/v1/books/${book.id}`)).json<BookDetail>();
      assert.deepEqual(topics, [...new Set(topics)].sort((a, b) => a - b));
      const ids: number[] = [], notes = new Set<number>(), lost: number[] = [];
      for (const id of topics) {
        const topic = (await app.inject(`/v1/books/${book.id}/topics/${id}`)).json<Topic>();
        assert.equal(topic.id, id);
        const shown = new Set(topic.footnotes.map((n) => n.id));
        for (const r of topic.blocks.flatMap((b) => b.footnoteRefs)) assert.ok(r.footnoteId === null || shown.has(r.footnoteId), `${book.name} ${id}`);
        ids.push(...topic.blocks.map((b) => b.id));
        for (const n of shown) notes.add(n); // two topics may refer to the same one
        lost.push(...topic.lostPages);
      }
      const pages = await pagesOf(book);
      assert.deepEqual([...ids, ...notes].sort((a, b) => a - b), pages.flatMap((p) => [...p.blocks, ...p.footnotes]).map((b) => b.id).sort((a, b) => a - b), book.name);
      assert.deepEqual(lost, pages.filter((p) => p.textLost).map((p) => p.page), book.name);

      const title = toc.find((s) => !topics.includes(s.id));
      if (title) assert.equal((await app.inject(`/v1/books/${book.id}/topics/${title.id}`)).json<Topic>().id, topics.find((t) => t > title.id));
      assert.equal((await app.inject(`/v1/books/${book.id}/topics/999999`)).statusCode, 404);
    }
  });

  test("windows and stream both carry the complete text of every book", async () => {
    for (const book of books) {
      const pages = await pagesOf(book);
      assert.deepEqual(pages.map((p) => p.page), Array.from({ length: book.pageCount }, (_, i) => i + 1));

      const texts = pages.flatMap((p) => [...p.blocks, ...p.footnotes]).sort((a, b) => a.id - b.id);
      const { rows } = await db.query("SELECT ordinal, text FROM blocks WHERE document_id = $1 ORDER BY ordinal", [book.edition]);
      assert.deepEqual(texts.map((b) => ({ ordinal: b.id, text: b.text })), rows, book.name);

      const stream = await app.inject(`/v1/books/${book.id}/stream`);
      assert.deepEqual(stream.body.trimEnd().split("\n").map((l) => JSON.parse(l)), pages, book.name);
    }
  });

  test("offsets land on the marker or reference they name; ids resolve", async () => {
    let notes = 0, ayat = 0;
    for (const book of books) {
      const pages = await pagesOf(book);
      const footnotes = new Set(pages.flatMap((p) => p.footnotes.map((f) => f.id)));
      const sections = new Set((await app.inject(`/v1/books/${book.id}`)).json<BookDetail>().toc.map((s) => s.id));
      for (const b of pages.flatMap((p) => p.blocks)) {
        assert.ok(b.sectionId === 0 || sections.has(b.sectionId));
        for (const r of b.footnoteRefs) {
          assert.ok(b.text.slice(r.start, r.end).includes(r.label), `${book.id}/${b.id}`);
          assert.ok(r.footnoteId === null || footnotes.has(r.footnoteId));
          notes++;
        }
        for (const r of b.quranRefs) { assert.match(b.text.slice(r.start, r.end), /^[[(].*[\])]$/s); ayat++; }
        for (const s of b.quranSpans) assert.match(b.text.slice(s.start, s.end), /^[﴾﴿].*[﴾﴿]$/s);
      }
    }
    assert.ok(notes > 0 && ayat > 0);
  });

  test("the table of contents nests and stays inside the book", async () => {
    for (const book of books) {
      const { toc } = (await app.inject(`/v1/books/${book.id}`)).json<BookDetail>();
      const ids = new Set(toc.map((s) => s.id));
      for (const s of toc) {
        assert.ok(s.parentId === null || (ids.has(s.parentId) && s.parentId < s.id));
        assert.ok(s.page >= 1 && s.page <= book.pageCount);
        assert.ok(s.title.ur || s.title.ar);
      }
    }
  });

  test("an unchanged edition is answered with 304", async () => {
    for (const path of ["pages?from=2&limit=3", "stream"]) {
      const url = `/v1/books/${books[0]!.id}/${path}`;
      const { etag } = (await app.inject(url)).headers;
      const again = await app.inject({ url, headers: { "if-none-match": etag as string } });
      assert.deepEqual([again.statusCode, again.body], [304, ""]);
      assert.equal((await app.inject({ url, headers: { "if-none-match": 'W/"0"' } })).statusCode, 200);
    }
  });

  test("mistakes get a clear answer", async () => {
    const id = books[0]!.id;
    for (const [url, status] of [
      ["/v1/books/999999", 404], ["/v1/books/999999/pages", 404], ["/v1/books/999999/stream", 404], ["/v1/books/999999/file", 404],
      [`/v1/books/${id}/pages?from=100000`, 404], [`/v1/books/${id}/pages?from=0`, 400], [`/v1/books/${id}/pages?limit=51`, 400],
      ["/v1/books/abc", 400], ["/v1/books/99999999999", 400], ["/v1/nothing", 404],
    ] as const) {
      const res = await app.inject(url);
      assert.equal(res.statusCode, status, url);
      assert.ok(res.json().message);
      assert.notEqual(res.headers["cache-control"], "public, max-age=60");
    }
  });

  test("only listed origins may call from a browser; text is compressed", async () => {
    const ask = (origin: string) => app.inject({ url: "/v1/books", headers: { origin, "accept-encoding": "br" } });
    const ok = await ask("http://reader.test");
    assert.equal(ok.headers["access-control-allow-origin"], "http://reader.test");
    assert.equal(ok.headers["content-encoding"], "br");
    assert.equal(JSON.parse(brotliDecompressSync(ok.rawPayload).toString()).books.length > 0, true);
    assert.equal((await ask("http://evil.test")).headers["access-control-allow-origin"], undefined);
  });

  test("every PDF is served byte for byte, whole and in ranges", async () => {
    const base = await app.listen({ host: "127.0.0.1", port: 0 });
    for (const book of books.filter((b) => b.hasPdf)) {
      const url = `${base}/v1/books/${book.id}/file`;
      const { rows: [file] } = await db.query(
        "SELECT f.external_id, f.sha256 FROM works w JOIN source_files f ON f.id = w.source_file_id WHERE w.id = $1", [book.id]);
      const res = await fetch(url);
      assert.equal(res.status, 200, book.name);
      const body = Buffer.from(await res.arrayBuffer());
      assert.equal(createHash("sha256").update(body).digest("hex"), file.sha256, book.name);
      assert.equal(res.headers.get("content-type"), "application/pdf");
      assert.equal(res.headers.get("accept-ranges"), "bytes");

      const part = await fetch(url, { headers: { range: "bytes=1000-1999", "accept-encoding": "br" } });
      assert.equal(part.status, 206);
      assert.equal(part.headers.get("content-range"), `bytes 1000-1999/${body.length}`);
      assert.deepEqual(Buffer.from(await part.arrayBuffer()), body.subarray(1000, 2000));
    }
    const url = `${base}/v1/books/${books[0]!.id}/file`;
    assert.equal((await fetch(url, { headers: { range: "bytes=999999999-" } })).status, 416);
    const head = await fetch(url, { method: "HEAD" });
    assert.ok(Number(head.headers.get("content-length")) > 0);
  });

  test("the stream is compressed and still arrives in pieces", async () => {
    const book = books.toSorted((a, b) => b.pageCount - a.pageCount)[0]!;
    const { port } = app.server.address() as { port: number };
    for (const encoding of ["gzip", "br"]) {
      const chunks = await new Promise<number>((done, fail) => {
        get({ port, path: `/v1/books/${book.id}/stream`, headers: { "accept-encoding": encoding } }, (res) => {
          assert.equal(res.headers["content-encoding"], encoding);
          let n = 0;
          res.on("data", () => n++).on("end", () => done(n)).on("error", fail);
        }).on("error", fail);
      });
      assert.ok(chunks > 3, `${encoding}: ${chunks} chunks`);
    }
  });

  test("a reader who leaves mid-stream frees everything", async () => {
    const book = books.toSorted((a, b) => b.pageCount - a.pageCount)[0]!;
    const { port } = app.server.address() as { port: number };
    for (let i = 0; i < 30; i++) {
      await new Promise<void>((done, fail) => {
        const req = get({ port, path: `/v1/books/${book.id}/stream` }, (res) => {
          res.once("data", () => { req.destroy(); done(); });
        });
        req.on("error", (e: NodeJS.ErrnoException) => { if (e.code !== "ECONNRESET") fail(e); });
      });
    }
    assert.equal((await app.inject("/v1/books")).statusCode, 200); // more leavers than pool connections
  });

  test("without the originals no book claims one, and its address is unknown", async () => {
    const app = await buildApp({ ...settings, filesRoot: null, docs: false });
    const { books } = (await app.inject("/v1/books?limit=200")).json<BookList>();
    assert.ok(books.length > 0 && books.every((b) => !b.hasPdf));
    assert.equal((await app.inject(`/v1/books/${books[0]!.id}`)).json<BookDetail>().hasPdf, false);
    assert.equal((await app.inject(`/v1/books/${books[0]!.id}/file`)).statusCode, 404);
    await app.close();
  });
});

test("without a database the API says so and leaks nothing", async () => {
  const app = await buildApp({ ...settings, databaseUrl: "postgresql://u:secret@127.0.0.1:1/x" });
  assert.equal((await app.inject("/health/live")).statusCode, 200);
  assert.equal((await app.inject("/health/ready")).statusCode, 503);
  const res = await app.inject("/v1/books");
  assert.deepEqual(res.json(), { statusCode: 500, error: "Internal Server Error", message: "Something went wrong" });
  await app.close();
});
