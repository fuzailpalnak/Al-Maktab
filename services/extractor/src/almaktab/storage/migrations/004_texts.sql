-- One permanent id for each verse, hadith or saying, whichever books print it.
--
-- texts    : the text itself. Never deleted: readers' notes hang on these ids, so they must outlive
--            every re-extraction. `words` is what it was first seen as; `shingles` are hashes of its
--            word groups, by which a passage finds the text it is a copy of (extract/identity.py).
-- passages : rebuilt with every extraction, and matched to its text again each time.

CREATE TABLE texts (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    surah       smallint,                       -- a verse: where it stands in the Quran
    ayah_from   smallint,
    ayah_to     smallint,
    words       text        NOT NULL,
    shingles    bigint[]    NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX texts_shingles ON texts USING gin (shingles);
CREATE INDEX texts_ayah ON texts (surah, ayah_from) WHERE surah IS NOT NULL;

ALTER TABLE passages ADD COLUMN text_id bigint REFERENCES texts (id);
CREATE INDEX passages_text ON passages (text_id);

GRANT SELECT ON texts TO almaktab_reader;
