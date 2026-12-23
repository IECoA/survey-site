/**
 * Google Apps Script backend for Internal Mobile Screening Survey.
 *
 * Setup:
 * 1. Create a Google Sheet inside your "02 Sources and Research" Google Drive folder.
 * 2. Open Extensions -> Apps Script, replace the default code with this file, and Save.
 * 3. Run `setupSheets` once from the editor toolbar to create tabs and grant permissions.
 * 4. Click Deploy -> New deployment -> Web app:
 *      - Execute as: Me
 *      - Who has access: Anyone
 * 5. Copy the Web App URL (ending in /exec) into `appsScriptUrl` inside `config.js`.
 */

const RAW_SHEET_NAME = 'raw_responses';
const SUMMARY_SHEET_NAME = 'anonymized_summary';
const VARIANT_IDS = ['01', '02', '03', '04', '05', '06', '07'];
const LATIN_SQUARE_SIZE = 14;

const RAW_HEADERS = [
  'server_timestamp',
  'survey_id',
  'session_id',
  'device_type',
  'viewport_width',
  'slot_index',
  'cohort_id',
  'cohort_label',
  'display_order',
  'first_screen_id',
  'q2_elapsed_ms',
  'q2_answer',
  'q3_top2',
  'q3_top2_display_nums',
  'q4_bottom1',
  'q4_bottom1_display_num',
  'q5_similar_pair',
  'q5_similar_pair_display_nums',
  'q5_comment',
];

function jsonOutput(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function getOrCreateSheet(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}

function normalizeVariantId(val) {
  const s = String(val === null || val === undefined ? '' : val).trim();
  if (!s) return '';
  return /^\d+$/.test(s) && s.length < 2 ? '0' + s : s;
}

function ensureRawSheet(ss) {
  const sheet = getOrCreateSheet(ss, RAW_SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(RAW_HEADERS);
    sheet.getRange(1, 1, 1, RAW_HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  // Keep leading zeros on single-variant ID columns (J = first_screen_id, O = q4_bottom1)
  sheet.getRange('J:J').setNumberFormat('@');
  sheet.getRange('O:O').setNumberFormat('@');
  return sheet;
}

/**
 * Run once manually from Apps Script editor to initialize both sheets.
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureRawSheet(ss);
  rebuildSummary(ss);
}

/**
 * Optional helper: run after deleting test rows so real respondents start at slot 0.
 */
function resetSlotCounter() {
  const props = PropertiesService.getScriptProperties();
  const keys = props.getKeys();
  keys.forEach((k) => {
    if (k.indexOf('slot_counter_') === 0) {
      props.deleteProperty(k);
    }
  });
}

/**
 * GET endpoint: hands out the next balanced Latin-square slot index (0..13) atomically.
 * Example: GET .../exec?action=next_slot&surveyId=stage-2.2-screening
 */
function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || '';
  if (action !== 'next_slot') {
    return jsonOutput({ ok: true, status: 'ready' });
  }

  const surveyId = (e.parameter.surveyId || 'default').slice(0, 64);
  const propKey = 'slot_counter_' + surveyId;
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(5000);
    const props = PropertiesService.getScriptProperties();
    const current = Number(props.getProperty(propKey) || '0');
    const slot = current % LATIN_SQUARE_SIZE;
    props.setProperty(propKey, String(current + 1));
    return jsonOutput({ ok: true, slot: slot, issuedCount: current + 1 });
  } catch (err) {
    return jsonOutput({
      ok: true,
      slot: Math.floor(Math.random() * LATIN_SQUARE_SIZE),
      fallback: true,
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {}
  }
}

/**
 * POST endpoint: records one anonymous survey response and rebuilds `anonymized_summary`.
 * Expects `Content-Type: text/plain;charset=utf-8` with JSON string body.
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const rawBody =
      e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const data = JSON.parse(rawBody);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const rawSheet = ensureRawSheet(ss);

    const sessionId = String(data.sessionId || '').trim();
    if (sessionId && rawSheet.getLastRow() > 1) {
      const existingIds = rawSheet
        .getRange(2, 3, rawSheet.getLastRow() - 1, 1)
        .getValues()
        .map((r) => String(r[0]));
      if (existingIds.indexOf(sessionId) !== -1) {
        return jsonOutput({ ok: true, deduplicated: true });
      }
    }

    const row = [
      new Date().toISOString(),
      String(data.surveyId || ''),
      sessionId,
      String(data.deviceType || ''),
      Number(data.viewportWidth || 0),
      data.slotIndex === null || data.slotIndex === undefined
        ? ''
        : Number(data.slotIndex),
      String(data.cohortId || ''),
      String(data.cohortLabel || ''),
      Array.isArray(data.displayOrder) ? data.displayOrder.join(',') : '',
      String(data.firstScreenId || ''),
      Number(data.q2ElapsedMs || 0),
      String(data.q2Answer || ''),
      Array.isArray(data.q3Top2) ? data.q3Top2.join(', ') : '',
      Array.isArray(data.q3Top2DisplayNums)
        ? data.q3Top2DisplayNums.join(', ')
        : '',
      String(data.q4Bottom1 || ''),
      data.q4Bottom1DisplayNum ? Number(data.q4Bottom1DisplayNum) : '',
      Array.isArray(data.q5SimilarPair) ? data.q5SimilarPair.join(', ') : '',
      Array.isArray(data.q5SimilarPairDisplayNums)
        ? data.q5SimilarPairDisplayNums.join(', ')
        : '',
      String(data.q5Comment || ''),
    ];

    const nextRow = rawSheet.getLastRow() + 1;
    rawSheet.getRange(nextRow, 10).setNumberFormat('@');
    rawSheet.getRange(nextRow, 15).setNumberFormat('@');
    rawSheet.getRange(nextRow, 1, 1, row.length).setValues([row]);
    rebuildSummary(ss);

    return jsonOutput({ ok: true, row: nextRow });
  } catch (err) {
    return jsonOutput({ ok: false, error: String(err) });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {}
  }
}

/**
 * Rebuilds the `anonymized_summary` tab from `raw_responses`.
 * Can also be run manually from the Apps Script editor after removing test rows.
 */
function rebuildSummary(ssArg) {
  const ss = ssArg || SpreadsheetApp.getActiveSpreadsheet();
  const rawSheet = ensureRawSheet(ss);
  const summarySheet = getOrCreateSheet(ss, SUMMARY_SHEET_NAME);
  summarySheet.clear();

  const lastRow = rawSheet.getLastRow();
  const records = [];
  if (lastRow > 1) {
    const values = rawSheet
      .getRange(2, 1, lastRow - 1, RAW_HEADERS.length)
      .getValues();
    values.forEach((r) => {
      const cohortId = String(r[6] || '').trim();
      if (!cohortId) return;
      records.push({
        surveyId: String(r[1] || ''),
        deviceType: String(r[3] || ''),
        cohortId: cohortId,
        cohortLabel: String(r[7] || ''),
        displayOrder: String(r[8] || ''),
        firstScreenId: normalizeVariantId(r[9]),
        q2ElapsedMs: Number(r[10] || 0),
        q2Answer: String(r[11] || '').trim(),
        q3Top2: String(r[12] || '')
          .split(',')
          .map(normalizeVariantId)
          .filter(Boolean),
        q3Top2Display: String(r[13] || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        q4Bottom1: normalizeVariantId(r[14]),
        q4Bottom1Display: String(r[15] || '').trim(),
        q5SimilarPair: String(r[16] || '')
          .split(',')
          .map(normalizeVariantId)
          .filter(Boolean),
        q5Comment: String(r[18] || '').trim(),
      });
    });
  }

  const out = [];
  const boldRows = [];

  const pushRow = (arr, bold) => {
    out.push(arr);
    if (bold) boldRows.push(out.length);
  };

  // Section 1: Overview
  const countCohort = (id) =>
    records.filter((r) => r.cohortId === id).length;
  const mobileCount = records.filter((r) => r.deviceType === 'mobile').length;
  const desktopCount = records.filter(
    (r) => r.deviceType !== 'mobile'
  ).length;

  pushRow(['ANONYMIZED SURVEY SUMMARY', 'Updated: ' + new Date().toISOString()], true);
  pushRow(['Total responses', records.length], false);
  pushRow(['Designers / creative (design_creative)', countCohort('design_creative')], false);
  pushRow(['General staff — uses planners (other_uses_planners)', countCohort('other_uses_planners')], false);
  pushRow(['General staff — rarely uses (other_rarely)', countCohort('other_rarely')], false);
  pushRow(['Devices (mobile / desktop_fallback)', mobileCount + ' / ' + desktopCount], false);
  pushRow([''], false);

  // Section 2: Main Tally Table (01..07)
  pushRow(['TALLY BY VARIANT (01–07)'], true);
  pushRow(
    [
      'Variant',
      'All Top-2',
      'All Weak-1',
      'All Net',
      'Designers Top-2',
      'Designers Weak-1',
      'Designers Net',
      'Staff (Planners) Top-2',
      'Staff (Planners) Weak-1',
      'Staff (Planners) Net',
      'Staff (Rare) Top-2',
      'Staff (Rare) Weak-1',
      'Staff (Rare) Net',
    ],
    true
  );

  const tallyFor = (subset, id) => {
    let top = 0;
    let weak = 0;
    subset.forEach((r) => {
      if (r.q3Top2.indexOf(id) !== -1) top++;
      if (r.q4Bottom1 === id) weak++;
    });
    return [top, weak, top - weak];
  };

  const designers = records.filter((r) => r.cohortId === 'design_creative');
  const staffPlanners = records.filter(
    (r) => r.cohortId === 'other_uses_planners'
  );
  const staffRare = records.filter((r) => r.cohortId === 'other_rarely');

  VARIANT_IDS.forEach((id) => {
    const allStats = tallyFor(records, id);
    const desStats = tallyFor(designers, id);
    const plnStats = tallyFor(staffPlanners, id);
    const rarStats = tallyFor(staffRare, id);
    pushRow(
      [id].concat(allStats, desStats, plnStats, rarStats),
      false
    );
  });
  pushRow([''], false);

  // Section 3: Q2 6-Second First Impression grouped by first_screen_id
  pushRow(['Q2 — 6-SECOND FIRST IMPRESSION ("Какое первое впечатление производит этот магазин?") BY FIRST SCREEN'], true);
  pushRow(['First Screen ID', 'Cohort', 'Viewed (sec)', 'Answer'], true);
  VARIANT_IDS.forEach((id) => {
    records
      .filter((r) => r.firstScreenId === id)
      .forEach((r) => {
        pushRow(
          [
            id,
            r.cohortId,
            r.q2ElapsedMs ? (r.q2ElapsedMs / 1000).toFixed(1) : '',
            r.q2Answer,
          ],
          false
        );
      });
  });
  pushRow([''], false);

  // Section 4: Q5 "Too Similar" Pairs
  pushRow(['Q5 — "TOO SIMILAR" PAIRS'], true);
  pushRow(['Pair', 'Count'], true);
  const pairCounts = {};
  records.forEach((r) => {
    if (r.q5SimilarPair.length === 2) {
      const key = r.q5SimilarPair.slice().sort().join(' + ');
      pairCounts[key] = (pairCounts[key] || 0) + 1;
    }
  });
  Object.keys(pairCounts)
    .sort((a, b) => pairCounts[b] - pairCounts[a])
    .forEach((pair) => {
      pushRow([pair, pairCounts[pair]], false);
    });
  pushRow([''], false);

  // Section 5: Q5 Anonymized Quotes (with display-number decoding legend)
  pushRow(['Q5 — ANONYMIZED QUOTES (DECODED)'], true);
  pushRow(
    ['Cohort', 'Top-2 (ID / #shown)', 'Weak-1 (ID / #shown)', 'Order #1–7', 'Comment'],
    true
  );
  records
    .filter((r) => r.q5Comment)
    .forEach((r) => {
      const topDecoded = r.q3Top2
        .map((id, i) => id + (r.q3Top2Display[i] ? ' (#' + r.q3Top2Display[i] + ')' : ''))
        .join(', ');
      const weakDecoded =
        r.q4Bottom1 + (r.q4Bottom1Display ? ' (#' + r.q4Bottom1Display + ')' : '');
      pushRow(
        [r.cohortId, topDecoded, weakDecoded, r.displayOrder, r.q5Comment],
        false
      );
    });

  // Pad rows to uniform width for batch write
  const maxCols = out.reduce((m, row) => Math.max(m, row.length), 1);
  const padded = out.map((row) => {
    const copy = row.slice();
    while (copy.length < maxCols) copy.push('');
    return copy;
  });

  if (padded.length > 0) {
    summarySheet.getRange(1, 1, padded.length, 1).setNumberFormat('@');
    summarySheet.getRange(1, 1, padded.length, maxCols).setValues(padded);
    boldRows.forEach((rIdx) => {
      summarySheet.getRange(rIdx, 1, 1, maxCols).setFontWeight('bold');
    });
    summarySheet.autoResizeColumns(1, Math.min(maxCols, 6));
  }
}
