CREATE TABLE rooms (code TEXT PRIMARY KEY NOT NULL, state TEXT NOT NULL, rev INTEGER NOT NULL, touched INTEGER NOT NULL);
CREATE INDEX rooms_touched ON rooms(touched);
