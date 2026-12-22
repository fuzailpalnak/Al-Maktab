-- Permanent book ids, and passages for Arabic search.
--
-- works    : the book readers see. Its id never changes; `current_document_id` moves to each new
--            extraction. Titles per script are filled in by hand; NULL means "not given".
-- passages : Arabic texts joined from their lines (extract/passages.py), current extraction only.

ALTER TABLE works
    ADD COLUMN title_ur            text,
    ADD COLUMN title_ar            text,
    ADD COLUMN title_roman         text,
    ADD COLUMN source_file_id      bigint REFERENCES source_files (id),   -- the file the book is read from
    ADD COLUMN current_document_id bigint REFERENCES documents (id);

-- The same PDF stored twice is one book: both files point to one work.
ALTER TABLE source_files ADD COLUMN work_id bigint REFERENCES works (id);
CREATE INDEX source_files_work ON source_files (work_id);

INSERT INTO works (title, source_file_id, current_document_id)
SELECT title, source_file_id, id
  FROM (SELECT DISTINCT ON (sha256) id, title, source_file_id
          FROM documents WHERE is_current ORDER BY sha256, length(title), source_file_id) d
 ORDER BY source_file_id;

UPDATE documents d SET work_id = w.id
  FROM works w JOIN documents p ON p.id = w.current_document_id
 WHERE d.is_current AND d.sha256 = p.sha256;
UPDATE source_files f SET work_id = d.work_id
  FROM documents d WHERE d.source_file_id = f.id AND d.is_current;

CREATE UNIQUE INDEX works_source_file ON works (source_file_id);

CREATE TABLE passages (
    work_id         bigint   NOT NULL REFERENCES works (id) ON DELETE CASCADE,
    ordinal         int      NOT NULL,
    document_id     bigint   NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    kind            text     NOT NULL CHECK (kind IN ('text', 'footnote')),
    section_ordinal int      NOT NULL,
    page_start      int      NOT NULL,
    page_end        int      NOT NULL,
    block_ordinals  int[]    NOT NULL,
    footnotes       int[]    NOT NULL,               -- block ordinals of the footnotes it refers to
    anchor_ordinal  int,                             -- footnote: the passage that refers to it
    text            text     NOT NULL,               -- display text, one line per block
    text_search     text     NOT NULL,               -- folded, without references and markers
    refs_search     text     NOT NULL,
    refs            jsonb    NOT NULL,               -- [{kind,raw,start,end,items,grade}]
    -- A: the text itself, D: its references; a query can ask for either
    tsv             tsvector GENERATED ALWAYS AS (
                        setweight(to_tsvector('simple', text_search), 'A') ||
                        setweight(to_tsvector('simple', refs_search), 'D')) STORED,
    PRIMARY KEY (work_id, ordinal)
);
CREATE INDEX passages_tsv ON passages USING gin (tsv);
CREATE INDEX passages_document ON passages (document_id);
