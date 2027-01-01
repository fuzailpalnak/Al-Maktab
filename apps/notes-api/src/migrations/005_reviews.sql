-- How well someone remembers a text, and the day it comes back: its key and numbers, never words.
CREATE TABLE reviews (
    rev         bigint  NOT NULL,
    updated_at  bigint  NOT NULL,
    last_at     bigint  NOT NULL,
    stability   float8  NOT NULL,
    difficulty  float8  NOT NULL,
    user_id     int     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    due_day     int     NOT NULL,                  -- days since 1970
    reps        int     NOT NULL,                  -- 0: the only answer was taken back
    target      text    NOT NULL,
    PRIMARY KEY (user_id, target)
);
CREATE INDEX reviews_rev ON reviews (user_id, rev);
