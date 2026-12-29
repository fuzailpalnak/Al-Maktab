-- One note can have been learned under several teachers. notebook_id stays the one it was begun in.
ALTER TABLE notes ADD COLUMN also uuid[] NOT NULL DEFAULT '{}';
