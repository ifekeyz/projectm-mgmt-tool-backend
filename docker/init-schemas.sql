-- Runs once when the postgres container's data volume is first created.
-- Each service gets its own schema within the single "pmtool" database,
-- keeping service boundaries logical rather than fully physical.
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS tasks;
CREATE SCHEMA IF NOT EXISTS messaging;
CREATE SCHEMA IF NOT EXISTS tracking;
