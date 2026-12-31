-- What people said of two texts: that they are the same, or not. Only their keys, never their words.
CREATE TABLE answers (
    rev         bigint  NOT NULL,
    updated_at  bigint  NOT NULL,
    user_id     int     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    same        boolean,                           -- NULL: taken back
    a           text    NOT NULL,                  -- before b
    b           text    NOT NULL,
    PRIMARY KEY (user_id, a, b)
);
CREATE INDEX answers_rev ON answers (user_id, rev);
