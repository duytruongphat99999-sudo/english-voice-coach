-- The guest runner uses these two procedures with the existing catalog reader.
-- No learner profile or attempt row is created for anonymous practice.
IF DB_NAME() <> 'english_learning_20261228' THROW 50000, 'Unexpected library database', 1;
GO
CREATE OR ALTER PROCEDURE practice.tts_open_public_set @id uniqueidentifier
AS
BEGIN
  SET NOCOUNT ON;
  IF NOT EXISTS (SELECT 1 FROM catalog.tts_public_selection p JOIN practice.exercise_sets s ON s.current_version_id=p.id
    WHERE p.kind='set' AND p.id=@id) OR ops.is_live(@id)<>1
    THROW 50404, 'Public set not found', 1;

  SELECT v.set_version_id AS id, v.title, v.instructions_vi AS description, v.skill, s.exercise_type AS exercise
  FROM practice.exercise_set_versions v JOIN practice.exercise_sets s ON s.set_id=v.set_id
  WHERE v.set_version_id=@id;

  SELECT x.set_question_id AS id, x.order_index AS position, x.section_label AS section,
    q.interaction_type AS type, q.prompt_en AS promptEn, q.prompt_vi AS promptVi,
    q.original_sentence AS original, q.target_instruction AS instruction,
    (SELECT o.option_id AS [id], o.option_role AS [role], o.option_text AS [text]
     FROM practice.question_options o WHERE o.question_version_id=q.question_version_id
     ORDER BY o.option_role,o.display_order FOR JSON PATH) AS options,
    (SELECT b.block_id AS id, b.text, b.language, b.speaker_label AS speaker
     FROM practice.question_text_contexts c JOIN catalog.content_blocks b ON b.block_id=c.block_id
     WHERE c.question_version_id=q.question_version_id AND c.visibility='before_submit'
       AND c.role IN ('passage','prompt') AND b.block_type<>'transcript' AND b.text IS NOT NULL
     ORDER BY c.display_order,b.order_index FOR JSON PATH) AS passages,
    (SELECT a.media_id AS id, c.start_ms AS startMs, c.end_ms AS endMs
     FROM practice.question_media_contexts c JOIN catalog.content_media a ON a.content_media_id=c.content_media_id
     WHERE c.question_version_id=q.question_version_id AND c.role='cue'
       AND EXISTS (SELECT 1 FROM catalog.tts_public_selection m JOIN catalog.media_assets f ON f.media_id=m.id
                   WHERE m.kind='audio' AND m.id=a.media_id AND f.availability='playable')
     ORDER BY c.display_order FOR JSON PATH) AS audio,
    (SELECT d.stage, d.explanation_vi AS [text]
     FROM practice.sentence_analysis_steps d WHERE q.interaction_type='guided_steps' AND d.question_version_id=q.question_version_id
     ORDER BY d.order_index FOR JSON PATH) AS steps,
    (SELECT label_vi AS label, description_vi AS [text] FROM practice.rubric_items
     WHERE question_version_id=q.question_version_id ORDER BY order_index FOR JSON PATH) AS rubric
  FROM practice.set_questions x JOIN practice.question_versions q ON q.question_version_id=x.question_version_id
  WHERE x.set_version_id=@id
  ORDER BY x.order_index;

  SELECT w.sense_version_id AS id, w.lemma AS term, w.vi, w.phonetics, w.examples, w.definition_en AS definition
  FROM practice.exercise_set_versions s JOIN vocab.word_collection_members m ON m.word_collection_version_id=s.word_collection_version_id
  JOIN vocab.tts_public_words w ON w.sense_version_id=m.sense_version_id
  WHERE s.set_version_id=@id ORDER BY m.order_index;
END;
GO
CREATE OR ALTER PROCEDURE practice.tts_submit_public_set @id uniqueidentifier, @answers nvarchar(max)
AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @exercise varchar(8), @collection uniqueidentifier;
  SELECT @exercise=s.exercise_type,@collection=v.word_collection_version_id
  FROM catalog.tts_public_selection p JOIN practice.exercise_sets s ON s.current_version_id=p.id
  JOIN practice.exercise_set_versions v ON v.set_version_id=p.id
  WHERE p.kind='set' AND p.id=@id;
  IF @exercise IS NULL OR ops.is_live(@id)<>1 THROW 50404, 'Public set not found', 1;
  IF ISJSON(@answers, ARRAY)<>1 THROW 50400, 'Invalid answers', 1;

  DECLARE @a TABLE (id uniqueidentifier NOT NULL PRIMARY KEY, [text] varchar(max), selected nvarchar(max), pairs nvarchar(max), rating varchar(8));
  INSERT INTO @a SELECT id,[text],selected,pairs,rating FROM OPENJSON(@answers) WITH (
    id uniqueidentifier, [text] nvarchar(max), selected nvarchar(max) AS JSON,
    pairs nvarchar(max) AS JSON, rating varchar(8)
  );

  IF @exercise='EX-03'
  BEGIN
    IF EXISTS (
      SELECT 1 FROM @a a
      WHERE a.rating IS NULL OR a.rating NOT IN ('known','review') OR a.[text] IS NOT NULL OR a.selected IS NOT NULL OR a.pairs IS NOT NULL
        OR NOT EXISTS (SELECT 1 FROM vocab.word_collection_members m JOIN vocab.tts_public_words w ON w.sense_version_id=m.sense_version_id
                       WHERE m.word_collection_version_id=@collection AND m.sense_version_id=a.id)
    ) THROW 50400, 'Invalid card review', 1;

    SELECT w.sense_version_id AS id, COALESCE(a.rating,'unattempted') AS outcome
    FROM vocab.word_collection_members m JOIN vocab.tts_public_words w ON w.sense_version_id=m.sense_version_id
    LEFT JOIN @a a ON a.id=w.sense_version_id WHERE m.word_collection_version_id=@collection
    ORDER BY m.order_index;
    RETURN;
  END;

  IF EXISTS (
    SELECT 1 FROM @a a LEFT JOIN practice.set_questions x ON x.set_question_id=a.id AND x.set_version_id=@id
    LEFT JOIN practice.question_versions q ON q.question_version_id=x.question_version_id
    WHERE x.set_question_id IS NULL OR a.rating IS NOT NULL OR
      (a.[text] IS NOT NULL AND q.interaction_type NOT IN ('gap','dictation','open_text')) OR
      (a.selected IS NOT NULL AND q.interaction_type NOT IN ('single_choice','multi_choice')) OR
      (a.pairs IS NOT NULL AND q.interaction_type<>'matching') OR
      (q.interaction_type='single_choice' AND (SELECT COUNT(*) FROM OPENJSON(a.selected))>1) OR
      EXISTS (SELECT 1 FROM OPENJSON(a.selected) p WHERE NOT EXISTS (
        SELECT 1 FROM practice.question_options o WHERE o.question_version_id=q.question_version_id
          AND o.option_id=TRY_CAST(p.value AS uniqueidentifier) AND o.option_role='choice')) OR
      EXISTS (SELECT 1 FROM OPENJSON(a.pairs) WITH ([left] uniqueidentifier,[right] uniqueidentifier) p
        WHERE NOT EXISTS (SELECT 1 FROM practice.question_options o WHERE o.question_version_id=q.question_version_id AND o.option_id=p.[left] AND o.option_role='match_left')
           OR NOT EXISTS (SELECT 1 FROM practice.question_options o WHERE o.question_version_id=q.question_version_id AND o.option_id=p.[right] AND o.option_role='match_right'))
  ) THROW 50400, 'Answer does not belong to its question', 1;

  SELECT x.set_question_id AS id,
    mark.outcome,
    CASE WHEN p.grading_mode='objective' THEN ROUND(COALESCE(score.share,0)*points.worth,3) END AS awarded,
    CASE WHEN p.grading_mode='objective' THEN points.worth END AS possible,
    k.explanation_vi AS explanation,
    (SELECT json_arrayagg(o.option_id) FROM practice.answer_key_options o WHERE o.answer_key_id=k.answer_key_id) AS correctOptions,
    (SELECT json_arrayagg(a2.display_text) FROM practice.accepted_text_answers a2 WHERE a2.answer_key_id=k.answer_key_id) AS acceptedTexts,
    (SELECT m.left_option_id AS [left], m.right_option_id AS [right], m.explanation_vi AS explanation FROM practice.matching_pairs m WHERE m.answer_key_id=k.answer_key_id FOR JSON PATH) AS correctPairs,
    (SELECT r.sample_text AS [text],r.explanation_vi AS explanation FROM practice.reference_answers r WHERE r.question_version_id=q.question_version_id ORDER BY r.order_index FOR JSON PATH) AS samples,
    (SELECT b.text,b.language,b.speaker_label AS speaker FROM practice.question_text_contexts c JOIN catalog.content_blocks b ON b.block_id=c.block_id
     WHERE c.question_version_id=q.question_version_id AND c.role IN ('transcript','evidence','explanation') AND b.text IS NOT NULL
     ORDER BY c.display_order FOR JSON PATH) AS feedback
  FROM practice.set_questions x
  JOIN practice.question_versions q ON q.question_version_id=x.question_version_id
  JOIN practice.scoring_policies p ON p.policy_id=q.policy_id
  LEFT JOIN practice.answer_keys k ON k.question_version_id=q.question_version_id
  LEFT JOIN @a a ON a.id=x.set_question_id
  CROSS APPLY (SELECT COALESCE(x.points_override,q.max_points) AS worth) points
  CROSS APPLY (SELECT CASE
    WHEN COALESCE(TRIM(a.[text]),'')='' AND NOT EXISTS(SELECT 1 FROM OPENJSON(a.selected)) AND NOT EXISTS(SELECT 1 FROM OPENJSON(a.pairs)) THEN 0
    WHEN q.interaction_type IN ('single_choice','multi_choice') THEN
      IIF(EXISTS(SELECT TRY_CAST(value AS uniqueidentifier) FROM OPENJSON(a.selected) EXCEPT SELECT o.option_id FROM practice.answer_key_options o WHERE o.answer_key_id=k.answer_key_id)
       OR EXISTS(SELECT o.option_id FROM practice.answer_key_options o WHERE o.answer_key_id=k.answer_key_id EXCEPT SELECT TRY_CAST(value AS uniqueidentifier) FROM OPENJSON(a.selected)),0,1)
    WHEN q.interaction_type='matching' THEN
      (SELECT CASE WHEN p.matching_rule='per_pair' THEN CAST(COUNT(pair.[left]) AS decimal(18,12))/NULLIF(COUNT(*),0)
              ELSE IIF(COUNT(pair.[left])=COUNT(*) AND COUNT(*)>0,1,0) END
       FROM practice.matching_pairs m LEFT JOIN OPENJSON(a.pairs) WITH ([left] uniqueidentifier,[right] uniqueidentifier) pair
         ON pair.[left]=m.left_option_id AND pair.[right]=m.right_option_id WHERE m.answer_key_id=k.answer_key_id)
    ELSE IIF(EXISTS(SELECT 1 FROM practice.accepted_text_answers a2 WHERE a2.answer_key_id=k.answer_key_id
         AND a2.normalized_text=practice.normalize(a.[text],p.normalization_rules)),1,0) END AS share) score
  CROSS APPLY (SELECT CASE
    WHEN p.grading_mode='instructional' THEN 'instructional'
    WHEN COALESCE(TRIM(a.[text]),'')='' AND NOT EXISTS(SELECT 1 FROM OPENJSON(a.selected)) AND NOT EXISTS(SELECT 1 FROM OPENJSON(a.pairs)) THEN 'unattempted'
    WHEN p.grading_mode='self_assessment' THEN 'self_review'
    WHEN score.share=1 THEN 'correct'
    WHEN COALESCE(score.share,0)=0 THEN 'incorrect'
    ELSE 'partial' END AS outcome) mark
  WHERE x.set_version_id=@id
  ORDER BY x.order_index;
END;
GO
GRANT EXECUTE ON practice.tts_open_public_set TO tts_catalog_reader;
GRANT EXECUTE ON practice.tts_submit_public_set TO tts_catalog_reader;
GO
