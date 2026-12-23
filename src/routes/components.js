/**
 * Parts Monitoring — fixed components (gearbox, skipper SF/SB).
 * Public URL prefix: /components (mounted in app.js)
 *
 * Default paths use localdb. Parallel paths under /components/sfcwr/* use sfcwrdb.
 */
const express = require('express');
const localdbConfig = require('../config/localdb');
const sfcwrdbConfig = require('../config/sfcwrdb');
const database = require('../db/database');
const sql = database.sql;
const historyExport = require('../services/historyExport');

const router = express.Router();

const PART_KEY_TO_SEQ = {
  gearbox: 1,
  skipperFront: 2,
  skipperBack: 3,
  skipper_bearing_sf: 2,
  skipper_bearing_sb: 3
};

const PART_KEY_TO_TYPE = {
  gearbox: 'GEARBOX',
  skipperFront: 'SF',
  skipperBack: 'SB',
  skipper_bearing_sf: 'SF',
  skipper_bearing_sb: 'SB'
};

function historyHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const q = req.query || {};
      const machineNm = String(
        q.machineNm ?? q.machine ?? q.MACHINE_NM ?? q.machine_nm ?? ''
      ).trim();
      const partType = String(q.partType ?? q.PART_TYPE ?? q.part_type ?? '').trim();
      const partIdRaw = q.partId ?? q.PART_ID ?? q.part_id;
      const partId =
        partIdRaw != null && String(partIdRaw).trim() !== '' ? String(partIdRaw).trim() : null;

      if (!partId && (!machineNm || !partType)) {
        return res.status(400).json({
          error: 'Provide partId, or both machineNm and partType',
          example: '/components/sfcwr/history?machineNm=8X12HSP-1&partType=Water%20Inlet%20Strainer'
        });
      }

      // Prefer PartId so long custom PART_TYPE values are resolved from the row (not truncated).
      // PartType must match Insert (NVARCHAR(100)) — custom names exceed VARCHAR(20).
      const rows = await database.executeStoredProcedure(null, dbConfig, 'sp_Components_History', [
        { name: 'PartId', type: sql.VarChar(20), value: partId },
        { name: 'MachineNm', type: sql.NVarChar(100), value: machineNm || null },
        {
          name: 'PartType',
          type: sql.NVarChar(100),
          value: partId ? null : partType || null
        }
      ]);

      res.json(Array.isArray(rows) ? rows : []);
    } catch (error) {
      console.error(`components/history${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Internal Server Error',
          detail: error?.message || String(error)
        });
      }
    }
  };
}

function limitHistoryHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const q = req.query || {};
      const machineNm = String(
        q.machineNm ?? q.machine ?? q.MACHINE_NM ?? q.machine_nm ?? ''
      ).trim();
      const partType = String(q.partType ?? q.PART_TYPE ?? q.part_type ?? '').trim();
      const partIdRaw = q.partId ?? q.PART_ID ?? q.part_id;
      const partId =
        partIdRaw != null && String(partIdRaw).trim() !== '' ? String(partIdRaw).trim() : null;

      if (!partId && !machineNm) {
        return res.status(400).json({
          error: 'Provide partId or machineNm',
          example: '/components/sfcwr/limithistory?partId=FP202600001'
        });
      }

      const rows = await database.executeStoredProcedure(
        null,
        dbConfig,
        'sp_Components_LimitHistory_Select',
        [
          { name: 'PartId', type: sql.VarChar(20), value: partId },
          { name: 'MachineNm', type: sql.NVarChar(100), value: machineNm || null },
          { name: 'PartType', type: sql.NVarChar(100), value: partType || null }
        ]
      );

      res.json(Array.isArray(rows) ? rows : []);
    } catch (error) {
      console.error(`components/limithistory${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Internal Server Error',
          detail: error?.message || String(error)
        });
      }
    }
  };
}

function selectHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const q = req.query || {};
      const company = q.company ?? q.Company ?? q.COMPANY ?? null;
      const factory = q.factory ?? q.Factory ?? q.FACTORY ?? null;
      const machineNm = q.machine_nm ?? q.machineNm ?? q.MachineNm ?? q.MACHINE_NM ?? null;
      const processCd = q.process_cd ?? q.processCd ?? q.ProcessCd ?? null;
      const lineCd = q.line_cd ?? q.lineCd ?? q.LineCd ?? null;
      const process = processCd ? String(processCd).toUpperCase() : null;
      const line = lineCd ? String(lineCd).toUpperCase() : null;

      if (process === 'STRANDING' && !line) {
        return res.status(400).json({ error: 'line_cd is required for STRANDING (BUNCHER or TUBULAR)' });
      }

      const parameters = [
        { name: 'Company', value: company || null },
        { name: 'Factory', value: factory || null },
        { name: 'MachineNm', value: machineNm || null },
        { name: 'ProcessCd', value: process, type: sql.VarChar(20) },
        { name: 'LineCd', value: line, type: sql.VarChar(20) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_Components_Select', parameters);
    } catch (error) {
      console.error(`components/select${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  };
}

function updateRuntimeHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const partId = params.PartId ?? params.PartID ?? params.partId ?? null;
      const machineNm = params.MachineNm ?? params.MachineName ?? params.machineNm ?? null;
      let partSeq = params.PartSeq ?? params.partSeq ?? null;
      const partKey = params.PartKey ?? params.partKey ?? null;
      const runtimeSec = params.RuntimeSec ?? params.runtimeSec ?? params.RUNTIME_SEC ?? null;

      if (partSeq == null && partKey != null) {
        partSeq = PART_KEY_TO_SEQ[partKey] ?? null;
      }

      if (runtimeSec == null || Number(runtimeSec) < 0) {
        return res.status(400).json({ error: 'RuntimeSec is required and must be >= 0' });
      }

      if (!partId && (!machineNm || partSeq == null)) {
        return res.status(400).json({
          error: 'PartId or both MachineName and PartKey/PartSeq are required'
        });
      }

      const parameters = [
        { name: 'PartId', value: partId || null },
        { name: 'MachineNm', value: machineNm || null },
        { name: 'PartSeq', value: partSeq, type: sql.Int },
        { name: 'RuntimeSec', value: runtimeSec, type: sql.BigInt }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_Components_UpdateRuntime', parameters);
    } catch (error) {
      console.error(`components/updateruntime${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  };
}

function updateRuntimeLimitHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const partId = params.PartId ?? params.PartID ?? params.partId ?? null;
      const machineNm = params.MachineNm ?? params.MachineName ?? params.machineNm ?? null;
      let partSeq = params.PartSeq ?? params.partSeq ?? null;
      const partKey = params.PartKey ?? params.partKey ?? null;
      const runtimeLimit =
        params.RuntimeLimit ?? params.RuntimeLimitHour ?? params.runtimeLimit ?? null;

      if (partSeq == null && partKey != null) {
        partSeq = PART_KEY_TO_SEQ[partKey] ?? null;
      }

      if (runtimeLimit == null || Number(runtimeLimit) <= 0) {
        return res.status(400).json({ error: 'RuntimeLimit is required and must be > 0' });
      }

      if (!partId && (!machineNm || partSeq == null)) {
        return res.status(400).json({
          error: 'PartId or both MachineName and PartKey/PartSeq are required'
        });
      }

      const parameters = [
        { name: 'PartId', value: partId || null },
        { name: 'MachineNm', value: machineNm || null },
        { name: 'PartSeq', value: partSeq, type: sql.Int },
        { name: 'RuntimeLimitHour', value: runtimeLimit, type: sql.Decimal(12, 2) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_Components_UpdateRuntimeLimit', parameters);
    } catch (error) {
      console.error(`components/updateruntimelimit${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  };
}

function updateDetailsHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const partId = params.PartId ?? params.PartID ?? params.partId ?? null;
      const machineNm = params.MachineNm ?? params.MachineName ?? params.machineNm ?? null;
      let partSeq = params.PartSeq ?? params.partSeq ?? null;
      const partKey = params.PartKey ?? params.partKey ?? null;
      const partDetails = params.PartDetails ?? params.partDetails ?? params.PART_DETAILS ?? null;

      if (partSeq == null && partKey != null) {
        partSeq = PART_KEY_TO_SEQ[partKey] ?? null;
      }

      if (!partId && (!machineNm || partSeq == null)) {
        return res.status(400).json({
          error: 'PartId or both MachineName and PartKey/PartSeq are required'
        });
      }

      const parameters = [
        { name: 'PartId', value: partId || null, type: sql.VarChar(20) },
        { name: 'MachineNm', value: machineNm || null, type: sql.NVarChar(100) },
        { name: 'PartSeq', value: partSeq, type: sql.Int },
        {
          name: 'PartDetails',
          value: partDetails != null && String(partDetails).trim() !== '' ? String(partDetails).trim() : null,
          type: sql.NVarChar(500)
        }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_Components_UpdateDetails', parameters);
    } catch (error) {
      console.error(`components/updatedetails${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  };
}

function replaceHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const partId = params.PartId ?? params.PartID ?? params.partId ?? null;
      const machineNm = params.MachineNm ?? params.MachineName ?? params.machineNm ?? null;
      let partSeq = params.PartSeq ?? params.partSeq ?? null;
      const partKey = params.PartKey ?? params.partKey ?? null;
      const partType = params.PartType ?? params.partType ?? null;
      const runtimeLimit = params.RuntimeLimit ?? params.RuntimeLimitHour ?? params.runtimeLimit ?? null;
      const newGearboxId = params.NewGearboxId ?? params.newGearboxId ?? params.GearboxId ?? null;
      const processCd = params.ProcessCd ?? params.processCd ?? params.process_cd ?? 'STRANDING';
      const lineCd = params.LineCd ?? params.lineCd ?? params.line_cd ?? null;

      if (partSeq == null && partKey != null) {
        partSeq = PART_KEY_TO_SEQ[partKey] ?? null;
      }

      const looksLikeGearbox =
        String(partKey || '').toLowerCase() === 'gearbox' ||
        String(partType || '').toUpperCase() === 'GEARBOX';

      // Gearbox pool: prefer explicit swap; never hit sp_Components_Replace
      if (newGearboxId && machineNm) {
        const parameters = [
          { name: 'Company', value: String(params.Company ?? params.company ?? 'KSB'), type: sql.VarChar(10) },
          { name: 'Factory', value: String(params.Factory ?? params.factory ?? 'F002'), type: sql.VarChar(20) },
          { name: 'MachineNm', value: String(machineNm), type: sql.NVarChar(100) },
          { name: 'NewGearboxId', value: String(newGearboxId).toUpperCase(), type: sql.VarChar(20) },
          { name: 'ProcessCd', value: String(processCd).toUpperCase(), type: sql.VarChar(20) },
          { name: 'LineCd', value: lineCd ? String(lineCd).toUpperCase() : null, type: sql.VarChar(20) },
          {
            name: 'RuntimeLimitHour',
            value: runtimeLimit == null ? null : runtimeLimit,
            type: sql.Decimal(12, 2)
          },
          { name: 'RemovedStatus', value: 'REPAIR', type: sql.VarChar(10) }
        ];
        await database.executeStoredProcedure(res, dbConfig, 'sp_CmGearbox_Swap', parameters);
        return;
      }

      if (looksLikeGearbox) {
        return res.status(400).json({
          error:
            'Gearbox uses the pool swap API. POST /components/sfcwr/gearbox/swap with MachineName and NewGearboxId (spare).'
        });
      }

      if (!partId && (!machineNm || partSeq == null)) {
        return res.status(400).json({
          error: 'PartId or both MachineName and PartKey/PartSeq are required'
        });
      }

      const parameters = [
        { name: 'PartId', value: partId || null },
        { name: 'MachineNm', value: machineNm || null },
        { name: 'PartSeq', value: partSeq, type: sql.Int },
        {
          name: 'RuntimeLimitHour',
          value: runtimeLimit == null ? null : runtimeLimit,
          type: sql.Decimal(12, 2)
        }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_Components_Replace', parameters);
    } catch (error) {
      console.error(`components/replace${logTag ? ` (${logTag})` : ''}:`, error);
      const detail = error?.message || String(error);
      if (!res.headersSent) {
        if (detail.includes('pool swap API') || detail.includes('sp_CmGearbox_Swap')) {
          res.status(400).json({
            error:
              'Gearbox uses the pool swap API. POST /components/sfcwr/gearbox/swap with MachineName and NewGearboxId (spare).',
            detail
          });
          return;
        }
        res.status(500).json({ error: 'Internal Server Error', detail });
      }
    }
  };
}

function removeHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const partId = params.PartId ?? params.PART_ID ?? params.partId ?? null;
      const machineNm = params.MachineNm ?? params.MachineName ?? params.machineNm ?? null;
      let partSeq = params.PartSeq ?? params.partSeq ?? null;
      const partKey = params.PartKey ?? params.partKey ?? null;

      if (partSeq == null && partKey != null) {
        partSeq = PART_KEY_TO_SEQ[partKey] ?? null;
      }

      if (!partId && (!machineNm || partSeq == null)) {
        return res.status(400).json({
          error: 'PartId or both MachineName and PartKey/PartSeq are required'
        });
      }

      const parameters = [
        { name: 'PartId', value: partId || null },
        { name: 'MachineNm', value: machineNm || null },
        { name: 'PartSeq', value: partSeq, type: sql.Int }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_Components_Remove', parameters);
    } catch (error) {
      console.error(`components/remove${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Stored procedure failed: sp_Components_Remove',
          detail: error?.message || String(error)
        });
      }
    }
  };
}

function insertHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const company = params.Company ?? params.company ?? 'KSB';
      const factory = params.Factory ?? params.factory ?? 'F002';
      const machineNm = params.MachineNm ?? params.MachineName ?? params.machineNm ?? null;
      const partKey = params.PartKey ?? params.partKey ?? null;
      let partType = params.PartType ?? params.partType ?? null;
      const partDetails = params.PartDetails ?? params.partDetails ?? params.PART_DETAILS ?? null;
      const runtimeLimit =
        params.RuntimeLimit ?? params.RuntimeLimitHour ?? params.runtimeLimit ?? null;

      if (!partType && partKey != null) {
        partType = PART_KEY_TO_TYPE[partKey] ?? null;
      }

      const processCd = params.ProcessCd ?? params.processCd ?? params.process_cd ?? null;
      const lineCd = params.LineCd ?? params.lineCd ?? params.line_cd ?? null;

      if (!machineNm) {
        return res.status(400).json({ error: 'MachineName is required' });
      }

      if (!partType) {
        return res.status(400).json({ error: 'PartType or PartKey is required' });
      }

      if (runtimeLimit == null || Number(runtimeLimit) <= 0) {
        return res.status(400).json({ error: 'RuntimeLimit is required and must be > 0' });
      }

      const parameters = [
        { name: 'Company', value: company },
        { name: 'Factory', value: factory },
        { name: 'MachineNm', value: machineNm },
        { name: 'PartType', value: String(partType).trim(), type: sql.NVarChar(100) },
        { name: 'RuntimeLimitHour', value: runtimeLimit, type: sql.Decimal(12, 2) },
        {
          name: 'ProcessCd',
          value: processCd ? String(processCd).toUpperCase() : 'STRANDING',
          type: sql.VarChar(20)
        },
        {
          name: 'LineCd',
          value: lineCd ? String(lineCd).toUpperCase() : null,
          type: sql.VarChar(20)
        },
        {
          name: 'PartDetails',
          value: partDetails != null && String(partDetails).trim() !== '' ? String(partDetails).trim() : null,
          type: sql.NVarChar(500)
        }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_Components_Insert', parameters);
    } catch (error) {
      console.error(`components/insert${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  };
}

function machinesSelectHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const q = req.query || {};
      const processCd = (q.process_cd ?? q.processCd ?? q.ProcessCd ?? null)
        ? String(q.process_cd ?? q.processCd ?? q.ProcessCd).trim().toUpperCase()
        : null;
      const lineCd = (q.line_cd ?? q.lineCd ?? q.LineCd ?? null)
        ? String(q.line_cd ?? q.lineCd ?? q.LineCd).trim().toUpperCase()
        : null;
      const useYn = q.use_yn ?? q.useYn ?? q.UseYn ?? 'Y';
      const includeHidden =
        q.include_hidden === '1' ||
        q.includeHidden === '1' ||
        q.include_hidden === 'true' ||
        q.includeHidden === true;

      if (processCd === 'STRANDING' && !lineCd) {
        return res.status(400).json({ error: 'line_cd is required for STRANDING (BUNCHER or TUBULAR)' });
      }

      const parameters = [
        { name: 'ProcessCd', value: processCd || null, type: sql.VarChar(20) },
        { name: 'LineCd', value: lineCd || null, type: sql.VarChar(20) },
        { name: 'UseYn', value: includeHidden ? null : useYn || 'Y', type: sql.Char(1) },
        { name: 'IncludeHidden', value: includeHidden ? 1 : 0, type: sql.Bit }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_CmMachine_Select', parameters);
    } catch (error) {
      console.error(`components/machines${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  };
}

function machinesSetVisibleHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const company = params.Company ?? params.company ?? 'KSB';
      const factory = params.Factory ?? params.factory ?? 'F002';
      const processCd = params.ProcessCd ?? params.processCd ?? params.process_cd ?? null;
      const lineCd = params.LineCd ?? params.lineCd ?? params.line_cd ?? null;
      const machineNm = params.MachineNm ?? params.MachineName ?? params.machineNm ?? null;
      const visibleYn = params.VisibleYn ?? params.visibleYn ?? params.visible_yn ?? null;

      if (!processCd || !machineNm || !visibleYn) {
        return res.status(400).json({ error: 'ProcessCd, MachineName and VisibleYn are required' });
      }

      const parameters = [
        { name: 'Company', value: String(company), type: sql.VarChar(10) },
        { name: 'Factory', value: String(factory), type: sql.VarChar(20) },
        { name: 'ProcessCd', value: String(processCd).toUpperCase(), type: sql.VarChar(20) },
        { name: 'LineCd', value: lineCd ? String(lineCd).toUpperCase() : null, type: sql.VarChar(20) },
        { name: 'MachineNm', value: String(machineNm), type: sql.NVarChar(100) },
        { name: 'VisibleYn', value: String(visibleYn).toUpperCase(), type: sql.Char(1) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_CmMachine_SetVisible', parameters);
    } catch (error) {
      console.error(`components/machines/visible${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Stored procedure failed: sp_CmMachine_SetVisible',
          detail: error?.message || String(error)
        });
      }
    }
  };
}

function machinesDeleteHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const company = params.Company ?? params.company ?? 'KSB';
      const factory = params.Factory ?? params.factory ?? 'F002';
      const processCd = params.ProcessCd ?? params.processCd ?? params.process_cd ?? null;
      const lineCd = params.LineCd ?? params.lineCd ?? params.line_cd ?? null;
      const machineNm = params.MachineNm ?? params.MachineName ?? params.machineNm ?? null;

      if (!processCd || !machineNm) {
        return res.status(400).json({ error: 'ProcessCd and MachineName are required' });
      }

      const parameters = [
        { name: 'Company', value: String(company), type: sql.VarChar(10) },
        { name: 'Factory', value: String(factory), type: sql.VarChar(20) },
        { name: 'ProcessCd', value: String(processCd).toUpperCase(), type: sql.VarChar(20) },
        { name: 'LineCd', value: lineCd ? String(lineCd).toUpperCase() : null, type: sql.VarChar(20) },
        { name: 'MachineNm', value: String(machineNm), type: sql.NVarChar(100) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_CmMachine_Delete', parameters);
    } catch (error) {
      console.error(`components/machines/delete${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Stored procedure failed: sp_CmMachine_Delete',
          detail: error?.message || String(error)
        });
      }
    }
  };
}

function machinesRenameHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const company = params.Company ?? params.company ?? 'KSB';
      const factory = params.Factory ?? params.factory ?? 'F002';
      const processCd = params.ProcessCd ?? params.processCd ?? params.process_cd ?? null;
      const lineCd = params.LineCd ?? params.lineCd ?? params.line_cd ?? null;
      const oldMachineNm =
        params.OldMachineNm ?? params.OldMachineName ?? params.oldMachineNm ?? params.old_machine_nm ?? null;
      const newMachineNm =
        params.NewMachineNm ?? params.NewMachineName ?? params.newMachineNm ?? params.new_machine_nm ?? null;
      const machineCd = params.MachineCd ?? params.machineCd ?? params.machine_cd ?? null;

      if (!processCd) {
        return res.status(400).json({ error: 'ProcessCd is required' });
      }
      if (!oldMachineNm || !newMachineNm) {
        return res.status(400).json({ error: 'OldMachineName and NewMachineName are required' });
      }

      const parameters = [
        { name: 'Company', value: String(company), type: sql.VarChar(10) },
        { name: 'Factory', value: String(factory), type: sql.VarChar(20) },
        { name: 'ProcessCd', value: String(processCd).toUpperCase(), type: sql.VarChar(20) },
        { name: 'LineCd', value: lineCd ? String(lineCd).toUpperCase() : null, type: sql.VarChar(20) },
        { name: 'OldMachineNm', value: String(oldMachineNm), type: sql.NVarChar(100) },
        { name: 'NewMachineNm', value: String(newMachineNm), type: sql.NVarChar(100) },
        { name: 'MachineCd', value: machineCd != null ? String(machineCd) : null, type: sql.NVarChar(50) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_CmMachine_Rename', parameters);
    } catch (error) {
      console.error(`components/machines/rename${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Stored procedure failed: sp_CmMachine_Rename',
          detail: error?.message || String(error)
        });
      }
    }
  };
}

function machinesInsertHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const company = params.Company ?? params.company ?? 'KSB';
      const factory = params.Factory ?? params.factory ?? 'F002';
      const processCd = params.ProcessCd ?? params.processCd ?? params.process_cd ?? null;
      const lineCd = params.LineCd ?? params.lineCd ?? params.line_cd ?? null;
      const machineNm = params.MachineNm ?? params.MachineName ?? params.machineNm ?? null;
      const machineCd = params.MachineCd ?? params.machineCd ?? params.machine_cd ?? null;

      if (!processCd) {
        return res.status(400).json({ error: 'ProcessCd is required' });
      }
      if (!machineNm) {
        return res.status(400).json({ error: 'MachineName is required' });
      }

      const parameters = [
        { name: 'Company', value: String(company), type: sql.VarChar(10) },
        { name: 'Factory', value: String(factory), type: sql.VarChar(20) },
        { name: 'ProcessCd', value: String(processCd), type: sql.VarChar(20) },
        { name: 'LineCd', value: lineCd ? String(lineCd) : null, type: sql.VarChar(20) },
        { name: 'MachineNm', value: String(machineNm), type: sql.NVarChar(100) },
        { name: 'MachineCd', value: machineCd ? String(machineCd) : null, type: sql.NVarChar(50) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_CmMachine_Insert', parameters);
    } catch (error) {
      console.error(`components/machines/insert${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Stored procedure failed: sp_CmMachine_Insert',
          detail: error?.message || String(error)
        });
      }
    }
  };
}

function gearboxSelectHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const q = req.query || {};
      const processCd = (q.process_cd ?? q.processCd ?? q.ProcessCd ?? null)
        ? String(q.process_cd ?? q.processCd ?? q.ProcessCd).trim().toUpperCase()
        : null;
      const lineCd = (q.line_cd ?? q.lineCd ?? q.LineCd ?? null)
        ? String(q.line_cd ?? q.lineCd ?? q.LineCd).trim().toUpperCase()
        : null;
      const status = (q.status ?? q.Status ?? null)
        ? String(q.status ?? q.Status).trim().toUpperCase()
        : null;

      if (!processCd) {
        return res.status(400).json({ error: 'process_cd is required' });
      }
      if (processCd === 'STRANDING' && !lineCd) {
        return res.status(400).json({ error: 'line_cd is required for STRANDING' });
      }

      const parameters = [
        { name: 'ProcessCd', value: processCd, type: sql.VarChar(20) },
        { name: 'LineCd', value: lineCd || null, type: sql.VarChar(20) },
        { name: 'Status', value: status || null, type: sql.VarChar(10) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_CmGearbox_Select', parameters);
    } catch (error) {
      console.error(`components/gearbox${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  };
}

function gearboxSwapHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const company = params.Company ?? params.company ?? 'KSB';
      const factory = params.Factory ?? params.factory ?? 'F002';
      const machineNm = params.MachineNm ?? params.MachineName ?? params.machineNm ?? null;
      const newGearboxId = params.NewGearboxId ?? params.newGearboxId ?? params.GearboxId ?? null;
      const processCd = params.ProcessCd ?? params.processCd ?? params.process_cd ?? 'STRANDING';
      const lineCd = params.LineCd ?? params.lineCd ?? params.line_cd ?? null;
      const runtimeLimit = params.RuntimeLimit ?? params.RuntimeLimitHour ?? params.runtimeLimit ?? null;
      const removedStatus = params.RemovedStatus ?? params.removedStatus ?? 'REPAIR';

      if (!machineNm || !newGearboxId) {
        return res.status(400).json({ error: 'MachineName and NewGearboxId are required' });
      }

      const parameters = [
        { name: 'Company', value: String(company), type: sql.VarChar(10) },
        { name: 'Factory', value: String(factory), type: sql.VarChar(20) },
        { name: 'MachineNm', value: String(machineNm), type: sql.NVarChar(100) },
        { name: 'NewGearboxId', value: String(newGearboxId).toUpperCase(), type: sql.VarChar(20) },
        { name: 'ProcessCd', value: String(processCd).toUpperCase(), type: sql.VarChar(20) },
        { name: 'LineCd', value: lineCd ? String(lineCd).toUpperCase() : null, type: sql.VarChar(20) },
        {
          name: 'RuntimeLimitHour',
          value: runtimeLimit == null ? null : runtimeLimit,
          type: sql.Decimal(12, 2)
        },
        { name: 'RemovedStatus', value: String(removedStatus).toUpperCase(), type: sql.VarChar(10) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_CmGearbox_Swap', parameters);
    } catch (error) {
      console.error(`components/gearbox/swap${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Stored procedure failed: sp_CmGearbox_Swap',
          detail: error?.message || String(error)
        });
      }
    }
  };
}

function gearboxInsertHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const company = params.Company ?? params.company ?? 'KSB';
      const factory = params.Factory ?? params.factory ?? 'F002';
      const gearboxId = params.GearboxId ?? params.gearboxId ?? null;
      const gearboxNm = params.GearboxNm ?? params.gearboxNm ?? params.Name ?? params.name ?? null;
      const processCd = params.ProcessCd ?? params.processCd ?? params.process_cd ?? 'STRANDING';
      const lineCd = params.LineCd ?? params.lineCd ?? params.line_cd ?? 'BUNCHER';
      const status = params.Status ?? params.status ?? 'SPARE';

      if (!gearboxId) {
        return res.status(400).json({ error: 'GearboxId is required' });
      }

      const parameters = [
        { name: 'Company', value: String(company), type: sql.VarChar(10) },
        { name: 'Factory', value: String(factory), type: sql.VarChar(20) },
        { name: 'GearboxId', value: String(gearboxId).toUpperCase(), type: sql.VarChar(20) },
        { name: 'GearboxNm', value: gearboxNm != null ? String(gearboxNm) : null, type: sql.NVarChar(100) },
        { name: 'ProcessCd', value: String(processCd).toUpperCase(), type: sql.VarChar(20) },
        { name: 'LineCd', value: lineCd != null ? String(lineCd).toUpperCase() : null, type: sql.VarChar(20) },
        { name: 'Status', value: String(status).toUpperCase(), type: sql.VarChar(10) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_CmGearbox_Insert', parameters);
    } catch (error) {
      console.error(`components/gearbox/insert${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Stored procedure failed: sp_CmGearbox_Insert',
          detail: error?.message || String(error)
        });
      }
    }
  };
}

function gearboxSetStatusHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const company = params.Company ?? params.company ?? 'KSB';
      const factory = params.Factory ?? params.factory ?? 'F002';
      const gearboxId = params.GearboxId ?? params.gearboxId ?? null;
      const status = params.Status ?? params.status ?? null;

      if (!gearboxId || !status) {
        return res.status(400).json({ error: 'GearboxId and Status are required' });
      }

      const parameters = [
        { name: 'Company', value: String(company), type: sql.VarChar(10) },
        { name: 'Factory', value: String(factory), type: sql.VarChar(20) },
        { name: 'GearboxId', value: String(gearboxId).toUpperCase(), type: sql.VarChar(20) },
        { name: 'Status', value: String(status).toUpperCase(), type: sql.VarChar(10) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_CmGearbox_SetStatus', parameters);
    } catch (error) {
      console.error(`components/gearbox/status${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Stored procedure failed: sp_CmGearbox_SetStatus',
          detail: error?.message || String(error)
        });
      }
    }
  };
}

function gearboxUpdateHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const { params = {} } = req.body || {};
      const company = params.Company ?? params.company ?? 'KSB';
      const factory = params.Factory ?? params.factory ?? 'F002';
      const gearboxId = params.GearboxId ?? params.gearboxId ?? null;
      const gearboxNm = params.GearboxNm ?? params.gearboxNm ?? params.Name ?? params.name ?? null;

      if (!gearboxId || !gearboxNm) {
        return res.status(400).json({ error: 'GearboxId and GearboxNm are required' });
      }

      const parameters = [
        { name: 'Company', value: String(company), type: sql.VarChar(10) },
        { name: 'Factory', value: String(factory), type: sql.VarChar(20) },
        { name: 'GearboxId', value: String(gearboxId).toUpperCase(), type: sql.VarChar(20) },
        { name: 'GearboxNm', value: String(gearboxNm), type: sql.NVarChar(100) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_CmGearbox_Update', parameters);
    } catch (error) {
      console.error(`components/gearbox/update${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Stored procedure failed: sp_CmGearbox_Update',
          detail: error?.message || String(error)
        });
      }
    }
  };
}

function gearboxHistoryHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const q = req.query || {};
      const processCd = (q.process_cd ?? q.processCd ?? 'STRANDING')
        ? String(q.process_cd ?? q.processCd ?? 'STRANDING').trim().toUpperCase()
        : 'STRANDING';
      const lineCd = (q.line_cd ?? q.lineCd ?? q.LineCd ?? null)
        ? String(q.line_cd ?? q.lineCd ?? q.LineCd).trim().toUpperCase()
        : null;
      const gearboxId = (q.gearbox_id ?? q.gearboxId ?? q.GearboxId ?? null)
        ? String(q.gearbox_id ?? q.gearboxId ?? q.GearboxId).trim().toUpperCase()
        : null;

      if (processCd === 'STRANDING' && !lineCd) {
        return res.status(400).json({ error: 'line_cd is required for STRANDING' });
      }

      const parameters = [
        { name: 'ProcessCd', value: processCd, type: sql.VarChar(20) },
        { name: 'LineCd', value: lineCd || null, type: sql.VarChar(20) },
        { name: 'GearboxId', value: gearboxId || null, type: sql.VarChar(20) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_CmGearbox_History_Select', parameters);
    } catch (error) {
      console.error(`components/gearbox/history${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  };
}

function runtimeWorkerStatusHandler() {
  return async (req, res) => {
    try {
      const worker = require('../workers/componentRuntimeWorker');
      res.json(worker.getStatus());
    } catch (error) {
      console.error('components/runtime-worker:', error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  };
}

function onoffHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const q = req.query || {};
      const processCd = (q.process_cd ?? q.processCd ?? q.ProcessCd ?? null)
        ? String(q.process_cd ?? q.processCd ?? q.ProcessCd).trim().toUpperCase()
        : null;
      const lineCd = (q.line_cd ?? q.lineCd ?? q.LineCd ?? null)
        ? String(q.line_cd ?? q.lineCd ?? q.LineCd).trim().toUpperCase()
        : null;

      if (processCd === 'STRANDING' && !lineCd) {
        return res.status(400).json({ error: 'line_cd is required for STRANDING (BUNCHER or TUBULAR)' });
      }

      const parameters = [
        { name: 'ProcessCd', value: processCd || null, type: sql.VarChar(20) },
        { name: 'LineCd', value: lineCd || null, type: sql.VarChar(20) }
      ];

      await database.executeStoredProcedure(res, dbConfig, 'sp_Components_Run_ONOFF', parameters);
    } catch (error) {
      console.error(`components/onoff${logTag ? ` (${logTag})` : ''}:`, error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal Server Error' });
      }
    }
  };
}

function historyExportError(res, error, logTag, action) {
  const status = error?.status === 400 ? 400 : 500;
  console.error(`components/history-export${action ? `/${action}` : ''}${logTag ? ` (${logTag})` : ''}:`, error);
  if (!res.headersSent) {
    res.status(status).json({
      error: status === 400 ? error.message : 'Internal Server Error',
      detail: status === 400 ? undefined : error?.message || String(error)
    });
  }
}

function historyExportGetHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const criteria = historyExport.parseCriteria(req.query || {});
      const result = await historyExport.runSearch(dbConfig, criteria);
      res.json(result);
    } catch (error) {
      historyExportError(res, error, logTag, '');
    }
  };
}

function historyExportSearchesGetHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      res.json(await historyExport.listSavedSearches(dbConfig));
    } catch (error) {
      historyExportError(res, error, logTag, 'searches');
    }
  };
}

function historyExportSearchesPostHandler(dbConfig, logTag) {
  return async (req, res) => {
    try {
      const body = req.body || {};
      const criteria = historyExport.parseCriteria(body.params || body);
      const result = await historyExport.runSearch(dbConfig, criteria);
      await historyExport.saveSearch(dbConfig, result);
      res.json(result);
    } catch (error) {
      historyExportError(res, error, logTag, 'searches');
    }
  };
}

router.get('/history-export/searches', historyExportSearchesGetHandler(localdbConfig));
router.get('/history-export', historyExportGetHandler(localdbConfig));
router.post('/history-export/searches', historyExportSearchesPostHandler(localdbConfig));
router.get('/sfcwr/history-export/searches', historyExportSearchesGetHandler(sfcwrdbConfig, 'sfcwr'));
router.get('/sfcwr/history-export', historyExportGetHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/history-export/searches', historyExportSearchesPostHandler(sfcwrdbConfig, 'sfcwr'));

router.get('/select', selectHandler(localdbConfig));
router.get('/history', historyHandler(localdbConfig));
router.get('/limithistory', limitHistoryHandler(localdbConfig));
router.get('/onoff', onoffHandler(localdbConfig));
router.get('/runtime-worker', runtimeWorkerStatusHandler());
router.get('/machines', machinesSelectHandler(localdbConfig));
router.post('/machines', machinesInsertHandler(localdbConfig));
router.post('/machines/visible', machinesSetVisibleHandler(localdbConfig));
router.post('/machines/rename', machinesRenameHandler(localdbConfig));
router.post('/machines/delete', machinesDeleteHandler(localdbConfig));
router.get('/gearbox', gearboxSelectHandler(localdbConfig));
router.get('/gearbox/history', gearboxHistoryHandler(localdbConfig));
router.post('/gearbox/swap', gearboxSwapHandler(localdbConfig));
router.post('/gearbox/status', gearboxSetStatusHandler(localdbConfig));
router.post('/gearbox/update', gearboxUpdateHandler(localdbConfig));
router.post('/gearbox/insert', gearboxInsertHandler(localdbConfig));
router.post('/replace', replaceHandler(localdbConfig));
router.post('/remove', removeHandler(localdbConfig));
router.post('/updateruntime', updateRuntimeHandler(localdbConfig));
router.post('/updateruntimelimit', updateRuntimeLimitHandler(localdbConfig));
router.post('/updatedetails', updateDetailsHandler(localdbConfig));
router.post('/insert', insertHandler(localdbConfig));
router.get('/sfcwr/select', selectHandler(sfcwrdbConfig, 'sfcwr'));
router.get('/sfcwr/history', historyHandler(sfcwrdbConfig, 'sfcwr'));
router.get('/sfcwr/limithistory', limitHistoryHandler(sfcwrdbConfig, 'sfcwr'));
router.get('/sfcwr/onoff', onoffHandler(sfcwrdbConfig, 'sfcwr'));
router.get('/sfcwr/runtime-worker', runtimeWorkerStatusHandler());
router.get('/sfcwr/machines', machinesSelectHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/machines', machinesInsertHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/machines/visible', machinesSetVisibleHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/machines/rename', machinesRenameHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/machines/delete', machinesDeleteHandler(sfcwrdbConfig, 'sfcwr'));
router.get('/sfcwr/gearbox', gearboxSelectHandler(sfcwrdbConfig, 'sfcwr'));
router.get('/sfcwr/gearbox/history', gearboxHistoryHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/gearbox/swap', gearboxSwapHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/gearbox/status', gearboxSetStatusHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/gearbox/update', gearboxUpdateHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/gearbox/insert', gearboxInsertHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/replace', replaceHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/remove', removeHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/updateruntime', updateRuntimeHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/updateruntimelimit', updateRuntimeLimitHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/updatedetails', updateDetailsHandler(sfcwrdbConfig, 'sfcwr'));
router.post('/sfcwr/insert', insertHandler(sfcwrdbConfig, 'sfcwr'));

module.exports = router;
