-- Publish only the reviewed catalog from the restored package. Re-run this transaction
-- to refresh the public selection after reviewing a new release on this database.
IF DB_NAME() <> 'english_learning_20261228' THROW 50000, 'Unexpected library database', 1;
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('catalog.tts_public_selection','U') IS NULL
  CREATE TABLE catalog.tts_public_selection (
    kind varchar(8) NOT NULL CHECK (kind IN ('item','set','word','audio')),
    id uniqueidentifier NOT NULL,
    PRIMARY KEY (kind,id)
  );

CREATE TABLE #public_selection (kind varchar(8) NOT NULL,id uniqueidentifier NOT NULL,PRIMARY KEY (kind,id));
INSERT INTO #public_selection
  SELECT 'item',version_id FROM catalog.live_items
  UNION ALL SELECT 'set',set_version_id FROM practice.live_sets
  UNION ALL SELECT 'word',sense_version_id FROM vocab.live_words
  UNION ALL SELECT 'audio',media_id FROM catalog.tts_library_audio GROUP BY media_id;
IF (SELECT COUNT(*) FROM #public_selection WHERE kind='item') <> 649
  OR (SELECT COUNT(*) FROM #public_selection WHERE kind='set') <> 393
  OR (SELECT COUNT(*) FROM #public_selection WHERE kind='word') <> 153
  OR (SELECT COUNT(*) FROM #public_selection WHERE kind='audio') <> 92
  THROW 50000, 'Restored release selection changed; review before publishing', 1;

CREATE TABLE #public_dependencies (id uniqueidentifier NOT NULL PRIMARY KEY);
INSERT INTO #public_dependencies SELECT DISTINCT id FROM #public_selection;
WHILE @@ROWCOUNT > 0
  INSERT INTO #public_dependencies
  SELECT DISTINCT d.depends_on_id FROM ops.artifact_dependencies d
  JOIN #public_dependencies c ON c.id=d.artifact_id
  WHERE NOT EXISTS (SELECT 1 FROM #public_dependencies seen WHERE seen.id=d.depends_on_id);

IF EXISTS (
  SELECT 1 FROM #public_dependencies c
  JOIN ops.artifact_provenance p ON c.id=p.artifact_id
  JOIN ops.source_record_versions v ON p.record_version_id=v.record_version_id
  JOIN ops.source_records r ON v.source_record_id=r.source_record_id
  JOIN ops.sources s ON r.source_id=s.source_id
  WHERE s.source_code IN ('BOOK-01','DATA-01')
     OR ops.rights_problem(p.grant_id,p.role,'commercial_compatible') IS NOT NULL
)
  THROW 50000, 'Public catalog contains an ineligible source or right', 1;

DELETE FROM catalog.tts_public_selection;
INSERT INTO catalog.tts_public_selection SELECT kind,id FROM #public_selection;
GO
CREATE OR ALTER VIEW catalog.tts_public_items AS
  SELECT i.* FROM catalog.live_items i
  JOIN catalog.tts_public_selection s ON s.kind='item' AND s.id=i.version_id;
GO
CREATE OR ALTER VIEW catalog.tts_public_blocks AS
  SELECT b.* FROM catalog.live_blocks b
  JOIN catalog.tts_public_selection s ON s.kind='item' AND s.id=b.version_id;
GO
CREATE OR ALTER VIEW catalog.tts_public_audio AS
  SELECT a.* FROM catalog.tts_library_audio a
  JOIN catalog.tts_public_selection item ON item.kind='item' AND item.id=a.version_id
  JOIN catalog.tts_public_selection media ON media.kind='audio' AND media.id=a.media_id;
GO
CREATE OR ALTER VIEW practice.tts_public_sets AS
  SELECT v.* FROM practice.live_sets v
  JOIN catalog.tts_public_selection s ON s.kind='set' AND s.id=v.set_version_id;
GO
CREATE OR ALTER VIEW vocab.tts_public_words AS
  SELECT w.* FROM vocab.live_words w
  JOIN catalog.tts_public_selection s ON s.kind='word' AND s.id=w.sense_version_id;
GO
CREATE OR ALTER VIEW catalog.tts_public_credits AS
  SELECT DISTINCT
    p.artifact_id AS id, g.attribution_text AS attribution, g.license_id AS license,
    g.license_url AS license_url, r.canonical_url AS source_url,
    p.role AS use_role
  FROM catalog.tts_public_selection sel
  JOIN ops.artifact_provenance p ON p.artifact_id=sel.id
  JOIN ops.rights_grants g ON g.grant_id=p.grant_id
  JOIN ops.source_record_versions v ON p.record_version_id=v.record_version_id
  JOIN ops.source_records r ON v.source_record_id=r.source_record_id;
GO
GRANT SELECT ON catalog.tts_public_items TO tts_catalog_reader;
GRANT SELECT ON catalog.tts_public_blocks TO tts_catalog_reader;
GRANT SELECT ON catalog.tts_public_audio TO tts_catalog_reader;
GRANT SELECT ON practice.tts_public_sets TO tts_catalog_reader;
GRANT SELECT ON vocab.tts_public_words TO tts_catalog_reader;
GRANT SELECT ON catalog.tts_public_credits TO tts_catalog_reader;
COMMIT;
GO
