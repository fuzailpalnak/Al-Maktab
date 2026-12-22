-- Al-Maktab core schema.
--
-- source_files : every PDF we know about (Google Drive file id or local path), with checksums.
-- works        : the logical book / notes a reader thinks of; several files may belong to one.
-- documents    : one immutable extraction of one file by one extractor version. Re-extracting
--                inserts a new row and moves `is_current`; readers only ever see current rows.
-- sections     : the heading tree of a document (ordinal-addressed, parent by ordinal).
-- blocks       : paragraphs, headings, footnotes, list items, table cells, in reading order,
--                with page boxes back into the original PDF. Hash-partitioned by document.
-- quran_refs   : surah/ayah citations found in blocks, for "where is this ayah discussed".
-- jobs         : the work queue (FOR UPDATE SKIP LOCKED), woken by NOTIFY.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE source_files (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source          text        NOT NULL CHECK (source IN ('gdrive', 'local', 'upload')),
    external_id     text        NOT NULL,           -- Drive file id, or path under the local root
    name            text        NOT NULL,
    mime_type       text,
    size_bytes      bigint,
    md5             text,                            -- Drive's md5Checksum (or computed locally)
    sha256          text,                            -- computed when the bytes are extracted
    modified_at     timestamptz,
    first_seen_at   timestamptz NOT NULL DEFAULT now(),
    last_seen_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (source, external_id)
);

CREATE TABLE works (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title       text        NOT NULL,
    author      text,
    kind        text        NOT NULL DEFAULT 'book' CHECK (kind IN ('book', 'notes', 'article')),
    languages   text[]      NOT NULL DEFAULT '{}',
    metadata    jsonb       NOT NULL DEFAULT '{}',
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE documents (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_file_id      bigint      NOT NULL REFERENCES source_files (id),
    work_id             bigint      REFERENCES works (id),
    sha256              text        NOT NULL,
    extractor_version   text        NOT NULL,
    title               text        NOT NULL,
    page_count          int         NOT NULL,
    producer            text,
    tagged              boolean     NOT NULL,
    page_labels         text[]      NOT NULL,
    stats               jsonb       NOT NULL,
    is_current          boolean     NOT NULL DEFAULT true,
    created_at          timestamptz NOT NULL DEFAULT now()
);
-- Exactly one current extraction per source file.
CREATE UNIQUE INDEX documents_current_per_file ON documents (source_file_id) WHERE is_current;
CREATE INDEX documents_sha ON documents (sha256);
CREATE INDEX documents_work ON documents (work_id) WHERE is_current;

CREATE TABLE sections (
    document_id     bigint   NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    ordinal         int      NOT NULL,
    parent_ordinal  int,
    level           smallint NOT NULL,
    title           text     NOT NULL,
    heading_block   int,
    first_block     int      NOT NULL,
    last_block      int      NOT NULL,
    PRIMARY KEY (document_id, ordinal)
);

CREATE TABLE blocks (
    document_id     bigint   NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    ordinal         int      NOT NULL,
    section_ordinal int      NOT NULL,
    kind            text     NOT NULL,
    level           smallint,
    label           text,
    lang            text     NOT NULL,
    direction       text     NOT NULL CHECK (direction IN ('rtl', 'ltr')),
    page_start      int      NOT NULL,
    page_end        int      NOT NULL,
    text            text     NOT NULL,                -- display text, as written
    text_search     text     NOT NULL,                -- folded for matching (no harakat, unified letters)
    boxes           jsonb    NOT NULL,                -- [{page,x0,y0,x1,y1}] into the original PDF
    annotations     jsonb    NOT NULL DEFAULT '[]',   -- footnote refs, Quran spans/refs
    table_pos       jsonb,
    struct_role     text,
    verified_words  int      NOT NULL DEFAULT 0,
    total_words     int      NOT NULL DEFAULT 0,
    tsv             tsvector GENERATED ALWAYS AS (to_tsvector('simple', text_search)) STORED,
    PRIMARY KEY (document_id, ordinal)
) PARTITION BY HASH (document_id);

CREATE TABLE blocks_p0 PARTITION OF blocks FOR VALUES WITH (MODULUS 8, REMAINDER 0);
CREATE TABLE blocks_p1 PARTITION OF blocks FOR VALUES WITH (MODULUS 8, REMAINDER 1);
CREATE TABLE blocks_p2 PARTITION OF blocks FOR VALUES WITH (MODULUS 8, REMAINDER 2);
CREATE TABLE blocks_p3 PARTITION OF blocks FOR VALUES WITH (MODULUS 8, REMAINDER 3);
CREATE TABLE blocks_p4 PARTITION OF blocks FOR VALUES WITH (MODULUS 8, REMAINDER 4);
CREATE TABLE blocks_p5 PARTITION OF blocks FOR VALUES WITH (MODULUS 8, REMAINDER 5);
CREATE TABLE blocks_p6 PARTITION OF blocks FOR VALUES WITH (MODULUS 8, REMAINDER 6);
CREATE TABLE blocks_p7 PARTITION OF blocks FOR VALUES WITH (MODULUS 8, REMAINDER 7);

CREATE INDEX blocks_tsv ON blocks USING gin (tsv);
CREATE INDEX blocks_trgm ON blocks USING gin (text_search gin_trgm_ops);
CREATE INDEX blocks_section ON blocks (document_id, section_ordinal, ordinal);
CREATE INDEX blocks_page ON blocks (document_id, page_start);

CREATE TABLE quran_refs (
    document_id     bigint   NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    block_ordinal   int      NOT NULL,
    surah           smallint NOT NULL CHECK (surah BETWEEN 1 AND 114),
    ayah_from       smallint NOT NULL,
    ayah_to         smallint NOT NULL
);
CREATE INDEX quran_refs_ayah ON quran_refs (surah, ayah_from, ayah_to);
CREATE INDEX quran_refs_doc ON quran_refs (document_id, block_ordinal);

CREATE TABLE jobs (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind            text        NOT NULL CHECK (kind IN ('extract')),
    source_file_id  bigint      NOT NULL REFERENCES source_files (id),
    payload         jsonb       NOT NULL DEFAULT '{}',
    status          text        NOT NULL DEFAULT 'queued'
                                CHECK (status IN ('queued', 'running', 'done', 'failed')),
    attempts        int         NOT NULL DEFAULT 0,
    max_attempts    int         NOT NULL DEFAULT 3,
    run_after       timestamptz NOT NULL DEFAULT now(),
    locked_by       text,
    locked_at       timestamptz,
    last_error      text,
    document_id     bigint      REFERENCES documents (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_ready ON jobs (run_after, id) WHERE status = 'queued';
-- At most one pending/running extraction per file: re-syncing never piles up duplicates.
CREATE UNIQUE INDEX jobs_one_active ON jobs (kind, source_file_id) WHERE status IN ('queued', 'running');

CREATE FUNCTION jobs_notify() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('almaktab_jobs', NEW.id::text);
    RETURN NEW;
END $$;
CREATE TRIGGER jobs_notify AFTER INSERT ON jobs FOR EACH ROW EXECUTE FUNCTION jobs_notify();
