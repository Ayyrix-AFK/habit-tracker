'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'pulse.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS habits (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    color TEXT NOT NULL,
    days_of_week TEXT NOT NULL,
    goal INTEGER NOT NULL DEFAULT 21,
    created_at TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS logs (
    habit_id TEXT NOT NULL,
    date TEXT NOT NULL,
    PRIMARY KEY (habit_id, date),
    FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_logs_date ON logs(date);

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

function pad(n) { return String(n).padStart(2, '0'); }
function toISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function addDays(iso, delta) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return toISO(dt);
}
function isoWeekday(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const day = new Date(y, m - 1, d).getDay();
  return day === 0 ? 7 : day;
}

function getMeta(key, fallback) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return fallback; }
}

function setMeta(key, value) {
  db.prepare(`
    INSERT INTO meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, JSON.stringify(value));
}

function initDefaults() {
  if (getMeta('initialized', false)) return;
  setMeta('initialized', true);
}

function mapHabit(row) {
  return {
    id: row.id,
    title: row.title,
    color: row.color,
    daysOfWeek: JSON.parse(row.days_of_week),
    goal: row.goal,
    createdAt: row.created_at,
    archived: Boolean(row.archived)
  };
}

function getFullState() {
  initDefaults();
  const habits = db.prepare('SELECT * FROM habits').all().map(mapHabit);
  const logRows = db.prepare('SELECT habit_id, date FROM logs').all();
  const logs = {};
  for (const r of logRows) {
    if (!logs[r.date]) logs[r.date] = [];
    logs[r.date].push(r.habit_id);
  }
  return { habits, logs };
}

function createHabit(h) {
  db.prepare(`
    INSERT INTO habits (id, title, color, days_of_week, goal, created_at, archived)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(h.id, h.title, h.color, JSON.stringify(h.daysOfWeek), h.goal || 21, h.createdAt, h.archived ? 1 : 0);
  return h;
}

function updateHabit(id, patch) {
  const existing = db.prepare('SELECT * FROM habits WHERE id = ?').get(id);
  if (!existing) return null;
  const cur = mapHabit(existing);
  const next = {
    id,
    title: patch.title !== undefined ? patch.title : cur.title,
    color: patch.color !== undefined ? patch.color : cur.color,
    daysOfWeek: Array.isArray(patch.daysOfWeek) ? patch.daysOfWeek : cur.daysOfWeek,
    goal: patch.goal !== undefined ? patch.goal : cur.goal,
    createdAt: cur.createdAt,
    archived: patch.archived !== undefined ? Boolean(patch.archived) : cur.archived
  };
  db.prepare(`
    UPDATE habits SET title = ?, color = ?, days_of_week = ?, goal = ?, archived = ?
    WHERE id = ?
  `).run(next.title, next.color, JSON.stringify(next.daysOfWeek), next.goal, next.archived ? 1 : 0, id);
  return next;
}

function deleteHabit(id) {
  const res = db.prepare('DELETE FROM habits WHERE id = ?').run(id);
  return res.changes;
}

function restoreHabit(habit, dates = []) {
  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT OR REPLACE INTO habits (id, title, color, days_of_week, goal, created_at, archived)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(habit.id, habit.title, habit.color, JSON.stringify(habit.daysOfWeek), habit.goal || 21, habit.createdAt, habit.archived ? 1 : 0);
    const logStmt = db.prepare('INSERT OR IGNORE INTO logs (habit_id, date) VALUES (?, ?)');
    for (const d of dates) logStmt.run(habit.id, d);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function toggleLog(habitId, date) {
  const exists = db.prepare('SELECT 1 FROM logs WHERE habit_id = ? AND date = ?').get(habitId, date);
  if (exists) {
    db.prepare('DELETE FROM logs WHERE habit_id = ? AND date = ?').run(habitId, date);
    return false;
  }
  db.prepare('INSERT INTO logs (habit_id, date) VALUES (?, ?)').run(habitId, date);
  return true;
}

function replaceAllState({ habits = [], logs = {} }) {
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM logs');
    db.exec('DELETE FROM habits');
    const hStmt = db.prepare(`
      INSERT INTO habits (id, title, color, days_of_week, goal, created_at, archived)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const h of habits) {
      hStmt.run(h.id, h.title, h.color, JSON.stringify(h.daysOfWeek), h.goal || 21, h.createdAt, h.archived ? 1 : 0);
    }
    const lStmt = db.prepare('INSERT OR IGNORE INTO logs (habit_id, date) VALUES (?, ?)');
    for (const [date, ids] of Object.entries(logs)) {
      if (!Array.isArray(ids)) continue;
      for (const hid of ids) lStmt.run(hid, date);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

initDefaults();

module.exports = {
  DB_PATH,
  getFullState,
  createHabit,
  updateHabit,
  deleteHabit,
  restoreHabit,
  toggleLog,
  replaceAllState
};
