/*
    Shared log of searches run on the parts-board History export page.
    Stores the filters and row counts, not the exported rows.
*/

USE SFC_WR_DB;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID(N'dbo.TB_CM_HISTORY_SEARCH_LOG', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.TB_CM_HISTORY_SEARCH_LOG
    (
        SEARCH_ID          BIGINT IDENTITY(1, 1) NOT NULL,
        SEARCHED_DT        DATETIME    NOT NULL CONSTRAINT DF_TB_CM_HISTORY_SEARCH_LOG_DT DEFAULT (GETDATE()),
        DATE_FROM          DATE        NOT NULL,
        DATE_TO            DATE        NOT NULL,
        PROCESS_CD         VARCHAR(20) NULL,  -- NULL = all processes
        LINE_CD            VARCHAR(20) NULL,  -- NULL = all lines
        RECORD_TYPE        VARCHAR(20) NOT NULL,
        REPLACEMENT_COUNT  INT         NULL,  -- NULL = not searched
        LIMIT_COUNT        INT         NULL,  -- NULL = not searched
        CONSTRAINT PK_TB_CM_HISTORY_SEARCH_LOG PRIMARY KEY (SEARCH_ID),
        CONSTRAINT CK_TB_CM_HISTORY_SEARCH_LOG_TYPE CHECK (RECORD_TYPE IN ('REPLACEMENT', 'LIMIT'))
    );
END;
GO

/* Tighten an earlier draft of this table that also allowed ALL. */
IF OBJECT_ID(N'dbo.TB_CM_HISTORY_SEARCH_LOG', N'U') IS NOT NULL
   AND EXISTS (
        SELECT 1
        FROM sys.check_constraints
        WHERE name = N'CK_TB_CM_HISTORY_SEARCH_LOG_TYPE'
          AND parent_object_id = OBJECT_ID(N'dbo.TB_CM_HISTORY_SEARCH_LOG')
          AND definition LIKE N'%ALL%'
   )
   AND NOT EXISTS (
        SELECT 1
        FROM dbo.TB_CM_HISTORY_SEARCH_LOG
        WHERE RECORD_TYPE NOT IN ('REPLACEMENT', 'LIMIT')
   )
BEGIN
    ALTER TABLE dbo.TB_CM_HISTORY_SEARCH_LOG DROP CONSTRAINT CK_TB_CM_HISTORY_SEARCH_LOG_TYPE;
    ALTER TABLE dbo.TB_CM_HISTORY_SEARCH_LOG
        ADD CONSTRAINT CK_TB_CM_HISTORY_SEARCH_LOG_TYPE CHECK (RECORD_TYPE IN ('REPLACEMENT', 'LIMIT'));
END;
GO
