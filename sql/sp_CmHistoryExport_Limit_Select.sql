/*
    Component and roller runtime-limit changes in [@DateFrom, @DateTo].
    CHANGED_DT is stored in UTC; results are converted to plant-local strings.
*/

USE SFC_WR_DB;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_CmHistoryExport_Limit_Select
    @DateFrom   DATE,
    @DateTo     DATE,
    @ProcessCd  VARCHAR(20) = NULL,
    @LineCd     VARCHAR(20) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    SET @ProcessCd = UPPER(NULLIF(LTRIM(RTRIM(@ProcessCd)), ''));
    SET @LineCd = UPPER(NULLIF(LTRIM(RTRIM(@LineCd)), ''));

    DECLARE @OffsetMin INT = DATEDIFF(MINUTE, GETUTCDATE(), GETDATE());
    DECLARE @FromDt DATETIME = CAST(@DateFrom AS DATETIME);
    DECLARE @ToDt   DATETIME = DATEADD(DAY, 1, CAST(@DateTo AS DATETIME));
    DECLARE @ProcessId VARCHAR(10) = dbo.fn_Cm_ProcessIdFromCd(@ProcessCd);

    ;WITH bins AS (
        SELECT
            BIN_LOCATION_CD,
            BIN_LOCATION_DESC,
            PROCESS_ID,
            IS_BUNCHER = CASE
                WHEN UPPER(LTRIM(BIN_LOCATION_DESC)) LIKE N'BUN %' THEN 1
                ELSE 0 END,
            PROCESS_CD = CASE PROCESS_ID
                WHEN 'IL' THEN 'INLINE'
                WHEN 'DW' THEN 'DRAWING'
                WHEN 'ST' THEN 'STRANDING'
                WHEN 'CL' THEN 'CLOSING'
                WHEN 'RE' THEN 'REWINDER'
                ELSE '' END,
            LINE_CD = CASE
                WHEN PROCESS_ID = 'ST' AND UPPER(LTRIM(BIN_LOCATION_DESC)) LIKE N'BUN %' THEN 'BUNCHER'
                WHEN PROCESS_ID = 'ST' THEN 'TUBULAR'
                ELSE '' END,
            MACHINE_NM = dbo.fn_Cm_MachineNameFromBinDesc(BIN_LOCATION_DESC)
        FROM dbo.TB_CD_BIN_LOCATION
    )
    SELECT
        kind,
        processCd,
        lineCd,
        machineNm,
        itemId,
        partType,
        binLocation,
        changedDt,
        oldLimitHours,
        newLimitHours,
        changedBy
    FROM (
        SELECT
            kind = 'COMPONENT',
            processCd = ISNULL(t.PROCESS_CD, ''),
            lineCd = ISNULL(t.LINE_CD, ''),
            machineNm = ISNULL(NULLIF(LTRIM(RTRIM(h.MACHINE_NM)), ''), ISNULL(t.MACHINE_NM, '')),
            itemId = h.PART_ID,
            partType = ISNULL(NULLIF(LTRIM(RTRIM(h.PART_TYPE)), ''), ISNULL(t.PART_TYPE, '')),
            binLocation = '',
            changedDt = CONVERT(varchar(19), DATEADD(MINUTE, @OffsetMin, h.CHANGED_DT), 120),
            oldLimitHours = CAST(h.OLD_LIMIT_HOUR AS FLOAT),
            newLimitHours = CAST(h.NEW_LIMIT_HOUR AS FLOAT),
            changedBy = ISNULL(h.CHANGED_BY, ''),
            sortDt = DATEADD(MINUTE, @OffsetMin, h.CHANGED_DT),
            histId = h.HIST_ID
        FROM dbo.TB_COMPONENTS_LIMIT_HISTORY h
        LEFT JOIN dbo.TB_COMPONENTS_TRACKER t ON t.PART_ID = h.PART_ID
        WHERE DATEADD(MINUTE, @OffsetMin, h.CHANGED_DT) >= @FromDt
          AND DATEADD(MINUTE, @OffsetMin, h.CHANGED_DT) < @ToDt
          AND (@ProcessCd IS NULL OR t.PROCESS_CD = @ProcessCd)
          AND (
                @ProcessCd IS NULL
                OR @ProcessCd <> 'STRANDING'
                OR @LineCd IS NULL
                OR t.LINE_CD = @LineCd
              )

        UNION ALL

        SELECT
            kind = 'ROLLER',
            processCd = ISNULL(b.PROCESS_CD, ''),
            lineCd = ISNULL(b.LINE_CD, ''),
            machineNm = ISNULL(b.MACHINE_NM, ''),
            itemId = h.ROLLER_ID,
            partType = 'ROLLER',
            binLocation = ISNULL(NULLIF(LTRIM(RTRIM(h.BIN_LOCATION_CD)), ''), ISNULL(rt.BIN_LOCATION_CD, '')),
            changedDt = CONVERT(varchar(19), DATEADD(MINUTE, @OffsetMin, h.CHANGED_DT), 120),
            oldLimitHours = CAST(h.OLD_LIMIT_HOUR AS FLOAT),
            newLimitHours = CAST(h.NEW_LIMIT_HOUR AS FLOAT),
            changedBy = ISNULL(h.CHANGED_BY, ''),
            sortDt = DATEADD(MINUTE, @OffsetMin, h.CHANGED_DT),
            histId = h.HIST_ID
        FROM dbo.TB_ROLLER_LIMIT_HISTORY h
        OUTER APPLY (
            SELECT TOP 1 r.BIN_LOCATION_CD
            FROM dbo.TB_ROLLER_TRACKER r
            WHERE r.ROLLER_ID = h.ROLLER_ID
            ORDER BY r.REPLACE_DT DESC, r.ROLLER_SEQ DESC
        ) rt
        LEFT JOIN bins b ON b.BIN_LOCATION_CD = ISNULL(NULLIF(LTRIM(RTRIM(h.BIN_LOCATION_CD)), ''), rt.BIN_LOCATION_CD)
        WHERE DATEADD(MINUTE, @OffsetMin, h.CHANGED_DT) >= @FromDt
          AND DATEADD(MINUTE, @OffsetMin, h.CHANGED_DT) < @ToDt
          AND (
                @ProcessCd IS NULL
                OR (
                    b.BIN_LOCATION_CD IS NOT NULL
                    AND b.PROCESS_ID = @ProcessId
                    AND (
                        @ProcessCd <> 'STRANDING'
                        OR @LineCd IS NULL
                        OR (@LineCd = 'BUNCHER' AND b.IS_BUNCHER = 1)
                        OR (@LineCd = 'TUBULAR' AND b.IS_BUNCHER = 0)
                    )
                )
              )
    ) x
    ORDER BY sortDt DESC, histId DESC;
END;
GO
