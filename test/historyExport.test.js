const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCriteria, wallClock, rollerReplacements } = require('../src/services/historyExport');

const range = { DateFrom: '2026-12-01', DateTo: '2026-12-31', RecordType: 'REPLACEMENT' };

test('parseCriteria treats ALL process as no filter and requires a history type', () => {
  assert.deepEqual(parseCriteria({ ...range, ProcessCd: 'all' }).criteria, {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
    processCd: null,
    lineCd: null,
    recordType: 'REPLACEMENT'
  });
  assert.equal(parseCriteria({ ...range, RecordType: 'LIMIT' }).criteria.recordType, 'LIMIT');
});

test('parseCriteria rejects bad input', () => {
  for (const bad of [
    {},
    { DateFrom: '2026-12-01', DateTo: '2026-12-31' },
    { ...range, DateFrom: '2026-02-30' },
    { DateFrom: '2026-12-31', DateTo: '2026-12-01', RecordType: 'LIMIT' },
    { ...range, ProcessCd: 'NOPE' },
    { ...range, ProcessCd: 'DRAWING', LineCd: 'BUNCHER' },
    { ...range, RecordType: 'ALL' },
    { ...range, RecordType: 'NOPE' }
  ]) {
    assert.ok(parseCriteria(bad).error, JSON.stringify(bad));
  }
});

test('wallClock keeps the stored local time', () => {
  assert.equal(wallClock(new Date('2026-12-01T23:30:00Z')), '2026-12-01 23:30:00');
  assert.equal(wallClock('2026-12-01 07:05'), '2026-12-01 07:05:00');
  assert.equal(wallClock('2026/12/01 07:05'), '2026-12-01 07:05:00');
  assert.equal(wallClock('N/A'), null);
});

test('rollerReplacements filters by removed date, process and line', () => {
  const bins = [
    { BIN_LOCATION_CD: 'ST1', MACHINE_NM: 'BUN 1', PROCESS_CD: 'STRANDING', LINE_CD: 'BUNCHER' },
    { BIN_LOCATION_CD: 'ST2', MACHINE_NM: 'TUB 1', PROCESS_CD: 'STRANDING', LINE_CD: 'TUBULAR' }
  ];
  const row = (id, bin, removed) => ({ ROLLER_ID: id, BIN_LOCATION_CD: bin, REPLACE_DT: removed });
  const rows = [
    row('last-second', 'ST1', new Date('2026-12-31T23:59:59Z')),
    row('next-day', 'ST1', new Date('2027-01-01T00:00:00Z')),
    row('tubular', 'ST2', new Date('2026-12-10T00:00:00Z')),
    row('unknown-bin', 'XX', new Date('2026-12-10T00:00:00Z')),
    row('active', 'ST1', null),
    row('bad', 'ST1', 'garbage')
  ];
  const all = parseCriteria(range).criteria;
  const ids = (c) => rollerReplacements(rows, bins, c).rows.map((r) => r.itemId);

  assert.deepEqual(ids(all), ['last-second', 'tubular', 'unknown-bin']);
  assert.deepEqual(ids({ ...all, processCd: 'STRANDING', lineCd: 'BUNCHER' }), ['last-second']);
  assert.equal(rollerReplacements(rows, bins, all).unreadable, 1);
});
