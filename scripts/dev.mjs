import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function startNodeScript(name, scriptPath, args) {
  const child = spawn(process.execPath, [scriptPath, ...args], {
    cwd: rootDir,
    stdio: 'inherit',
    env: process.env,
  });

  child.on('error', (err) => {
    console.error(`[${name}] Failed to start:`, err.message);
  });

  return child;
}

const serverProc = startNodeScript(
  'server',
  path.join(rootDir, 'node_modules/tsx/dist/cli.mjs'),
  ['server/src/index.ts']
);
const clientProc = startNodeScript(
  'client',
  path.join(rootDir, 'node_modules/vite/bin/vite.js'),
  ['--config', 'client/vite.config.ts']
);

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (!serverProc.killed) serverProc.kill();
  if (!clientProc.killed) clientProc.kill();
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

serverProc.on('exit', (code) => {
  if (!shuttingDown && code !== null && code !== 0) shutdown(code);
});
clientProc.on('exit', (code) => {
  if (!shuttingDown && code !== null && code !== 0) shutdown(code);
});
