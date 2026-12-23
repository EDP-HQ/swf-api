/*
    Component + roller runtime-limit changes in a date range (inclusive, plant-local dates).

    CHANGED_DT is stored in UTC (SYSUTCDATETIME) while every other tracker date is
    server-local, so it is converted here for both filtering and output.
    Assumes the server's zone has no daylight saving (Malaysia).

    EXEC dbo.sp_HistoryExport_LimitChanges @DateFrom='2026-12-01', @DateTo='2026-12-31'
*/

USE SFC_WR_DB;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_HistoryExport_LimitChanges
    @DateFrom   DATE,
    @DateTo     DATE,
    @ProcessCd  VARCHAR(20) = NULL,
    @LineCd     VARCHAR(20) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @OffsetMin INT = DATEPART(TZOFFSET, SYSDATETIMEOFFSET());
    DECLARE @FromUtc DATETIME2(0) = DATEADD(MINUTE, -@OffsetMin, CAST(@DateFrom AS DATETIME2(0)));
    DECLARE @ToUtc   DATETIME2(0) = DATEADD(MINUTE, -@OffsetMin, CAST(DATEADD(DAY, 1, @DateTo) AS DATETIME2(0)));

    ;WITH changes AS (
        SELECT
            KIND = 'COMPONENT',
            h.HIST_ID,
            t.PROCESS_CD,
            t.LINE_CD,
            h.MACHINE_NM,
            ITEM_ID = h.PART_ID,
            h.PART_TYPE,
            BIN_LOCATION_CD = CAST(NULL AS VARCHAR(50)),
            h.OLD_LIMIT_HOUR,
            h.NEW_LIMIT_HOUR,
            h.CHANGED_DT,
            h.CHANGED_BY
        FROM dbo.TB_COMPONENTS_LIMIT_HISTORY h
        LEFT JOIN dbo.TB_COMPONENTS_TRACKER t ON t.PART_ID = h.PART_ID
        WHERE h.CHANGED_DT >= @FromUtc AND h.CHANGED_DT < @ToUtc

        UNION ALL

        SELECT
            'ROLLER',
            h.HIST_ID,
            b.PROCESS_CD,
            b.LINE_CD,
            b.MACHINE_NM,
            h.ROLLER_ID,
            N'ROLLER',
            h.BIN_LOCATION_CD,
            h.OLD_LIMIT_HOUR,
            h.NEW_LIMIT_HOUR,
            h.CHANGED_DT,
            h.CHANGED_BY
        FROM dbo.TB_ROLLER_LIMIT_HISTORY h
        LEFT JOIN dbo.vw_Cm_RollerBin b ON b.BIN_LOCATION_CD = h.BIN_LOCATION_CD
        WHERE h.CHANGED_DT >= @FromUtc AND h.CHANGED_DT < @ToUtc
    )
    SELECT
        KIND,
        HIST_ID,
        PROCESS_CD,
        LINE_CD,
        MACHINE_NM,
        ITEM_ID,
        PART_TYPE,
        BIN_LOCATION_CD,
        OLD_LIMIT_HOUR,
        NEW_LIMIT_HOUR,
        CHANGED_DT = CONVERT(VARCHAR(19), DATEADD(MINUTE, @OffsetMin, CHANGED_DT), 120),
        CHANGED_BY
    FROM changes
    WHERE (@ProcessCd IS NULL OR PROCESS_CD = @ProcessCd)
      AND (@LineCd IS NULL OR LINE_CD = @LineCd)
    ORDER BY changes.CHANGED_DT DESC, KIND, HIST_ID DESC;
END;
GO
