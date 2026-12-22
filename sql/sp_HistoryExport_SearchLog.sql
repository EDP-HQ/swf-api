/*
    Write / list the shared History export search log.
    Requires create_tb_cm_history_search_log.sql.
*/

USE SFC_WR_DB;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_HistoryExport_SearchLog_Insert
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

    INSERT INTO dbo.TB_CM_HISTORY_SEARCH_LOG
        (DATE_FROM, DATE_TO, PROCESS_CD, LINE_CD, RECORD_TYPE, REPLACEMENT_COUNT, LIMIT_COUNT)
    VALUES
        (@DateFrom, @DateTo, @ProcessCd, @LineCd, @RecordType, @ReplacementCount, @LimitCount);

    SELECT SEARCH_ID = CAST(SCOPE_IDENTITY() AS BIGINT);
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_HistoryExport_SearchLog_Select
    @Top INT = 100
AS
BEGIN
    SET NOCOUNT ON;

    SELECT TOP (@Top)
        SEARCH_ID,
        SEARCHED_DT = CONVERT(VARCHAR(19), SEARCHED_DT, 120),
        DATE_FROM = CONVERT(VARCHAR(10), DATE_FROM, 23),
        DATE_TO = CONVERT(VARCHAR(10), DATE_TO, 23),
        PROCESS_CD,
        LINE_CD,
        RECORD_TYPE,
        REPLACEMENT_COUNT,
        LIMIT_COUNT
    FROM dbo.TB_CM_HISTORY_SEARCH_LOG
    ORDER BY SEARCH_ID DESC;
END;
GO
