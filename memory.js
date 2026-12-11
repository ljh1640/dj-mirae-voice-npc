// memory.js — per-caller memory for the character.
// A DJ remembers the people who call back. The number itself is never stored:
// we keep a salted hash so the file is useless if it leaks.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = process.env.MEMORY_FILE || path.join(__dirname, 'data', 'memory.json');
const SALT = process.env.MEMORY_SALT || 'dj-mirae-dev-salt';

function callerId(phoneNumber) {
  if (!phoneNumber) return null;
  return crypto.createHash('sha256').update(SALT + phoneNumber).digest('hex').slice(0, 24);
}

function readAll() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}

function writeAll(data) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function getMemory(phoneNumber) {
  const id = callerId(phoneNumber);
  if (!id) return null;
  const entry = readAll()[id];
  if (!entry) return null;
  return { summary: entry.summary, lastCallAt: entry.lastCallAt, calls: entry.calls };
}

function saveMemory(phoneNumber, summary) {
  const id = callerId(phoneNumber);
  if (!id) return;
  const all = readAll();
  const previous = all[id] || { calls: 0 };
  all[id] = {
    summary,
    lastCallAt: new Date().toISOString(),
    calls: previous.calls + 1,
  };
  writeAll(all);
}

module.exports = { callerId, getMemory, saveMemory };
