/**
 * Google Apps Script for Live Daily Student Task Tracking in Google Sheets
 *
 * Setup:
 *   1. Open Google Sheets -> Extensions -> Apps Script.
 *   2. Paste this script and set SUPABASE_URL, SUPABASE_ANON_KEY, and SHEETS_SYNC_TOKEN
 *      (generate the token inside webTcinema -> Faculty Dashboard -> Settings).
 *   3. Run syncDailyTaskTracking() once to authorize, or set a Time-driven trigger
 *      (e.g., every 15 minutes or daily) to keep the sheet automatically updated.
 */

const SUPABASE_URL = 'https://YOUR-PROJECT-REF.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR-SUPABASE-ANON-KEY';
const SHEETS_SYNC_TOKEN = 'YOUR-GENERATED-SHEETS-SYNC-TOKEN';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('webTcinema')
    .addItem('Sync Today Task Tracking', 'syncDailyTaskTracking')
    .addToUi();
}

function syncDailyTaskTracking(targetDateIso, classId) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Daily Task Tracking') || ss.insertSheet('Daily Task Tracking');

  const payload = {
    p_token: SHEETS_SYNC_TOKEN,
    p_date: targetDateIso || null,
    p_class_id: classId || null
  };

  const res = UrlFetchApp.fetch(SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/rpc/export_daily_sheets_feed', {
    method: 'post',
    contentType: 'application/json',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + SUPABASE_ANON_KEY
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  if (res.getResponseCode() !== 200) {
    throw new Error('Supabase sync failed (' + res.getResponseCode() + '): ' + res.getContentText());
  }

  const rows = JSON.parse(res.getContentText() || '[]');
  const headers = [
    'Task Date',
    'Class',
    'Task Title',
    'Due At',
    'Roll No',
    'Student ID',
    'Student Name',
    'Email',
    'Status',
    'Completed At',
    'Late',
    'Accuracy %',
    'Attempts Today',
    'Active Minutes',
    'XP Today'
  ];

  const safeCell = (val) => {
    const str = val === null || val === undefined ? '' : String(val);
    return /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
  };

  const values = [headers];
  rows.forEach((r) => {
    values.push([
      safeCell(r.task_date),
      safeCell(r.class_name),
      safeCell(r.task_title),
      safeCell(r.due_at),
      r.roll_no ?? '',
      safeCell(r.student_id),
      safeCell(r.full_name),
      safeCell(r.email),
      safeCell(r.status),
      safeCell(r.completed_at || ''),
      r.late ? 'YES' : 'NO',
      r.accuracy_pct ?? 0,
      r.attempts_count ?? 0,
      r.active_minutes ?? 0,
      r.xp_today ?? 0
    ]);
  });

  sheet.clearContents();
  sheet.getRange(1, 1, values.length, headers.length).setValues(values);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  sheet.setFrozenRows(1);
}
