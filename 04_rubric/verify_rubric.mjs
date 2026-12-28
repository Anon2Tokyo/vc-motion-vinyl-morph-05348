#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pyScript = path.join(__dirname, 'verify_rubric.py');
const extraArgs = process.argv.slice(2);

function findPythonWithPlaywright() {
  const candidates = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
  for (const cmd of candidates) {
    const res = spawnSync(cmd, ['-c', 'import playwright'], { stdio: 'ignore' });
    if (res.status === 0) return cmd;
  }
  throw new Error(
    'Python 3 with Playwright is required. Install via: pip install playwright && playwright install chromium'
  );
}

const pyCmd = findPythonWithPlaywright();
execFileSync(pyCmd, [pyScript, ...extraArgs], { stdio: 'inherit' });
