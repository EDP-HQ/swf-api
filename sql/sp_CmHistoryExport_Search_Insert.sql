/*
    Record a history-export search and keep only the newest 100 rows.
*/

USE SFC_WR_DB;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_CmHistoryExport_Search_Insert
    @DateFrom          DATE,
    @DateTo            DATE,
    @ProcessCd         VARCHAR(20) = NULL,
    @LineCd            VARCHAR(20) = NULL,
    @RecordType        VARCHAR(20),
    @ReplacementCount  INT = NULL,
    @LimitCount        INT = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @ProcessCd = UPPER(NULLIF(LTRIM(RTRIM(@ProcessCd)), ''));
    SET @LineCd = UPPER(NULLIF(LTRIM(RTRIM(@LineCd)), ''));
    SET @RecordType = UPPER(NULLIF(LTRIM(RTRIM(@RecordType)), ''));

    BEGIN TRAN;

    INSERT INTO dbo.TB_CM_HISTORY_SEARCH
        (DATE_FROM, DATE_TO, PROCESS_CD, LINE_CD, RECORD_TYPE, REPLACEMENT_COUNT, LIMIT_COUNT)
    VALUES
        (@DateFrom, @DateTo, @ProcessCd, @LineCd, @RecordType, @ReplacementCount, @LimitCount);

    ;WITH ranked AS (
        SELECT SEARCH_ID, rn = ROW_NUMBER() OVER (ORDER BY SEARCHED_DT DESC, SEARCH_ID DESC)
        FROM dbo.TB_CM_HISTORY_SEARCH
    )
    DELETE FROM ranked WHERE rn > 100;

    COMMIT;

    SELECT SEARCH_ID = CAST(SCOPE_IDENTITY() AS BIGINT);
END;
GO
