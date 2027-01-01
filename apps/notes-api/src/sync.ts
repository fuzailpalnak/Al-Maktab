import { createHash } from "node:crypto";
import { SYNC_BATCH, SYNC_BYTES, type SyncAnswer, type SyncNote, type SyncNotebook, type SyncReply, type SyncRequest, type SyncReview } from "@almaktab/contracts";
import type pg from "pg";

const NOTEBOOK = `id, rev, deleted, updated_at AS "updatedAt", book_id AS "bookId", professor, started_at AS "startedAt"`;
const NOTE = `id, rev, deleted, updated_at AS "updatedAt", notebook_id AS "notebookId", book_id AS "bookId", target,
              word_from AS "from", word_to AS "to", quote, heading, body, created_at AS "createdAt", coalesce(also, '{}') AS also, said`;

const ANSWER = `a, b, rev, updated_at AS "updatedAt", coalesce(same, false) AS same, same IS NULL AS deleted`;
const REVIEW = `target, rev, updated_at AS "updatedAt", stability, difficulty, last_at AS "lastAt", due_day AS "dueDay", reps`;

/** Deleted notes keep their words this long, in case of a mistake; then only the mark stays, for phones that have not heard of it. */
const KEEP_DELETED = 30 * 86_400_000;
/** What the rows of someone's notes take, without their indexes. */
const SIZE = "SELECT coalesce(sum(pg_column_size(n.*)), 0)::bigint AS size FROM notes n WHERE user_id = $1 AND NOT deleted";

/** The second version of a note gets an id made from what it says: sending it twice makes one copy, not two. */
function copyId(note: SyncNote): string {
  const h = createHash("sha256").update(`${note.id}\n${note.body}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** At most, an Arabic letter being two bytes and a few signs three. */
const bytes = (r: SyncNotebook | SyncNote | SyncAnswer | SyncReview) => 600 + ("body" in r ? 3 * (r.quote.length + r.heading.length + r.body.length) + 40 * (r.also?.length ?? 0) + 3 * (r.said?.words.length ?? 0) : 0);

/** Under whom both versions of a note were learned: whom two phones added are all kept. */
const together = (old: SyncNote, n: SyncNote) => [...new Set([...(old.also ?? []), n.notebookId, ...(n.also ?? [])])].filter((id) => id !== old.notebookId);

/**
 * Takes in what changed on a phone and answers with what it has not seen. A note changed on two phones
 * is never overwritten: the first version stays and the second is kept beside it as a note of its own.
 * An edit is worth more than a deletion made without knowing of it.
 */
export async function sync(db: pg.Pool, userId: number, request: SyncRequest, limit: number): Promise<SyncReply> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const { rows: [user] } = await client.query<{ rev: number }>("SELECT rev FROM users WHERE id = $1 FOR UPDATE", [userId]);
    let rev = user!.rev;

    if (request.notebooks.length) {
      const known = new Map((await client.query<SyncNotebook>(`SELECT ${NOTEBOOK} FROM notebooks WHERE user_id = $1 AND id = ANY($2)`, [userId, request.notebooks.map((n) => n.id)])).rows.map((r) => [r.id, r]));
      for (const n of request.notebooks) {
        const old = known.get(n.id);
        // a notebook is only a name and a date: the later change stands
        if (old && old.rev > n.rev && old.updatedAt >= n.updatedAt) continue;
        await client.query(`INSERT INTO notebooks (user_id, id, rev, deleted, updated_at, book_id, professor, started_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          ON CONFLICT (user_id, id) DO UPDATE SET rev = excluded.rev, deleted = excluded.deleted, updated_at = excluded.updated_at, professor = excluded.professor`,
        [userId, n.id, ++rev, n.deleted, n.updatedAt, n.bookId, n.professor, n.startedAt]);
      }
    }

    for (const n of request.answers ?? []) {
      // the later word of a person stands, as with a notebook
      const { rowCount } = await client.query(`INSERT INTO answers (user_id, a, b, rev, updated_at, same) VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (user_id, a, b) DO UPDATE SET rev = excluded.rev, updated_at = excluded.updated_at, same = excluded.same WHERE answers.rev <= $7 OR answers.updated_at < excluded.updated_at`,
      [userId, n.a, n.b, rev + 1, n.updatedAt, n.deleted ? null : n.same, n.rev]);
      if (rowCount) rev++;
    }

    for (const n of request.reviews ?? []) {
      // of answers given on two phones the later one stands
      const { rowCount } = await client.query(`INSERT INTO reviews (user_id, target, rev, updated_at, stability, difficulty, last_at, due_day, reps) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (user_id, target) DO UPDATE SET rev = excluded.rev, updated_at = excluded.updated_at, stability = excluded.stability, difficulty = excluded.difficulty, last_at = excluded.last_at, due_day = excluded.due_day, reps = excluded.reps
        WHERE reviews.rev <= $10 OR reviews.updated_at < excluded.updated_at`,
      [userId, n.target, rev + 1, n.updatedAt, n.stability, n.difficulty, n.lastAt, n.dueDay, n.reps, n.rev]);
      if (rowCount) rev++;
    }

    if (request.notes.length) {
      await client.query("UPDATE notes SET quote = '', heading = '', body = '', said = NULL WHERE user_id = $1 AND deleted AND (body <> '' OR said IS NOT NULL) AND updated_at < $2", [userId, Date.now() - KEEP_DELETED]);
      const size = async () => (await client.query<{ size: number }>(SIZE, [userId])).rows[0]!.size, before = await size();
      const write = (n: SyncNote) => client.query(`
        INSERT INTO notes (user_id, id, rev, deleted, updated_at, notebook_id, book_id, target, word_from, word_to, quote, heading, body, created_at, also, said)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        ON CONFLICT (user_id, id) DO UPDATE SET rev = excluded.rev, deleted = excluded.deleted, updated_at = excluded.updated_at, quote = excluded.quote, heading = excluded.heading, body = excluded.body,
          notebook_id = excluded.notebook_id, also = excluded.also, said = excluded.said`,
      [userId, n.id, ++rev, n.deleted, n.updatedAt, n.notebookId, n.bookId, n.target, n.from, n.to, n.quote, n.heading, n.body, n.createdAt, n.also?.length ? n.also : null, n.said ? JSON.stringify(n.said) : null]);
      const known = new Map((await client.query<SyncNote>(`SELECT ${NOTE} FROM notes WHERE user_id = $1 AND id = ANY($2)`,
        [userId, request.notes.flatMap((n) => [n.id, copyId(n)])])).rows.map((r) => [r.id, r]));
      for (const sent of request.notes) {
        const old = known.get(sent.id), n = { ...sent, also: sent.also ?? old?.also ?? [], said: sent.said === undefined ? old?.said ?? null : sent.said };
        const unseen = old && old.rev > n.rev; // changed elsewhere since this phone last looked
        if (unseen && n.deleted) continue;
        if (unseen && !old.deleted && old.body === n.body) {
          const also = together(old, n), chosen = !old.said?.key && !!n.said?.key; // a text chosen on one phone is worth more than none
          if (also.length > old.also!.length || chosen) await write({ ...old, also, said: chosen ? n.said! : old.said ?? null, updatedAt: Math.max(old.updatedAt, n.updatedAt) });
          continue;
        }
        if (unseen && !old.deleted) {
          const id = copyId(n);
          if (!known.has(id)) await write({ ...n, id });
        } else await write(n);
      }
      const after = await size();
      if (after > limit && after > before) throw Object.assign(new Error("Your backup is full. New notes stay on this phone only, until you delete some."), { statusCode: 413 });
    }
    if (rev !== user!.rev) await client.query("UPDATE users SET rev = $2 WHERE id = $1", [userId, rev]);

    const above = [userId, request.since, SYNC_BATCH + 1];
    const notebooks = (await client.query<SyncNotebook>(`SELECT ${NOTEBOOK} FROM notebooks WHERE user_id = $1 AND rev > $2 ORDER BY rev LIMIT $3`, above)).rows;
    const notes = (await client.query<SyncNote>(`SELECT ${NOTE} FROM notes WHERE user_id = $1 AND rev > $2 ORDER BY rev LIMIT $3`, above)).rows;
    // an app that does not know them must not count them as seen: it asks for everything again once it does
    const answers = request.answers ? (await client.query<SyncAnswer>(`SELECT ${ANSWER} FROM answers WHERE user_id = $1 AND rev > $2 ORDER BY rev LIMIT $3`, above)).rows : [];
    const reviews = request.reviews ? (await client.query<SyncReview>(`SELECT ${REVIEW} FROM reviews WHERE user_id = $1 AND rev > $2 ORDER BY rev LIMIT $3`, above)).rows : [];
    // what became of everything this phone sent, also where another version stood
    const sent = async <T extends { id: string }>(columns: string, table: string, rows: { id: string }[]) =>
      rows.length ? (await client.query<T>(`SELECT ${columns} FROM ${table} WHERE user_id = $1 AND id = ANY($2)`, [userId, rows.map((r) => r.id)])).rows : [];
    const ownNotebooks = await sent<SyncNotebook>(NOTEBOOK, "notebooks", request.notebooks), ownNotes = await sent<SyncNote>(NOTE, "notes", request.notes);
    const ownAnswers = request.answers?.length ? (await client.query<SyncAnswer>(`SELECT ${ANSWER} FROM answers WHERE user_id = $1 AND (a, b) IN (SELECT * FROM unnest($2::text[], $3::text[]))`,
      [userId, request.answers.map((n) => n.a), request.answers.map((n) => n.b)])).rows : [];
    const ownReviews = request.reviews?.length ? (await client.query<SyncReview>(`SELECT ${REVIEW} FROM reviews WHERE user_id = $1 AND target = ANY($2)`, [userId, request.reviews.map((n) => n.target)])).rows : [];
    await client.query("COMMIT");
    // one line through all kinds: nothing beyond it is sent, so nothing is skipped next time
    const line = [...notebooks, ...notes, ...answers, ...reviews].sort((a, b) => a.rev - b.rev);
    let size = 0;
    const over = line.findIndex((r, i) => i === SYNC_BATCH || ((size += bytes(r)) > SYNC_BYTES && i > 0)), more = over > 0;
    const upTo = more ? line[over - 1]!.rev : rev;
    const reply = <T extends { rev: number }>(news: T[], own: T[], id: (row: T) => string) => [...new Map([...news.filter((r) => r.rev <= upTo), ...own].map((r) => [id(r), r])).values()];
    return { rev: upTo, more, notebooks: reply(notebooks, ownNotebooks, (n) => n.id), notes: reply(notes, ownNotes, (n) => n.id), ...(request.answers && { answers: reply(answers, ownAnswers, (n) => `${n.a} ${n.b}`) }),
      ...(request.reviews && { reviews: reply(reviews, ownReviews, (n) => n.target) }) };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
