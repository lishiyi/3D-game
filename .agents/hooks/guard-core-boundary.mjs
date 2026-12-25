#!/usr/bin/env node
/**
 * Antigravity PreToolUse hook: enforces Helio-Terrarium's pure TypeScript
 * boundary inside `src/core/` (no React, Zustand, Three.js, or DOM globals).
 * Fails open on malformed stdin so non-matching or unexpected payloads never
 * disrupt unrelated edits.
 */
import fs from 'node:fs';

const FORBIDDEN_IMPORT_RE =
  /^\s*(?:import|export)\b[^;\n]*\bfrom\s*['"](?:react(?:\/.*)?|react-dom(?:\/.*)?|zustand(?:\/.*)?|three(?:\/.*)?|@react-three\/[^'"]+)['"]/m;

const FORBIDDEN_DYNAMIC_IMPORT_RE =
  /\b(?:import|require)\s*\(\s*['"](?:react(?:\/.*)?|react-dom(?:\/.*)?|zustand(?:\/.*)?|three(?:\/.*)?|@react-three\/[^'"]+)['"]\s*\)/;

const FORBIDDEN_DOM_GLOBAL_RE =
  /\b(?:window|document|localStorage|sessionStorage)\s*[.[]/;

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
}

function allow() {
  process.stdout.write('{}\n');
}

function deny(reason) {
  process.stdout.write(`${JSON.stringify({ decision: 'deny', reason })}\n`);
}

let raw = '';
try {
  raw = fs.readFileSync(0, 'utf8');
} catch {
  allow();
  process.exit(0);
}

let payload;
try {
  payload = JSON.parse(raw);
} catch {
  allow();
  process.exit(0);
}

const args = payload?.toolCall?.args ?? {};
const targetFile = String(args.TargetFile ?? args.targetFile ?? '').replace(/\\/g, '/');

if (!/(^|\/)src\/core\/[^/]+\.tsx?$/.test(targetFile)) {
  allow();
  process.exit(0);
}

const content = String(
  args.CodeContent ??
    args.ReplacementContent ??
    args.codeContent ??
    args.replacementContent ??
    '',
);

const code = stripComments(content);

if (FORBIDDEN_IMPORT_RE.test(code) || FORBIDDEN_DYNAMIC_IMPORT_RE.test(code)) {
  deny(
    'Pure core boundary violation: files in src/core/ must not import React, Zustand, or Three.js. Move UI/state/3D logic to src/store/, src/ui/, or src/debug/.',
  );
  process.exit(0);
}

if (FORBIDDEN_DOM_GLOBAL_RE.test(code)) {
  deny(
    'Pure core boundary violation: files in src/core/ must not access DOM globals (window, document, localStorage, sessionStorage).',
  );
  process.exit(0);
}

allow();
