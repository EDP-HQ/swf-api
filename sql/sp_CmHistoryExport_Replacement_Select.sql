/*
    Dismantled component and roller rows whose removal date falls in [@DateFrom, @DateTo].
    Dates are returned as plant-local 'YYYY-MM-DD HH:mm:ss' strings.

    Status REPLACED when a successor was installed on the same slot at dismantle time.
    Gearbox installs store REPLACE_DT as midnight, so the successor is matched on gearbox mount time.
*/

USE SFC_WR_DB;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_CmHistoryExport_Replacement_Select
    @DateFrom   DATE,
    @DateTo     DATE,
    @ProcessCd  VARCHAR(20) = NULL,
    @LineCd     VARCHAR(20) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    SET @ProcessCd = UPPER(NULLIF(LTRIM(RTRIM(@ProcessCd)), ''));
    SET @LineCd = UPPER(NULLIF(LTRIM(RTRIM(@LineCd)), ''));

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
        installedDt,
        removedDt,
        runtimeHours,
        limitHours,
        status
    FROM (
        SELECT
            kind = 'COMPONENT',
            processCd = ISNULL(t.PROCESS_CD, ''),
            lineCd = ISNULL(t.LINE_CD, ''),
            machineNm = ISNULL(t.MACHINE_NM, ''),
            itemId = t.PART_ID,
            partType = ISNULL(t.PART_TYPE, ''),
            binLocation = '',
            installedDt = CONVERT(varchar(19), t.REPLACE_DT, 120),
            removedDt = CONVERT(varchar(19), t.DISMANTLE_DT, 120),
            runtimeHours = CAST(ISNULL(t.RUNTIME_SEC, 0) AS FLOAT) / 3600.0,
            limitHours = CAST(t.RUNTIME_LIMIT_HOUR AS FLOAT),
            status = CASE
                WHEN EXISTS (
                    SELECT 1
                    FROM dbo.TB_COMPONENTS_TRACKER n
                    WHERE n.MACHINE_NM = t.MACHINE_NM
                      AND UPPER(LTRIM(RTRIM(n.PART_TYPE))) = UPPER(LTRIM(RTRIM(t.PART_TYPE)))
                      AND ISNULL(n.PROCESS_CD, '') = ISNULL(t.PROCESS_CD, '')
                      AND ISNULL(n.LINE_CD, '') = ISNULL(t.LINE_CD, '')
                      AND n.PART_ID <> t.PART_ID
                      AND (
                            ABS(DATEDIFF(SECOND, n.REPLACE_DT, t.DISMANTLE_DT)) <= 5
                            OR (
                                UPPER(LTRIM(RTRIM(t.PART_TYPE))) = 'GEARBOX'
                                AND EXISTS (
                                    SELECT 1
                                    FROM dbo.TB_CM_GEARBOX_HISTORY gh
                                    WHERE gh.MACHINE_NM = t.MACHINE_NM
                                      AND (gh.GEARBOX_ID = n.PART_ID OR gh.PART_ID = n.PART_ID)
                                      AND ABS(DATEDIFF(SECOND, gh.MOUNT_DT, t.DISMANTLE_DT)) <= 5
                                )
                            )
                          )
                ) THEN 'REPLACED'
                ELSE 'REMOVED'
            END,
            sortDt = t.DISMANTLE_DT
        FROM dbo.TB_COMPONENTS_TRACKER t
        WHERE t.[USE] = 'N'
          AND t.DISMANTLE_DT IS NOT NULL
          AND t.DISMANTLE_DT >= @FromDt
          AND t.DISMANTLE_DT < @ToDt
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
            itemId = t.ROLLER_ID,
            partType = 'ROLLER',
            binLocation = ISNULL(t.BIN_LOCATION_CD, ''),
            installedDt = CONVERT(varchar(19), t.REPLACE_DT, 120),
            removedDt = CONVERT(varchar(19), t.DISMANTLE_DT, 120),
            runtimeHours = CAST(ISNULL(t.RUNTIME_SEC, 0) AS FLOAT) / 3600.0,
            limitHours = CAST(t.RUNTIME_LIMIT_HOUR AS FLOAT),
            status = CASE
                WHEN EXISTS (
                    SELECT 1
                    FROM dbo.TB_ROLLER_TRACKER n
                    WHERE n.BIN_LOCATION_CD = t.BIN_LOCATION_CD
                      AND n.ROLLER_ID <> t.ROLLER_ID
                      AND ABS(DATEDIFF(SECOND, n.REPLACE_DT, t.DISMANTLE_DT)) <= 5
                ) THEN 'REPLACED'
                ELSE 'REMOVED'
            END,
            sortDt = t.DISMANTLE_DT
        FROM dbo.TB_ROLLER_TRACKER t
        LEFT JOIN bins b ON b.BIN_LOCATION_CD = t.BIN_LOCATION_CD
        WHERE t.END_YN = 'Y'
          AND t.DISMANTLE_DT IS NOT NULL
          AND t.DISMANTLE_DT >= @FromDt
          AND t.DISMANTLE_DT < @ToDt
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
    ORDER BY sortDt DESC, kind, itemId;
END;
GO
