/*
    Newest shared history-export searches (up to 100).
*/

USE SFC_WR_DB;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_CmHistoryExport_Search_Select
AS
BEGIN
    SET NOCOUNT ON;

    SELECT TOP (100)
        searchId = SEARCH_ID,
        searchedDt = CONVERT(varchar(19), SEARCHED_DT, 120),
        dateFrom = CONVERT(varchar(10), DATE_FROM, 23),
        dateTo = CONVERT(varchar(10), DATE_TO, 23),
        processCd = PROCESS_CD,
        lineCd = LINE_CD,
        recordType = RECORD_TYPE,
        replacementCount = REPLACEMENT_COUNT,
        limitCount = LIMIT_COUNT
    FROM dbo.TB_CM_HISTORY_SEARCH
    ORDER BY SEARCHED_DT DESC, SEARCH_ID DESC;
END;
GO
