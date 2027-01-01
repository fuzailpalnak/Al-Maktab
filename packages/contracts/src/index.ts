/** The API's JSON shapes: schemas for the server, types for the server and the frontend. */
import Type, { type Static } from "typebox";

const nullable = {
  string: (description?: string) => Type.Unsafe<string | null>({ type: ["string", "null"], description }),
  integer: (description?: string) => Type.Unsafe<number | null>({ type: ["integer", "null"], description }),
};

export const Title = Type.Object({
  ur: nullable.string(),
  ar: nullable.string(),
  roman: nullable.string("Roman Urdu"),
}, { description: "A title in each script the book gives it in; null where it gives none" });
export type Title = Static<typeof Title>;

export const SectionRef = Type.Object({
  id: Type.Integer({ description: "Unique within one edition of the book" }),
  title: Title,
});
export type SectionRef = Static<typeof SectionRef>;

export const TocEntry = Type.Object({
  id: Type.Integer(),
  parentId: nullable.integer("null for a top-level section"),
  level: Type.Integer(),
  page: Type.Integer(),
  title: Title,
});
export type TocEntry = Static<typeof TocEntry>;

const bookFields = {
  id: Type.Integer({ description: "Permanent: use it in links" }),
  title: Title,
  name: Type.String({ description: "The PDF's name: show it while the titles are null" }),
  author: nullable.string(),
  kind: Type.String({ description: "book, notes or article" }),
  pageCount: Type.Integer(),
  edition: Type.Integer({ description: "Changes when the text is extracted again; block and section ids belong to one edition" }),
  hasPdf: Type.Boolean({ description: "Whether /file can serve the original" }),
};
export const Book = Type.Object(bookFields);
export type Book = Static<typeof Book>;
export const BookList = Type.Object({ books: Type.Array(Book), nextAfter: nullable.integer("Pass as `after` for more") });
export type BookList = Static<typeof BookList>;
export const BookDetail = Type.Object({
  ...bookFields,
  toc: Type.Array(TocEntry, { description: "In reading order; nest by parentId" }),
  topics: Type.Array(Type.Integer(), {
    description: "What /topics can serve, in reading order: ids of sections with text of their own, and 0 for what "
      + "stands before the first section. A section missing here is only a title and is read with the next topic.",
  }),
});
export type BookDetail = Static<typeof BookDetail>;

const span = {
  start: Type.Integer({ description: "Offset into `text`, as JavaScript counts (UTF-16)" }),
  end: Type.Integer(),
};
export const FootnoteRef = Type.Object({
  ...span,
  label: Type.String(),
  footnoteId: nullable.integer("null when the footnote could not be identified"),
});
export const QuranRef = Type.Object({
  ...span, surah: Type.Integer(), ayahFrom: Type.Integer(), ayahTo: Type.Integer(),
});
const textFields = {
  id: Type.Integer(),
  lang: Type.String({ description: "ar, ur, en (Latin script, including Roman Urdu), mixed or und" }),
  dir: Type.Union([Type.Literal("rtl"), Type.Literal("ltr")]),
  text: Type.String(),
  page: Type.Integer({ description: "The page it begins on" }),
  pageEnd: Type.Integer({ description: "Greater than the page's number when the text runs on to the next page" }),
  footnoteRefs: Type.Array(FootnoteRef),
  quranSpans: Type.Array(Type.Object(span), { description: "Quoted ayat" }),
  quranRefs: Type.Array(QuranRef, { description: "Printed references such as [الملك: 2]" }),
};
export const Block = Type.Object({
  ...textFields,
  kind: Type.String({ description: "heading, paragraph, list_item, table_cell, quote or caption" }),
  level: nullable.integer("Heading level"),
  sectionId: Type.Integer(),
  table: Type.Optional(Type.Object({ table: Type.String({ description: "Cells with the same value form one table" }), row: Type.Integer(), col: Type.Integer() })),
});
export type Block = Static<typeof Block>;
export const Footnote = Type.Object({ ...textFields, label: nullable.string() });
export type Footnote = Static<typeof Footnote>;

export const Page = Type.Object({
  page: Type.Integer({ description: "1-based page of the PDF" }),
  section: Type.Union([SectionRef, Type.Null()], { description: "Section the page opens in; null on a page without text" }),
  textLost: Type.Boolean({ description: "The page's text could not be read: show the PDF page instead" }),
  blocks: Type.Array(Block, { description: "In reading order, without footnotes" }),
  footnotes: Type.Array(Footnote),
});
export type Page = Static<typeof Page>;

export const PageWindow = Type.Object({
  bookId: Type.Integer(),
  edition: Type.Integer(),
  pageCount: Type.Integer(),
  nextFrom: nullable.integer("Pass as `from` for the next pages; null at the end"),
  pages: Type.Array(Page),
});
export type PageWindow = Static<typeof PageWindow>;

export const Topic = Type.Object({
  bookId: Type.Integer(),
  edition: Type.Integer(),
  id: Type.Integer({ description: "One of the book's `topics`" }),
  blocks: Type.Array(Block, { description: "In reading order: titles of sections without text, the topic's own title, its text" }),
  footnotes: Type.Array(Footnote, { description: "Those the blocks refer to, and those whose marker could not be read" }),
  lostPages: Type.Array(Type.Integer(), { description: "Pages inside the topic whose text could not be read: show the PDF page instead" }),
});
export type Topic = Static<typeof Topic>;

export const ApiError = Type.Object({ statusCode: Type.Integer(), error: Type.String(), message: Type.String() });
export type ApiError = Static<typeof ApiError>;

export const Reference = Type.Object({
  ...span,
  kind: Type.String({ description: "quran, hadith or book" }),
  raw: Type.String({ description: "As printed; always present" }),
  grade: nullable.string("Printed grading, e.g. صحيح"),
  items: Type.Array(Type.Object({
    source: Type.Optional(Type.String({ description: "The work, e.g. صحيح البخاري" })),
    siglum: Type.Optional(Type.String({ description: "The abbreviation printed for it, e.g. خ" })),
    detail: Type.Optional(Type.String({ description: "Chapter or edition" })),
    volume: Type.Optional(Type.String()),
    page: Type.Optional(Type.String()),
    number: Type.Optional(Type.String()),
    surah: Type.Optional(Type.Integer()),
    ayahFrom: Type.Optional(Type.Integer()),
    ayahTo: Type.Optional(Type.Integer()),
  }), { description: "The parts, as far as the printed form states them" }),
}, { description: "A reference printed with the text" });
export type Reference = Static<typeof Reference>;

const bookRef = { id: Type.Integer(), title: Title, name: bookFields.name };
export const HitFootnote = Type.Object({
  id: Type.Integer(), label: nullable.string(), page: Type.Integer(), text: Type.String(),
  references: Type.Array(Reference),
});
export const SearchHit = Type.Object({
  kind: Type.Union([Type.Literal("text"), Type.Literal("footnote")]),
  exact: Type.Boolean({ description: "false when a word matched only with a prefix attached (الـ، و، بـ …)" }),
  book: Type.Object({ ...bookRef, edition: bookFields.edition }),
  section: Type.Union([SectionRef, Type.Null()]),
  pages: Type.Array(Type.Integer(), { description: "Page, or pages, the text is printed on" }),
  blockIds: Type.Array(Type.Integer(), { description: "Its blocks in /pages, to scroll to" }),
  text: Type.String({ description: "The whole passage; lines as printed" }),
  highlights: Type.Array(Type.Object(span)),
  references: Type.Array(Reference),
  footnotes: Type.Array(HitFootnote, { description: "The footnotes this text refers to" }),
  label: nullable.string("For a footnote: its number"),
  annotates: Type.Union([Type.Object({
    pages: Type.Array(Type.Integer()), blockIds: Type.Array(Type.Integer()), text: Type.String(),
  }), Type.Null()], { description: "For a footnote: the passage it belongs to" }),
});
export type SearchHit = Static<typeof SearchHit>;

export const SearchResult = Type.Object({
  query: Type.String(),
  total: Type.Integer(),
  totalIsMinimum: Type.Boolean({ description: "true when the words are so common that only the first `total` matches were ranked" }),
  books: Type.Array(Type.Object({ ...bookRef, hits: Type.Integer() }), { description: "Books with matches, most first" }),
  nextCursor: nullable.string("Pass as `cursor` for the next results"),
  hits: Type.Array(SearchHit),
});
export type SearchResult = Static<typeof SearchResult>;

/* --- a whole book for study: what the notes app keeps on the phone --- */

export const StudyLine = Type.Object({
  text: Type.String({ description: "Without footnote markers and without the reference after it. Notes count its words, split at spaces." }),
  quiet: Type.Boolean({ description: "Only introduces what follows, such as قال تعالى:" }),
});
export type StudyLine = Static<typeof StudyLine>;

export const StudyUnit = Type.Object({
  key: Type.String({ description: "Permanent. t:… is the same in every book that prints this text; p:… belongs to this book" }),
  lang: Type.String({ description: "ar, ur or en (Roman Urdu)" }),
  verse: Type.Union([Type.Object({ surah: Type.Integer(), ayahFrom: Type.Integer(), ayahTo: Type.Integer() }), Type.Null()]),
  page: Type.Integer(),
  lines: Type.Array(StudyLine),
  reference: nullable.string("As printed after the text"),
  translations: Type.Array(Type.Object({ lang: Type.String(), text: Type.String() })),
  footnotes: Type.Array(Type.Object({
    label: nullable.string(), lang: Type.String(), text: Type.String(),
    word: nullable.integer("The word its marker stands after, counted from 0 over all lines; null when the marker is not in them"),
  })),
  books: Type.Array(Type.Integer(), { description: "Other books that print this text" }),
}, { description: "A verse, a hadith, a saying, or a paragraph of the book's own words" });
export type StudyUnit = Static<typeof StudyUnit>;

export const StudySection = Type.Object({
  key: Type.String({ description: "Permanent while the title stays the same" }),
  level: Type.Integer(),
  title: Title,
  page: Type.Integer(),
  units: Type.Array(StudyUnit),
  lostPages: Type.Array(Type.Integer(), { description: "Pages whose text could not be read" }),
});
export type StudySection = Static<typeof StudySection>;

export const StudyBook = Type.Object({ ...bookFields, sections: Type.Array(StudySection) });
export type StudyBook = Static<typeof StudyBook>;

/* --- notes: what a phone and the notes server (apps/notes-api) tell each other --- */

const Id = Type.String({ minLength: 36, maxLength: 36, pattern: "^[0-9a-f-]{36}$" });
const Time = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER, description: "Milliseconds since 1970, by the phone's clock" });
const BookId = Type.Integer({ minimum: 1, maximum: 2 ** 31 - 1 });
const Position = Type.Unsafe<number | null>({ type: ["integer", "null"], minimum: 0, maximum: 1_000_000 });
const Rev = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER, description: "The server's count when this was last received; 0 if never sent" });

export const SyncNotebook = Type.Object({
  id: Id, rev: Rev, deleted: Type.Boolean(), updatedAt: Time,
  bookId: BookId, professor: Type.String({ minLength: 1, maxLength: 200 }), startedAt: Time,
});
export type SyncNotebook = Static<typeof SyncNotebook>;
/** Another text that was mentioned where the note stands. Only where it is found, never its words: `words` are those the person typed. */
export const SyncSaid = Type.Object({
  kind: Type.Union([Type.Literal("quran"), Type.Literal("hadith"), Type.Literal("saying")]),
  key: Type.Unsafe<string | null>({ type: ["string", "null"], minLength: 1, maxLength: 200, description: "q:<surah>:<verses>, w:<book of Shamela>:<page>, or a text of a book. null: still to be chosen; own: only the person's words" }),
  words: Type.String({ maxLength: 1_000 }),
});
export type SyncSaid = Static<typeof SyncSaid>;
export const SyncNote = Type.Object({
  id: Id, rev: Rev, deleted: Type.Boolean(), updatedAt: Time,
  notebookId: Id, bookId: BookId, target: Type.String({ minLength: 1, maxLength: 200 }), from: Position, to: Position,
  quote: Type.String({ maxLength: 20_000 }), heading: Type.String({ maxLength: 1_000 }), body: Type.String({ maxLength: 100_000 }), createdAt: Time,
  also: Type.Optional(Type.Array(Id, { maxItems: 100, description: "Notebooks of the other teachers it was learned under. An older app does not send it: what is known stays" })),
  said: Type.Optional(Type.Union([SyncSaid, Type.Null()], { description: "What the note is about besides its place. An older app does not send it: what is known stays" })),
});
export type SyncNote = Static<typeof SyncNote>;
const Key = Type.String({ minLength: 1, maxLength: 200 });
export const SyncAnswer = Type.Object({
  a: Key, b: Key, rev: Rev, deleted: Type.Boolean({ description: "Taken back: as if nothing was said" }), updatedAt: Time, same: Type.Boolean(),
}, { description: "What a person said of two texts, a before b: that they are the same, or not" });
export type SyncAnswer = Static<typeof SyncAnswer>;
export const SyncReview = Type.Object({
  target: Key, rev: Rev, updatedAt: Time,
  stability: Type.Number({ minimum: 0, maximum: 36_500 }), difficulty: Type.Number({ minimum: 0, maximum: 10 }),
  lastAt: Time, dueDay: Type.Integer({ minimum: 0, maximum: 1_000_000, description: "Days since 1970, where the phone is" }),
  reps: Type.Integer({ minimum: 0, maximum: 1_000_000, description: "How often it was asked; 0 when the only answer was taken back" }),
}, { description: "How well a text is remembered, and the day it comes back" });
export type SyncReview = Static<typeof SyncReview>;

export const SYNC_BATCH = 200;
/** Notes of about this many bytes go in one message, each way: a host may refuse one above 4.5 MB (Vercel does). */
export const SYNC_BYTES = 1_500_000;
export const SyncRequest = Type.Object({
  since: Type.Integer({ minimum: 0, description: "The `rev` of the last reply; 0 for everything" }),
  notebooks: Type.Array(SyncNotebook, { maxItems: SYNC_BATCH }), notes: Type.Array(SyncNote, { maxItems: SYNC_BATCH }),
  answers: Type.Optional(Type.Array(SyncAnswer, { maxItems: SYNC_BATCH, description: "An older app does not send it, and gets none" })),
  reviews: Type.Optional(Type.Array(SyncReview, { maxItems: SYNC_BATCH, description: "An older app does not send it, and gets none" })),
}, { description: "What changed on the phone since it last synced" });
export type SyncRequest = Static<typeof SyncRequest>;
export const SyncReply = Type.Object({
  rev: Type.Integer({ description: "Pass as `since` next time" }), more: Type.Boolean({ description: "Ask again at once" }),
  notebooks: Type.Array(SyncNotebook), notes: Type.Array(SyncNote), answers: Type.Optional(Type.Array(SyncAnswer)), reviews: Type.Optional(Type.Array(SyncReview)),
}, { description: "Everything newer than `since`, the phone's own changes among it" });
export type SyncReply = Static<typeof SyncReply>;

export const SignIn = Type.Object({
  ticket: Type.String({ maxLength: 2000, description: "What the browser brought back from Google" }),
  verifier: Type.String({ minLength: 43, maxLength: 128, description: "The secret whose SHA-256 was given to /v1/google/start" }),
});
export type SignIn = Static<typeof SignIn>;
const Cloud = Type.Boolean({ description: "Has a place: notes are backed up. Without one they stay on the phone" });
export const Session = Type.Object({ token: Type.String(), userId: Type.String(), email: Type.String(), cloud: Cloud });
export type Session = Static<typeof Session>;
export const Me = Type.Object({ cloud: Cloud });
export type Me = Static<typeof Me>;
