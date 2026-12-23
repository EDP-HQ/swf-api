const fs = require('fs');
const path = require('path');
const sql = require('mssql');
const cfg = require('../src/config/sfcwrdb');

const FILES = [
  'create_tb_cm_history_search.sql',
  'sp_CmHistoryExport_Replacement_Select.sql',
  'sp_CmHistoryExport_Limit_Select.sql',
  'sp_CmHistoryExport_Search_Insert.sql',
  'sp_CmHistoryExport_Search_Select.sql'
];

function batches(text) {
  return text
    .split(/^\s*GO\s*$/gim)
    .map((part) => part.trim())
    .filter(Boolean);
}

(async () => {
  const pool = await new sql.ConnectionPool({
    ...cfg,
    options: { ...cfg.options, encrypt: false, trustServerCertificate: true, enableArithAbort: true },
    connectionTimeout: 8000,
    requestTimeout: 60000
  }).connect();

  for (const file of FILES) {
    const full = path.join(__dirname, '..', 'sql', file);
    const text = fs.readFileSync(full, 'utf8');
    for (const batch of batches(text)) {
      await pool.request().batch(batch);
    }
    console.log('applied', file);
  }

  const check = await pool.request().query(`
    SELECT
      tableExists = CASE WHEN OBJECT_ID('dbo.TB_CM_HISTORY_SEARCH', 'U') IS NULL THEN 0 ELSE 1 END,
      replacementProc = CASE WHEN OBJECT_ID('dbo.sp_CmHistoryExport_Replacement_Select', 'P') IS NULL THEN 0 ELSE 1 END,
      limitProc = CASE WHEN OBJECT_ID('dbo.sp_CmHistoryExport_Limit_Select', 'P') IS NULL THEN 0 ELSE 1 END,
      insertProc = CASE WHEN OBJECT_ID('dbo.sp_CmHistoryExport_Search_Insert', 'P') IS NULL THEN 0 ELSE 1 END,
      selectProc = CASE WHEN OBJECT_ID('dbo.sp_CmHistoryExport_Search_Select', 'P') IS NULL THEN 0 ELSE 1 END,
      machineFn = CASE WHEN OBJECT_ID('dbo.fn_Cm_MachineNameFromBinDesc') IS NULL THEN 0 ELSE 1 END
  `);
  console.log(JSON.stringify(check.recordset[0]));
  await pool.close();
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
