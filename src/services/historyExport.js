const database = require('../db/database');
const sql = database.sql;

const PROCESS_CDS = new Set(['INLINE', 'DRAWING', 'STRANDING', 'CLOSING', 'REWINDER']);
const LINE_CDS = new Set(['BUNCHER', 'TUBULAR']);
const RECORD_TYPES = new Set(['REPLACEMENT', 'LIMIT']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function asText(value) {
  if (value == null) return '';
  return String(value).trim();
}

function asNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function parseCriteria(input) {
  const src = input || {};
  const dateFrom = asText(src.DateFrom ?? src.dateFrom ?? src.from);
  const dateTo = asText(src.DateTo ?? src.dateTo ?? src.to);
  const processRaw = asText(src.ProcessCd ?? src.processCd ?? src.process_cd).toUpperCase();
  const lineRaw = asText(src.LineCd ?? src.lineCd ?? src.line_cd).toUpperCase();
  const recordType = asText(src.RecordType ?? src.recordType ?? src.type).toUpperCase();

  if (!DATE_RE.test(dateFrom) || !DATE_RE.test(dateTo)) {
    throw badRequest('DateFrom and DateTo must be YYYY-MM-DD');
  }
  if (dateFrom > dateTo) {
    throw badRequest('DateFrom must be on or before DateTo');
  }
  if (!RECORD_TYPES.has(recordType)) {
    throw badRequest('RecordType must be REPLACEMENT or LIMIT');
  }

  const processCd = processRaw || null;
  const lineCd = lineRaw || null;
  if (processCd && !PROCESS_CDS.has(processCd)) {
    throw badRequest('ProcessCd is not a known process');
  }
  if (lineCd && !LINE_CDS.has(lineCd)) {
    throw badRequest('LineCd must be BUNCHER or TUBULAR');
  }
  if (lineCd && processCd !== 'STRANDING') {
    throw badRequest('LineCd is only valid when ProcessCd is STRANDING');
  }

  return { dateFrom, dateTo, processCd, lineCd, recordType };
}

function criteriaParams(criteria) {
  return [
    { name: 'DateFrom', type: sql.Date, value: criteria.dateFrom },
    { name: 'DateTo', type: sql.Date, value: criteria.dateTo },
    { name: 'ProcessCd', type: sql.VarChar(20), value: criteria.processCd },
    { name: 'LineCd', type: sql.VarChar(20), value: criteria.lineCd }
  ];
}

function mapReplacement(row) {
  return {
    kind: row.kind === 'ROLLER' ? 'ROLLER' : 'COMPONENT',
    processCd: asText(row.processCd),
    lineCd: asText(row.lineCd),
    machineNm: asText(row.machineNm),
    itemId: asText(row.itemId),
    partType: asText(row.partType),
    binLocation: asText(row.binLocation),
    installedDt: asText(row.installedDt),
    removedDt: asText(row.removedDt),
    runtimeHours: asNumber(row.runtimeHours) ?? 0,
    limitHours: asNumber(row.limitHours),
    status: row.status === 'REPLACED' ? 'REPLACED' : 'REMOVED'
  };
}

function mapLimit(row) {
  return {
    kind: row.kind === 'ROLLER' ? 'ROLLER' : 'COMPONENT',
    processCd: asText(row.processCd),
    lineCd: asText(row.lineCd),
    machineNm: asText(row.machineNm),
    itemId: asText(row.itemId),
    partType: asText(row.partType),
    binLocation: asText(row.binLocation),
    changedDt: asText(row.changedDt),
    oldLimitHours: asNumber(row.oldLimitHours),
    newLimitHours: asNumber(row.newLimitHours),
    changedBy: asText(row.changedBy)
  };
}

function mapSaved(row) {
  return {
    searchId: Number(row.searchId),
    searchedDt: asText(row.searchedDt),
    criteria: {
      dateFrom: asText(row.dateFrom),
      dateTo: asText(row.dateTo),
      processCd: row.processCd ? asText(row.processCd) : null,
      lineCd: row.lineCd ? asText(row.lineCd) : null,
      recordType: asText(row.recordType)
    },
    replacementCount: row.replacementCount == null ? null : Number(row.replacementCount),
    limitCount: row.limitCount == null ? null : Number(row.limitCount)
  };
}

async function runSearch(dbConfig, criteria) {
  const warnings = [];
  let replacements = null;
  let limitChanges = null;

  if (criteria.recordType === 'REPLACEMENT') {
    const rows = await database.executeStoredProcedure(
      null,
      dbConfig,
      'sp_CmHistoryExport_Replacement_Select',
      criteriaParams(criteria)
    );
    replacements = (Array.isArray(rows) ? rows : []).map(mapReplacement);
  } else {
    const rows = await database.executeStoredProcedure(
      null,
      dbConfig,
      'sp_CmHistoryExport_Limit_Select',
      criteriaParams(criteria)
    );
    limitChanges = (Array.isArray(rows) ? rows : []).map(mapLimit);
  }

  return {
    criteria: {
      dateFrom: criteria.dateFrom,
      dateTo: criteria.dateTo,
      processCd: criteria.processCd,
      lineCd: criteria.lineCd,
      recordType: criteria.recordType
    },
    replacements,
    limitChanges,
    warnings
  };
}

async function listSavedSearches(dbConfig) {
  const rows = await database.executeStoredProcedure(
    null,
    dbConfig,
    'sp_CmHistoryExport_Search_Select',
    []
  );
  return (Array.isArray(rows) ? rows : []).map(mapSaved);
}

async function saveSearch(dbConfig, result) {
  const replacementCount = result.replacements ? result.replacements.length : null;
  const limitCount = result.limitChanges ? result.limitChanges.length : null;
  await database.executeStoredProcedure(null, dbConfig, 'sp_CmHistoryExport_Search_Insert', [
    { name: 'DateFrom', type: sql.Date, value: result.criteria.dateFrom },
    { name: 'DateTo', type: sql.Date, value: result.criteria.dateTo },
    { name: 'ProcessCd', type: sql.VarChar(20), value: result.criteria.processCd },
    { name: 'LineCd', type: sql.VarChar(20), value: result.criteria.lineCd },
    { name: 'RecordType', type: sql.VarChar(20), value: result.criteria.recordType },
    { name: 'ReplacementCount', type: sql.Int, value: replacementCount },
    { name: 'LimitCount', type: sql.Int, value: limitCount }
  ]);
}

module.exports = {
  parseCriteria,
  runSearch,
  listSavedSearches,
  saveSearch
};
