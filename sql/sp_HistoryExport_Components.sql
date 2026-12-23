/*
    Components taken off a machine in a date range (inclusive, by DISMANTLE_DT).

    STATUS: REPLACED when a new part of the same type went on at the same moment,
    otherwise REMOVED. Gearbox swaps store the new REPLACE_DT as a date only.

    EXEC dbo.sp_HistoryExport_Components @DateFrom='2026-12-01', @DateTo='2026-12-31'
*/

USE SFC_WR_DB;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_HistoryExport_Components
    @DateFrom   DATE,
    @DateTo     DATE,
    @ProcessCd  VARCHAR(20) = NULL,
    @LineCd     VARCHAR(20) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        t.PROCESS_CD,
        t.LINE_CD,
        t.MACHINE_NM,
        t.PART_ID,
        t.PART_TYPE,
        INSTALLED_DT = CONVERT(VARCHAR(19), t.REPLACE_DT, 120),
        REMOVED_DT = CONVERT(VARCHAR(19), t.DISMANTLE_DT, 120),
        t.RUNTIME_SEC,
        t.RUNTIME_LIMIT_HOUR,
        STATUS = CASE WHEN EXISTS (
            SELECT 1
            FROM dbo.TB_COMPONENTS_TRACKER n
            WHERE n.PART_ID <> t.PART_ID
              AND n.MACHINE_NM = t.MACHINE_NM
              AND n.PART_TYPE = t.PART_TYPE
              AND ISNULL(n.PROCESS_CD, '') = ISNULL(t.PROCESS_CD, '')
              AND ISNULL(n.LINE_CD, '') = ISNULL(t.LINE_CD, '')
              AND n.REPLACE_DT IN (t.DISMANTLE_DT, CAST(CAST(t.DISMANTLE_DT AS DATE) AS DATETIME))
        ) THEN 'REPLACED' ELSE 'REMOVED' END
    FROM dbo.TB_COMPONENTS_TRACKER t
    WHERE t.[USE] = 'N'
      AND t.DISMANTLE_DT >= @DateFrom
      AND t.DISMANTLE_DT < DATEADD(DAY, 1, @DateTo)
      AND (@ProcessCd IS NULL OR t.PROCESS_CD = @ProcessCd)
      AND (@LineCd IS NULL OR t.LINE_CD = @LineCd)
    ORDER BY t.DISMANTLE_DT DESC, t.PART_ID;
END;
GO
