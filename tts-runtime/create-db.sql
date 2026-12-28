IF DB_ID('english_learning_tts') IS NULL
BEGIN
  CREATE DATABASE english_learning_tts COLLATE Latin1_General_100_BIN2_UTF8;
  ALTER DATABASE english_learning_tts SET RECOVERY SIMPLE, AUTO_CLOSE OFF;
END
GO
