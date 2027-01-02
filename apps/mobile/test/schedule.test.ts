/** When texts come back: the numbers of FSRS, a day's plan, and how the phone keeps both. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { migrate } from "../src/data/sql.ts";
import { Store } from "../src/data/store.ts";
import { inDays, onDay } from "../src/study/names.ts";
import { after, ANSWERS, dayOf, isPractice, planOf, roundOf, type Answer, type Memory, type Standing } from "../src/study/schedule.ts";
import { book, freshStore, unit, UNSAID } from "./helpers.ts";

const start = new Date(2027, 0, 1, 9).getTime(), today = dayOf(start), on = (days: number, hour = 9) => new Date(2027, 0, 1 + days, hour).getTime();
const waits = (m: Memory | null, now: number) => ANSWERS.map((a) => after(m, a, now).dueDay - dayOf(now));

test("the days between two revisions are those of FSRS-6, at nine out of ten", () => {
  assert.deepEqual(waits(null, start), [1, 2, 3]);
  let m = after(null, "knew", start);
  assert.deepEqual(waits(m, on(3)), [1, 9, 14]);
  m = after(m, "knew", on(3));
  assert.deepEqual(waits(m, on(17)), [2, 40, 57]);
  assert.deepEqual(waits(after(null, "knew", start), on(1)), [1, 5, 7], "ahead of time counts for less");
  for (let i = 0, at = 17; i < 4; i++) { m = after(m, "knew", on(at)); at = m.dueDay - today; }
  assert.equal(m.dueDay - dayOf(m.lastAt), 365, "never longer than a year");
});

test("a day ends at midnight, whatever the hour, and a clock set back does no harm", () => {
  const late = after(null, "forgot", on(0, 23));
  assert.equal(late.dueDay, dayOf(on(1, 1)), "two hours later it is the next day");
  assert.deepEqual(after(after(null, "knew", start), "knew", on(3, 1)).stability, after(after(null, "knew", start), "knew", on(3, 23)).stability);
  assert.ok(after(after(null, "knew", on(5)), "knew", start).stability > 0);
});

const text = (target: string, memory: Memory | null = null, newest = 1): Standing => ({ target, oldest: Number(target), newest, memory });
const known = (lastDay: number, dueDay: number): Memory => ({ stability: 5, difficulty: 5, lastAt: on(lastDay), dueDay: today + dueDay, reps: 1 });

test("a day is all that is due, and new texts only as long as there is room for one round", () => {
  const fresh = Array.from({ length: 20 }, (_, i) => text(String(i + 1))), due = [text("50", known(-3, 0)), text("51", known(-9, -2))];
  const plan = planOf([...fresh, ...due, text("60", known(-1, 4))], start);
  assert.deepEqual(plan.texts.map((t) => t.target), ["51", "50", "1", "2", "3", "4", "5", "6"]);
  assert.deepEqual([plan.fresh.length, plan.later.map((t) => t.target)], [14, ["60"]]);
  const many = Array.from({ length: 11 }, (_, i) => text(String(i + 70), known(-3, 0)));
  assert.equal(planOf([...fresh, ...many], start).texts.length, 11, "what is due is never held back, and nothing new is added");
  assert.equal(roundOf(planOf([...fresh, ...many], start)).length, 8);
  const half = [...fresh.slice(0, 5).map((t) => ({ ...t, memory: known(0, 3) })), ...fresh.slice(5)], left = planOf(half, start);
  assert.deepEqual([left.done, left.texts.length], [5, 3], "stopped halfway");
});

test("with today done it says when the next come, and a further round goes on ahead of time", () => {
  const done = [text("1", known(0, 1)), text("2", known(0, 3)), text("3", known(-2, 3))], plan = planOf(done, start);
  assert.deepEqual([plan.texts, plan.next], [[], { day: today + 1, texts: 1 }]);
  assert.deepEqual(roundOf(plan).map((t) => [t.target, isPractice(t, start)]), [["3", false], ["1", true], ["2", true]], "those of today last, and only to practise");
  assert.deepEqual(planOf([text("2", known(0, 3)), text("3", known(0, 3))], start).next, { day: today + 3, texts: 2 });
  const waiting = [...Array.from({ length: 8 }, (_, i) => text(String(i), known(0, i < 2 ? 1 : 3))), ...Array.from({ length: 9 }, (_, i) => text(String(i + 20)))];
  assert.deepEqual(planOf(waiting, start).next, { day: today + 1, texts: 8 }, "new ones fill up tomorrow too");
});

test("a note newer than the last answer brings its text back at once", () => {
  const t = text("1", known(0, 14), on(0, 10));
  assert.deepEqual([planOf([t], on(0, 11)).texts.length, isPractice(t, on(0, 11))], [1, false]);
});

test("a thousand noted texts stay near one round a day", () => {
  const all = Array.from({ length: 1000 }, (_, i) => text(String(i))), days: number[] = [];
  for (let d = 0, n = 0; d < 120; d++) {
    const { texts } = planOf(all, on(d));
    days.push(texts.length);
    for (const t of texts) t.memory = after(t.memory, (["knew", "knew", "effort", "knew", "knew", "forgot", "knew"] as Answer[])[n++ % 7]!, on(d, 10));
  }
  const mean = days.reduce((a, b) => a + b) / days.length;
  assert.ok(mean < 11 && Math.max(...days) < 30, `${mean.toFixed(1)} a day, at most ${Math.max(...days)}`);
});

test("when a text comes back, in words", () => {
  assert.deepEqual([1, 9, 14, 57, 90, 365].map(inDays), ["Tomorrow", "9 days", "2 weeks", "8 weeks", "3 months", "1 year"]);
  assert.deepEqual([1, 3, 9, 14].map((n) => onDay(today + n, today)), ["tomorrow", "on Monday", "in 9 days", "in 2 weeks"]);
});

async function shelf() {
  const { db } = await freshStore();
  let now = start, n = 0;
  const store = new Store(db, () => `n${++n}`, () => now);
  await store.saveBook(book(5, unit("t:1", "نص"), unit("p:5:a", "نص"), unit("p:5:b", "نص"))); await store.saveBook(book(11, unit("t:1", "نص"), unit("p:11:a", "نص")));
  const x = await store.start(5, "X"), y = await store.start(11, "Y");
  const note = (notebook: string, target: string) => { now++; return store.addNote({ notebooks: [notebook], target, from: null, to: null, quote: "", heading: "h", body: "b" }); };
  const say = async (target: string, said: Answer) => { const t = (await store.round(null)).find((r) => r.target === target)!; now++; await store.review(target, after(t.memory, said, now), said); return t.memory; };
  return { store, x, y, note, say, at: (t: number) => { now = t; } };
}
const targets = async (store: Store, id: number | null) => (await store.round(id)).map((r) => r.target);

test("one schedule for all notes and for each book: a text of two books is asked once", async () => {
  const { store, x, y, note, say, at } = await shelf();
  assert.equal(await store.toRevise(), null);
  await note(x, "t:1"); await note(y, "t:1"); await note(x, "p:5:a"); const gone = await note(x, "p:5:b"); await note(y, "p:11:a"); await note(x, "p:5:not-in-the-book");
  assert.deepEqual(await targets(store, null), ["t:1", "p:5:a", "p:5:b", "p:11:a"]);
  assert.deepEqual((await store.round(11)).map((r) => [r.target, r.bookId]), [["t:1", 11], ["p:11:a", 11]]);
  await say("t:1", "knew");
  const now = (await store.toRevise())!;
  assert.deepEqual([now.done, now.texts, now.books.get(5), now.books.get(11)], [1, 3, { texts: 2, fresh: 0, next: today + 3 }, { texts: 1, fresh: 0, next: today + 3 }]);
  assert.deepEqual(await targets(store, 11), ["p:11:a"], "done in one book is done in the other");
  await store.setDeleted(gone, true); await say("p:5:a", "forgot"); await say("p:11:a", "effort");
  assert.deepEqual([(await store.toRevise())!.texts, (await store.toRevise())!.next], [0, { day: today + 1, texts: 1 }]);
  assert.ok((await store.round(5)).every((r) => r.practice), "once more on the same day changes nothing");
  at(on(1)); assert.deepEqual(await targets(store, null), ["p:5:a"]);
  assert.deepEqual((await store.round(11)).map((r) => [r.target, r.practice]), [["p:11:a", false], ["t:1", false]], "a book with nothing due goes on ahead");
  at(on(3)); assert.deepEqual(await targets(store, null), ["p:5:a", "p:11:a", "t:1"]);
});

test("an answer can be taken back, the first one too, and every answer is written down", async () => {
  const { store, x, note, say, at } = await shelf(), grades = async () => (await store.db.all<{ grade: number }>("SELECT grade FROM review_log ORDER BY id")).map((r) => r.grade);
  await note(x, "t:1");
  const before = await say("t:1", "forgot");
  await store.review("t:1", before, null);
  assert.deepEqual([(await store.toRevise())!.texts, (await store.round(null))[0]!.memory, await grades()], [1, null, []]);
  await say("t:1", "knew"); at(on(3));
  const first = await say("t:1", "forgot");
  await store.review("t:1", first, null);
  assert.deepEqual([(await store.round(null))[0]!.memory, await grades()], [first, [3]]);
});

test("what was remembered before there was a schedule counts as known once", async () => {
  const { store, x, note } = await shelf();
  await note(x, "t:1"); await note(x, "p:5:a");
  const last = on(-2), { user_version: version } = (await store.db.get<{ user_version: number }>("PRAGMA user_version"))!;
  await store.db.exec(`${UNSAID}DROP TABLE reviews; DROP TABLE review_log; CREATE TABLE reviews (target TEXT PRIMARY KEY, known_at INTEGER NOT NULL) WITHOUT ROWID;
    INSERT INTO reviews VALUES ('p:5:a', ${last}); INSERT INTO meta (key, value) VALUES ('since', '7'); PRAGMA user_version = ${version - 3}`);
  await migrate(store.db);
  const memory = (await store.round(5)).find((r) => r.target === "p:5:a")!.memory ?? (await store.db.get<Memory>("SELECT stability, difficulty, last_at AS lastAt, due_day AS dueDay, reps FROM reviews"))!;
  assert.deepEqual({ ...memory }, after(null, "knew", last), "exactly what the scheduler says");
  assert.equal(await store.recall("since"), null);
});
