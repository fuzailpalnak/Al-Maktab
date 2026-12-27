-- People's notes. Unlike the library, nothing here can be made again: back it up.
--
-- rev : every change of a user's data takes the next number of users.rev. A phone keeps the last number it
--       has seen and asks for what is above it. Changes of one user wait for each other (row lock on users),
--       so a phone never sees a number while a lower one is still being written.

CREATE TABLE users (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email       text        NOT NULL UNIQUE CHECK (email = lower(email)),
    password    text        NOT NULL,              -- scrypt, see src/passwords.ts
    rev         bigint      NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
    token_hash  bytea PRIMARY KEY,                 -- the token itself is only on the phone
    user_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    used_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user ON sessions (user_id);

-- The primary keys begin with the user, so one person's data can be split off by user later.
CREATE TABLE notebooks (
    user_id     uuid    NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    id          uuid    NOT NULL,
    rev         bigint  NOT NULL,
    deleted     boolean NOT NULL,
    updated_at  bigint  NOT NULL,
    book_id     int     NOT NULL,
    professor   text    NOT NULL,
    started_at  bigint  NOT NULL,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX notebooks_rev ON notebooks (user_id, rev);
CREATE TABLE notes (
    user_id     uuid    NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    id          uuid    NOT NULL,
    rev         bigint  NOT NULL,
    deleted     boolean NOT NULL,
    updated_at  bigint  NOT NULL,
    notebook_id uuid    NOT NULL,
    book_id     int     NOT NULL,
    target      text    NOT NULL,                  -- t:… a text of the library, p:… or s:… a place in one book
    word_from   int,
    word_to     int,
    quote       text    NOT NULL,
    heading     text    NOT NULL,
    body        text    NOT NULL,
    created_at  bigint  NOT NULL,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX notes_rev ON notes (user_id, rev);
