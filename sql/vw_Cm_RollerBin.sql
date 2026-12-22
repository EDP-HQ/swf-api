/*
    Bin → machine / process / line, one row per bin.
    Same Buncher rule as sp_RollerTracker_SelectRoller (description starts with "BUN ").
    Requires fn_Cm_ProcessHelpers.sql.
*/

USE SFC_WR_DB;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER VIEW dbo.vw_Cm_RollerBin
AS
SELECT
    b.BIN_LOCATION_CD,
    MACHINE_NM = dbo.fn_Cm_MachineNameFromBinDesc(b.BIN_LOCATION_DESC),
    b.PROCESS_CD,
    LINE_CD = CASE
        WHEN b.PROCESS_CD <> 'STRANDING' THEN NULL
        WHEN UPPER(LTRIM(b.BIN_LOCATION_DESC)) LIKE N'BUN %' THEN 'BUNCHER'
        ELSE 'TUBULAR' END
FROM (
    SELECT
        m.BIN_LOCATION_CD,
        m.BIN_LOCATION_DESC,
        p.PROCESS_CD,
        RN = ROW_NUMBER() OVER (PARTITION BY m.BIN_LOCATION_CD ORDER BY m.BIN_LOCATION_DESC)
    FROM dbo.TB_CD_BIN_LOCATION m
    INNER JOIN (VALUES
        ('INLINE'), ('DRAWING'), ('STRANDING'), ('CLOSING'), ('REWINDER')
    ) p (PROCESS_CD) ON m.PROCESS_ID = dbo.fn_Cm_ProcessIdFromCd(p.PROCESS_CD)
    WHERE m.BIN_LOCATION_TP = N'Pay-off'
) b
WHERE b.RN = 1;
GO
