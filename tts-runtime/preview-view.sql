-- Expose only imported PTE practice items to the read-only preview account.
CREATE OR ALTER VIEW catalog.tts_preview_pte AS
  SELECT item_key, item FROM catalog.site_items WHERE item_key LIKE 'resource|pte:%';
GO
GRANT SELECT ON catalog.tts_preview_pte TO tts_catalog_reader;
GO
