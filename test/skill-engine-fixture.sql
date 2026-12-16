CREATE SCHEMA skill_engine_execution;
CREATE SCHEMA skill_engine_storage;
CREATE TABLE skill_engine_execution.generation_run (
 id integer PRIMARY KEY, parent_run_id integer, status text, created_at timestamptz NOT NULL,
 payload jsonb, cost numeric
);
INSERT INTO skill_engine_execution.generation_run
 SELECT i, CASE WHEN i>1 THEN i-1 END, CASE WHEN i=25 THEN 'PAUSED' ELSE 'COMPLETED' END,
 '2026-01-01'::timestamptz + i*interval '1 minute', jsonb_build_object('step','W3b','run',i),0.01*i
 FROM generate_series(1,25) i;
CREATE TABLE skill_engine_storage.artifact (id integer PRIMARY KEY, uri text, payload jsonb);
INSERT INTO skill_engine_storage.artifact VALUES (1,'s3://fixture-bucket/runs/example.json','{"example":true}'),(2,'s3://fixture-bucket/runs/large.json',jsonb_build_object('body',repeat('x',210000)));
CREATE TABLE skill_engine_execution.no_pk (value text);
INSERT INTO skill_engine_execution.no_pk VALUES ('no key');
CREATE VIEW skill_engine_execution.hidden_view AS SELECT * FROM skill_engine_execution.generation_run;
CREATE TABLE skill_engine_execution.no_permission (secret text);
GRANT USAGE ON SCHEMA skill_engine_execution,skill_engine_storage TO explorer_reader;
GRANT SELECT ON skill_engine_execution.generation_run,skill_engine_storage.artifact,skill_engine_execution.no_pk,skill_engine_execution.hidden_view TO explorer_reader;
