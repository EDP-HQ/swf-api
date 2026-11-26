/*

    Permanently remove a hidden machine from the registry (TB_CM_MACHINE).

    Use after Hide — not for visible board machines.



    EXEC dbo.sp_CmMachine_Delete

        @Company = 'KSB', @Factory = 'F002',

        @ProcessCd = 'STRANDING', @LineCd = 'BUNCHER',

        @MachineNm = '8X6F-2'

*/



USE SFC_WR_DB;

GO



SET ANSI_NULLS ON;

GO

SET QUOTED_IDENTIFIER ON;

GO



CREATE OR ALTER PROCEDURE dbo.sp_CmMachine_Delete

    @Company    VARCHAR(10),

    @Factory    VARCHAR(20),

    @ProcessCd  VARCHAR(20),

    @LineCd     VARCHAR(20) = NULL,

    @MachineNm  NVARCHAR(100)

AS

BEGIN

    SET NOCOUNT ON;

    SET XACT_ABORT ON;



    SET @Company = NULLIF(LTRIM(RTRIM(@Company)), '');

    SET @Factory = NULLIF(LTRIM(RTRIM(@Factory)), '');

    SET @ProcessCd = UPPER(NULLIF(LTRIM(RTRIM(@ProcessCd)), ''));

    SET @LineCd = UPPER(NULLIF(LTRIM(RTRIM(@LineCd)), ''));

    SET @MachineNm = NULLIF(LTRIM(RTRIM(@MachineNm)), '');



    IF @Company IS NULL OR @Factory IS NULL OR @ProcessCd IS NULL OR @MachineNm IS NULL

    BEGIN

        RAISERROR(N'Company, Factory, ProcessCd and MachineNm are required.', 16, 1);

        RETURN;

    END;



    IF @ProcessCd = 'STRANDING'

    BEGIN

        IF @LineCd IS NULL OR @LineCd NOT IN ('BUNCHER', 'TUBULAR')

        BEGIN

            RAISERROR(N'STRANDING requires LineCd BUNCHER or TUBULAR.', 16, 1);

            RETURN;

        END;

    END

    ELSE

        SET @LineCd = NULL;



    IF NOT EXISTS (

        SELECT 1

        FROM dbo.TB_CM_MACHINE

        WHERE COMPANY = @Company

          AND FACTORY = @Factory

          AND PROCESS_CD = @ProcessCd

          AND MACHINE_NM = @MachineNm

          AND (

                (@LineCd IS NULL AND LINE_CD IS NULL)

                OR LINE_CD = @LineCd

              )

    )

    BEGIN

        RAISERROR(N'Machine not found in registry for this process/line.', 16, 1);

        RETURN;

    END;



    IF EXISTS (

        SELECT 1

        FROM dbo.TB_CM_MACHINE

        WHERE COMPANY = @Company

          AND FACTORY = @Factory

          AND PROCESS_CD = @ProcessCd

          AND MACHINE_NM = @MachineNm

          AND ISNULL(LINE_YN, 'N') = 'Y'

          AND (

                (@LineCd IS NULL AND LINE_CD IS NULL)

                OR LINE_CD = @LineCd

              )

    )

    BEGIN

        RAISERROR(N'The shared line card cannot be deleted.', 16, 1);

        RETURN;

    END;



    IF EXISTS (

        SELECT 1

        FROM dbo.TB_CM_MACHINE

        WHERE COMPANY = @Company

          AND FACTORY = @Factory

          AND PROCESS_CD = @ProcessCd

          AND MACHINE_NM = @MachineNm

          AND USE_YN = 'Y'

          AND (

                (@LineCd IS NULL AND LINE_CD IS NULL)

                OR LINE_CD = @LineCd

              )

    )

    BEGIN

        RAISERROR(N'Machine is still visible on the board. Hide it first, then delete from Removed list.', 16, 1);

        RETURN;

    END;



    IF EXISTS (

        SELECT 1

        FROM dbo.TB_COMPONENTS_TRACKER

        WHERE MACHINE_NM = @MachineNm

          AND [USE] = 'Y'

          AND ISNULL(PROCESS_CD, N'') = ISNULL(@ProcessCd, N'')

          AND (

                @LineCd IS NULL

                OR ISNULL(LINE_CD, N'') = @LineCd

              )

    )

    BEGIN

        RAISERROR(N'Remove all active components from this machine before deleting the registry row.', 16, 1);

        RETURN;

    END;



    IF OBJECT_ID(N'dbo.TB_CM_GEARBOX_ASSET', N'U') IS NOT NULL

       AND EXISTS (

            SELECT 1

            FROM dbo.TB_CM_GEARBOX_ASSET

            WHERE CURRENT_MACHINE_NM = @MachineNm

              AND STATUS = 'IN_USE'

              AND ISNULL(PROCESS_CD, N'') = ISNULL(@ProcessCd, N'')

              AND (

                    @LineCd IS NULL

                    OR ISNULL(LINE_CD, N'') = @LineCd

                  )

       )

    BEGIN

        RAISERROR(N'A gearbox is still mounted on this machine. Swap or remove it first.', 16, 1);

        RETURN;

    END;



    BEGIN TRAN;



    DELETE FROM dbo.TB_CM_MACHINE

    WHERE COMPANY = @Company

      AND FACTORY = @Factory

      AND PROCESS_CD = @ProcessCd

      AND MACHINE_NM = @MachineNm

      AND (

            (@LineCd IS NULL AND LINE_CD IS NULL)

            OR LINE_CD = @LineCd

          );



    IF @@ROWCOUNT = 0

    BEGIN

        ROLLBACK TRAN;

        RAISERROR(N'Delete failed — machine not found.', 16, 1);

        RETURN;

    END;



    COMMIT TRAN;

END;

GO


