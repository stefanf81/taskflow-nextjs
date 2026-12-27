#!/usr/bin/env node
import { cpSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const standaloneDir = resolve(root, '.next/standalone');
const serverEntry = resolve(standaloneDir, 'server.js');

if (!existsSync(serverEntry)) {
  console.error('Standalone build not found. Run `npm run build` first.');
  process.exit(1);
}

cpSync(resolve(root, 'public'), resolve(standaloneDir, 'public'), { recursive: true, force: true });
cpSync(resolve(root, '.next/static'), resolve(standaloneDir, '.next/static'), {
  recursive: true,
  force: true,
});

const child = spawn(process.execPath, [serverEntry], {
  cwd: standaloneDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    HOSTNAME: process.env.HOSTNAME ?? '127.0.0.1',
    PORT: process.env.PORT ?? '3000',
  },
});

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
