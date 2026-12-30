-- People sign in with Google instead of a password, and a note takes as little room as it can: a person is a
-- 4-byte number in every row and index instead of 16 bytes, and columns stand so that nothing is lost to padding.
-- Made before anybody had an account: with people in it, stop rather than lose a note.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM users) THEN RAISE EXCEPTION 'there are accounts already: they must be carried over, not dropped'; END IF;
END $$;
DROP TABLE notes, notebooks, sessions, users;

CREATE TABLE users (
    id          int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,  -- in the order people joined: who came first gets a place first
    google      text        NOT NULL UNIQUE,       -- Google's permanent number for the person; an email can change
    email       text        NOT NULL,
    name        text        NOT NULL,
    cloud       boolean     NOT NULL DEFAULT false, -- has a place: notes are kept here. Everyone else's stay on the phone
    rev         bigint      NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    seen_at     timestamptz NOT NULL DEFAULT now() -- to the day
);
CREATE TABLE sessions (
    token_hash  bytea PRIMARY KEY,                 -- the token itself is only on the phone
    user_id     int         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    used_at     timestamptz NOT NULL DEFAULT now() -- to the day
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE notebooks (
    id          uuid    NOT NULL,
    rev         bigint  NOT NULL,
    updated_at  bigint  NOT NULL,
    started_at  bigint  NOT NULL,
    user_id     int     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    book_id     int     NOT NULL,
    deleted     boolean NOT NULL,
    professor   text    NOT NULL,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX notebooks_rev ON notebooks (user_id, rev);
-- Never the text of a book: only which text it is (target), the few words tapped (quote) and the title above (heading).
CREATE TABLE notes (
    id          uuid    NOT NULL,
    notebook_id uuid    NOT NULL,                  -- the one it was begun in
    rev         bigint  NOT NULL,
    updated_at  bigint  NOT NULL,
    created_at  bigint  NOT NULL,
    user_id     int     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    book_id     int     NOT NULL,
    word_from   int,
    word_to     int,
    deleted     boolean NOT NULL,
    target      text    NOT NULL,                  -- t:… a text of the library, p:… or s:… a place in one book
    quote       text    NOT NULL,
    heading     text    NOT NULL,
    body        text    NOT NULL,
    also        uuid[],                            -- notebooks of the other teachers; NULL for none, which takes no room
    PRIMARY KEY (user_id, id)
);
CREATE INDEX notes_rev ON notes (user_id, rev);
