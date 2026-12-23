/**
 * Replacement or limit-change history across machines, for CSV export.
 * One search returns one history type.
 * Mounted at /components/history-export (localdb) and /components/sfcwr/history-export (sfcwrdb).
 *
 *   GET  /          run a search without logging it (re-download of a saved search)
 *   GET  /searches  shared search log, newest first
 *   POST /searches  run a search and add it to the shared log
 */
const express = require('express');
const database = require('../db/database');
const {
  parseCriteria,
  componentReplacement,
  rollerReplacements,
  limitChange,
  savedSearch
} = require('../services/historyExport');

const sql = database.sql;

function criteriaParams(c) {
  return [
    { name: 'DateFrom', value: c.dateFrom, type: sql.Date },
    { name: 'DateTo', value: c.dateTo, type: sql.Date },
    { name: 'ProcessCd', value: c.processCd, type: sql.VarChar(20) },
    { name: 'LineCd', value: c.lineCd, type: sql.VarChar(20) }
  ];
}

async function runSearch(dbConfig, criteria) {
  const wantReplacements = criteria.recordType === 'REPLACEMENT';
  const wantLimits = criteria.recordType === 'LIMIT';
  const run = (name, params) => database.executeStoredProcedure(null, dbConfig, name, params);

  const [components, rollers, bins, limits] = await Promise.all([
    wantReplacements ? run('sp_HistoryExport_Components', criteriaParams(criteria)) : [],
    wantReplacements ? run('sp_RollerTracker_SelectRollerInfoHistory', []) : [],
    wantReplacements
      ? database.executeQuery(
          null,
          dbConfig,
          'SELECT BIN_LOCATION_CD, MACHINE_NM, PROCESS_CD, LINE_CD FROM dbo.vw_Cm_RollerBin'
        )
      : [],
    wantLimits ? run('sp_HistoryExport_LimitChanges', criteriaParams(criteria)) : []
  ]);

  const rollerResult = rollerReplacements(rollers, bins, criteria);
  const warnings = [];
  if (rollerResult.unreadable > 0) {
    warnings.push(`${rollerResult.unreadable} roller record(s) skipped: removed date could not be read.`);
  }

  return {
    criteria,
    replacements: wantReplacements
      ? [...components.map(componentReplacement), ...rollerResult.rows].sort((a, b) =>
          b.removedDt.localeCompare(a.removedDt)
        )
      : null,
    limitChanges: wantLimits ? limits.map(limitChange) : null,
    warnings
  };
}

function fail(res, tag, error) {
  console.error(`components/history-export${tag}:`, error);
  if (!res.headersSent) {
    res.status(500).json({ error: 'History export failed', detail: error?.message || String(error) });
  }
}

function createHistoryExportRouter(dbConfig, logTag) {
  const router = express.Router();
  const tag = logTag ? ` (${logTag})` : '';

  router.get('/', async (req, res) => {
    const { criteria, error } = parseCriteria(req.query);
    if (error) return res.status(400).json({ error });
    try {
      res.json(await runSearch(dbConfig, criteria));
    } catch (err) {
      fail(res, tag, err);
    }
  });

  router.get('/searches', async (req, res) => {
    try {
      const rows = await database.executeStoredProcedure(
        null,
        dbConfig,
        'sp_HistoryExport_SearchLog_Select',
        [{ name: 'Top', value: 100, type: sql.Int }]
      );
      res.json(rows.map(savedSearch));
    } catch (err) {
      fail(res, `/searches${tag}`, err);
    }
  });

  router.post('/searches', async (req, res) => {
    const { criteria, error } = parseCriteria(req.body?.params);
    if (error) return res.status(400).json({ error });
    try {
      const result = await runSearch(dbConfig, criteria);
      // A log failure must not cost the user their results.
      try {
        await database.executeStoredProcedure(null, dbConfig, 'sp_HistoryExport_SearchLog_Insert', [
          ...criteriaParams(criteria),
          { name: 'RecordType', value: criteria.recordType, type: sql.VarChar(20) },
          { name: 'ReplacementCount', value: result.replacements?.length ?? null, type: sql.Int },
          { name: 'LimitCount', value: result.limitChanges?.length ?? null, type: sql.Int }
        ]);
      } catch (err) {
        console.error(`components/history-export/searches log${tag}:`, err);
        result.warnings.push('Search worked, but it could not be saved to the search history.');
      }
      res.json(result);
    } catch (err) {
      fail(res, `/searches${tag}`, err);
    }
  });

  return router;
}

module.exports = { createHistoryExportRouter };
