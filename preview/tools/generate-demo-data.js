// SecureVault UI Preview — demo data generator
// ==============================================
// Extracts the seed data (users, sites, categories, credentials, usernames,
// security questions, login history, password history) from the project's
// MySQL export and writes it to preview/demo-data.js, which mock.js serves
// to the UI.
//
// Usage:   node preview/tools/generate-demo-data.js
//
// Run this whenever the database export changes, then reload the gallery —
// every browser automatically picks up the new data (dataVersion check).

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const SQL_FILE = path.join(ROOT, 'password_manager_export_final.sql');
const OUT_FILE = path.join(__dirname, '..', 'demo-data.js');

if (!fs.existsSync(SQL_FILE)) {
  console.error('Could not find the database export: ' + SQL_FILE);
  process.exit(1);
}

const sql = fs.readFileSync(SQL_FILE, 'utf8');

// ---------- tiny SQL INSERT parser (phpMyAdmin-style export) ----------

function parseRow(rowStr) {
  const s = rowStr.trim();
  if (!s.startsWith('(') || !s.endsWith(')')) {
    throw new Error('Not a row tuple: ' + s.slice(0, 60));
  }
  const body = s.slice(1, -1);
  const values = [];
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /[\s,]/.test(body[i])) i++; // skip separators
    if (i >= body.length) break;
    if (body[i] === "'") {
      // single-quoted string ('' = escaped quote)
      let val = '';
      i++;
      while (i < body.length) {
        if (body[i] === "'") {
          if (body[i + 1] === "'") { val += "'"; i += 2; continue; }
          i++;
          break;
        }
        val += body[i++];
      }
      values.push(val);
    } else {
      // number / NULL / bareword, until next comma
      let tok = '';
      while (i < body.length && body[i] !== ',') tok += body[i++];
      tok = tok.trim();
      if (/^-?\d+(\.\d+)?$/.test(tok)) values.push(Number(tok));
      else if (tok === 'NULL') values.push(null);
      else values.push(tok);
    }
  }
  return values;
}

function extractTables(sqlText) {
  const tables = {};
  let current = null;
  for (const raw of sqlText.split(/\r?\n/)) {
    const line = raw.trim();
    const ins = line.match(/^INSERT INTO `(\w+)`/);
    if (ins) {
      current = ins[1];
      tables[current] = tables[current] || [];
      continue;
    }
    if (current && line.startsWith('(')) {
      let row = line;
      if (row.endsWith(',')) row = row.slice(0, -1);
      if (row.endsWith(';')) row = row.slice(0, -1);
      tables[current].push(parseRow(row));
    } else if (!line.startsWith('(')) {
      current = null; // end of the VALUES block
    }
  }
  return tables;
}

// MySQL datetime -> JS-friendly ISO ("2026-10-21 18:55:22.499885" -> "2026-10-21T18:55:22")
function isoDate(mysql) {
  if (!mysql) return mysql;
  const m = String(mysql).match(/^(\d{4}-\d{2}-\d{2})[ ](\d{2}:\d{2}:\d{2})/);
  return m ? (m[1] + 'T' + m[2]) : String(mysql);
}

// ---------- build the demo dataset ----------

const t = extractTables(sql);

// The export also contains INSERT statements inside stored procedures and
// triggers (PascalCase table names referencing procedure parameters) — they
// hold no literal rows, so drop the empty entries.
Object.keys(t).forEach((k) => { if (t[k].length === 0) delete t[k]; });

const rows = (name) => (t[name] || []);
const counts = Object.entries(t).map(([k, v]) => '  ' + k + ': ' + v.length + ' rows').join('\n');

const data = {
  users: rows('user').map((r) => ({
    user_id: r[0], first_name: r[1], last_name: r[2], username: r[3], email: r[6]
  })),
  categories: rows('category').map((r) => ({
    category_id: r[0], category_name: r[1], description: r[2]
  })),
  sites: rows('site').map((r) => ({
    site_id: r[0], name: r[1], url: r[2], category_id: r[3]
  })),
  usernames: rows('username').map((r) => ({
    username_id: r[0], username: r[1], email: r[2]
  })),
  credentials: rows('credential').map((r) => ({
    cred_id: r[0], user_id: r[1], site_id: r[2], username_id: r[3],
    date_added: isoDate(r[4]), encrypted_password: r[5], notes: r[6]
  })),
  securityQuestions: rows('securityquestion').map((r) => ({
    sq_id: r[0], question: r[1]
  })),
  masterSecurityQuestions: rows('mastersecurityquestion').map((r) => ({
    sq_id: r[0], user_id: r[1], answer_hash: r[2]
  })),
  credentialSecurityQuestions: rows('credentialsecurityquestion').map((r) => ({
    sq_id: r[0], cred_id: r[1], answer_encrypted: r[2]
  })),
  passwordHistory: rows('passwordhistory').map((r) => ({
    cred_id: r[0], date_changed: isoDate(r[1]), old_encrypted_password: r[2]
  })),
  loginHistory: rows('loginhistory').map((r) => ({
    user_id: r[0], login_time: isoDate(r[1]), success: r[2]
  }))
};

// Version hash so browsers auto-refresh when the data changes
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h * 0x01000193) >>> 0;
  }
  return ('00000000' + h.toString(16)).slice(-8);
}
data.dataVersion = fnv1a(JSON.stringify(data));

// ---------- write demo-data.js ----------

const header =
  '/**\n' +
  ' * SecureVault UI Preview - demo database (GENERATED FILE - do not edit by hand)\n' +
  ' * ============================================================================\n' +
  ' * Source : password_manager_export_final.sql\n' +
  ' * Rows   :\n' + counts + '\n' +
  ' *\n' +
  ' * Regenerate after updating the database export:\n' +
  ' *   node preview/tools/generate-demo-data.js\n' +
  ' *\n' +
  ' * mock.js serves this data to the UI. Browsers pick up changes automatically\n' +
  ' * (dataVersion: ' + data.dataVersion + ').\n' +
  ' */\n' +
  'window.SecureVaultDemoData = ';

fs.writeFileSync(OUT_FILE, header + JSON.stringify(data) + ';\n', 'utf8');

const kb = (fs.statSync(OUT_FILE).size / 1024).toFixed(1);
console.log('Wrote ' + OUT_FILE + ' (' + kb + ' KB)');
console.log('dataVersion: ' + data.dataVersion);
Object.keys(t).forEach((k) => console.log('  ' + k + ': ' + t[k].length + ' rows'));
