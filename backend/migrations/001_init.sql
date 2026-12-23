CREATE TABLE IF NOT EXISTS observations (
 ts BIGINT NOT NULL,
 road BIGINT NOT NULL,
 provider VARCHAR(40) NOT NULL,
 speed REAL NOT NULL CHECK(speed >= 0),
 free REAL NOT NULL CHECK(free > 0),
 confidence REAL CHECK(confidence BETWEEN 0 AND 1),
 closed INTEGER NOT NULL CHECK(closed IN (0,1)),
 PRIMARY KEY (ts,road)
);
CREATE INDEX IF NOT EXISTS observations_road_time ON observations(road,ts);
CREATE TABLE IF NOT EXISTS reports (
 id VARCHAR(36) PRIMARY KEY,
 ts BIGINT NOT NULL, lon DOUBLE PRECISION NOT NULL, lat DOUBLE PRECISION NOT NULL,
 kind VARCHAR(40) NOT NULL,
 detail TEXT NOT NULL,
 status VARCHAR(10) NOT NULL CHECK(status IN ('pending','verified','rejected')),
 public_note TEXT NOT NULL, severity VARCHAR(10) NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_queue ON reports(status,ts);
