/** Filters and row mapping for the parts-board history export. */

const PROCESSES = ['INLINE', 'DRAWING', 'STRANDING', 'CLOSING', 'REWINDER'];
const LINES = ['BUNCHER', 'TUBULAR'];
const RECORD_TYPES = ['REPLACEMENT', 'LIMIT'];

const upper = (v) => String(v ?? '').trim().toUpperCase();
const pad = (n) => String(n).padStart(2, '0');

function isYmd(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** @returns {{ criteria?: object, error?: string }} */
function parseCriteria(input = {}) {
  const dateFrom = String(input.DateFrom ?? input.from ?? '').trim();
  const dateTo = String(input.DateTo ?? input.to ?? '').trim();
  const process = upper(input.ProcessCd ?? input.process_cd);
  const line = upper(input.LineCd ?? input.line_cd);
  const recordType = upper(input.RecordType ?? input.type);

  if (!isYmd(dateFrom) || !isYmd(dateTo)) return { error: 'Date from and date to are required (YYYY-MM-DD)' };
  if (dateFrom > dateTo) return { error: 'Date from must not be after date to' };

  const processCd = process && process !== 'ALL' ? process : null;
  const lineCd = line && line !== 'ALL' ? line : null;
  if (processCd && !PROCESSES.includes(processCd)) return { error: `Unknown process: ${processCd}` };
  if (lineCd && !LINES.includes(lineCd)) return { error: `Unknown line: ${lineCd}` };
  if (lineCd && processCd !== 'STRANDING') return { error: 'Line applies to STRANDING only' };
  if (!recordType) return { error: 'History type is required: REPLACEMENT or LIMIT' };
  if (!RECORD_TYPES.includes(recordType)) return { error: `Unknown record type: ${recordType}` };

  return { criteria: { dateFrom, dateTo, processCd, lineCd, recordType } };
}

/**
 * Plant wall-clock value → "YYYY-MM-DD HH:mm:ss", or null if empty / unreadable.
 * mssql returns DATETIME as a Date whose UTC parts are the stored local time.
 */
function wallClock(v) {
  if (v instanceof Date) {
    return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 19).replace('T', ' ');
  }
  const s = String(v ?? '').trim();
  const iso = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(:\d{2})?)?/.exec(s);
  if (iso) return `${iso[1]} ${iso[2] || '00:00'}${iso[3] || ':00'}`;
  const d = new Date(s);
  if (!s || Number.isNaN(d.getTime())) return null;
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

const numOrNull = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const isBlankDate = (v) => v == null || ['', 'N/A'].includes(String(v).trim().toUpperCase());

function componentReplacement(row) {
  return {
    kind: 'COMPONENT',
    processCd: row.PROCESS_CD || '',
    lineCd: row.LINE_CD || '',
    machineNm: row.MACHINE_NM || '',
    itemId: row.PART_ID || '',
    partType: row.PART_TYPE || '',
    binLocation: '',
    installedDt: row.INSTALLED_DT || '',
    removedDt: row.REMOVED_DT,
    runtimeHours: Number(row.RUNTIME_SEC || 0) / 3600,
    limitHours: numOrNull(row.RUNTIME_LIMIT_HOUR),
    status: row.STATUS
  };
}

/**
 * sp_RollerTracker_SelectRollerInfoHistory returns every roller, unscoped.
 * There Start_DT = installed and REPLACE_DT = removed (opposite of components).
 */
function rollerReplacements(rows, bins, criteria) {
  const binByCode = new Map(bins.map((b) => [String(b.BIN_LOCATION_CD).trim(), b]));
  const out = [];
  let unreadable = 0;

  for (const row of rows) {
    const rawRemoved = row.REPLACE_DT;
    if (isBlankDate(rawRemoved)) continue;
    const removedDt = wallClock(rawRemoved);
    if (!removedDt) {
      unreadable += 1;
      continue;
    }
    const day = removedDt.slice(0, 10);
    if (day < criteria.dateFrom || day > criteria.dateTo) continue;

    const binLocation = String(row.BIN_LOCATION_CD ?? '').trim();
    const bin = binByCode.get(binLocation);
    if (criteria.processCd && bin?.PROCESS_CD !== criteria.processCd) continue;
    if (criteria.lineCd && bin?.LINE_CD !== criteria.lineCd) continue;

    out.push({
      kind: 'ROLLER',
      processCd: bin?.PROCESS_CD || '',
      lineCd: bin?.LINE_CD || '',
      machineNm: bin?.MACHINE_NM || '',
      itemId: String(row.ROLLER_ID ?? '').trim(),
      partType: 'ROLLER',
      binLocation,
      installedDt: wallClock(row.Start_DT ?? row.START_DT) || '',
      removedDt,
      runtimeHours: Number(row.RUNTIME_SEC || 0) / 3600,
      limitHours: numOrNull(row.RUNTIME_LIMIT_HOUR),
      status: 'REPLACED'
    });
  }
  return { rows: out, unreadable };
}

function limitChange(row) {
  return {
    kind: row.KIND,
    processCd: row.PROCESS_CD || '',
    lineCd: row.LINE_CD || '',
    machineNm: row.MACHINE_NM || '',
    itemId: row.ITEM_ID || '',
    partType: row.PART_TYPE || '',
    binLocation: row.BIN_LOCATION_CD || '',
    changedDt: row.CHANGED_DT,
    oldLimitHours: numOrNull(row.OLD_LIMIT_HOUR),
    newLimitHours: numOrNull(row.NEW_LIMIT_HOUR),
    changedBy: row.CHANGED_BY || ''
  };
}

function savedSearch(row) {
  return {
    searchId: Number(row.SEARCH_ID),
    searchedDt: row.SEARCHED_DT,
    criteria: {
      dateFrom: row.DATE_FROM,
      dateTo: row.DATE_TO,
      processCd: row.PROCESS_CD || null,
      lineCd: row.LINE_CD || null,
      recordType: row.RECORD_TYPE
    },
    replacementCount: row.REPLACEMENT_COUNT,
    limitCount: row.LIMIT_COUNT
  };
}

module.exports = {
  parseCriteria,
  wallClock,
  componentReplacement,
  rollerReplacements,
  limitChange,
  savedSearch
};
