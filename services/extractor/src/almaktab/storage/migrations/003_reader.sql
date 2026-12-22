-- What the public API reads, and the read-only role it connects with.

-- A section's title in each script the book prints. Urdu and Arabic share letters, so a heading
-- counts as Arabic only when it is vocalised. The Roman title is the short Latin line right under
-- the heading; a longer one is already body text.
CREATE VIEW section_titles AS
SELECT s.document_id, s.ordinal, s.parent_ordinal, s.level, s.first_block, s.last_block,
       h.page_start AS page,
       CASE WHEN NOT v.arabic THEN s.title END AS title_ur,
       CASE WHEN v.arabic THEN s.title END     AS title_ar,
       r.text                                  AS title_roman
  FROM sections s
  JOIN blocks h ON h.document_id = s.document_id AND h.ordinal = s.heading_block
 CROSS JOIN LATERAL (SELECT h.lang = 'ar' AND regexp_count(s.title, '[ً-ْ]') >= 2 AS arabic) v
  LEFT JOIN blocks r ON r.document_id = s.document_id AND r.ordinal = s.heading_block + 1
        AND r.lang = 'en' AND r.kind IN ('paragraph', 'list_item')
        AND r.page_start = h.page_start AND length(r.text) <= 120;

-- Roles belong to the whole server, so another database may have created it already.
-- It gets its password, and with it the right to log in, from `almaktab migrate`.
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'almaktab_reader') THEN
        CREATE ROLE almaktab_reader NOLOGIN;
    END IF;
END $$;
GRANT USAGE ON SCHEMA public TO almaktab_reader;
GRANT SELECT ON works, source_files, documents, sections, blocks, passages, quran_refs, section_titles
   TO almaktab_reader;
