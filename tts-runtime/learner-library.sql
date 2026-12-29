-- Run only in the restored snapshot, using an administrator at setup time.
IF DB_NAME() <> 'english_learning_20261228' THROW 50000, 'Unexpected library database', 1;
IF USER_ID('tts_catalog_reader') IS NULL
  CREATE USER tts_catalog_reader FOR LOGIN tts_catalog_reader;
GO

CREATE OR ALTER VIEW catalog.tts_library_audio AS
  SELECT DISTINCT i.version_id, m.media_id, m.storage_key, m.mime_type
  FROM catalog.live_items i
  JOIN catalog.content_media c ON c.version_id = i.version_id
  JOIN catalog.media_assets m ON m.media_id = c.media_id
  WHERE m.media_type = 'audio' AND m.availability = 'playable'
    AND m.mime_type IN ('audio/mpeg', 'audio/wav')
    AND (m.storage_key LIKE 'samples/%' OR m.storage_key LIKE 'daily/%')
    AND ops.is_live(m.media_id) = 1;
GO

GRANT SELECT ON catalog.live_items TO tts_catalog_reader;
GRANT SELECT ON catalog.live_blocks TO tts_catalog_reader;
GRANT SELECT ON catalog.tts_library_audio TO tts_catalog_reader;
GRANT SELECT ON practice.live_sets TO tts_catalog_reader;
GRANT SELECT ON vocab.live_words TO tts_catalog_reader;
GO
