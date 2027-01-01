-- The verse, hadith or saying a teacher mentioned, which a note is about besides its place in the book: its kind, where it is
-- found and the words the person typed, never the text itself. NULL for most notes, which takes no room.
ALTER TABLE notes ADD COLUMN said jsonb;
