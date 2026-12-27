#!/usr/bin/env node
/**
 * Syncs or verifies vendored TaskFlow contracts (`packages/domain`, `packages/schemas`,
 * `packages/theme`, `contracts/openapi.json`) pinned to `contracts/UPSTREAM_COMMIT`.
 *
 * Usage:
 *   node scripts/sync-contracts.mjs --check          # Verify integrity of vendored contracts
 *   TASKFLOW_UPSTREAM_DIR=/path/to/repo node scripts/sync-contracts.mjs
 */
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const commitFile = resolve(root, 'contracts/UPSTREAM_COMMIT');
const checkOnly = process.argv.includes('--check');

const REQUIRED_PATHS = [
  'contracts/UPSTREAM_COMMIT',
  'contracts/openapi.json',
  'packages/domain/src/index.ts',
  'packages/schemas/src/index.ts',
  'packages/schemas/src/generated/api-types.ts',
  'packages/schemas/src/generated/api-responses.ts',
  'packages/theme/tokens.json',
];

function verifyVendoredIntegrity() {
  for (const rel of REQUIRED_PATHS) {
    const abs = resolve(root, rel);
    if (!existsSync(abs)) {
      console.error(`Missing vendored contract artifact: ${rel}`);
      process.exit(1);
    }
  }

  const commit = readFileSync(commitFile, 'utf8').trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    console.error(
      `contracts/UPSTREAM_COMMIT must contain a full 40-char git SHA, got: "${commit}"`,
    );
    process.exit(1);
  }

  const openapi = JSON.parse(readFileSync(resolve(root, 'contracts/openapi.json'), 'utf8'));
  if (!openapi?.openapi || !openapi?.paths || !openapi?.components?.schemas) {
    console.error('contracts/openapi.json is missing required OpenAPI fields.');
    process.exit(1);
  }

  console.log(`Vendored contracts OK (pinned to taskflow-enterprise@${commit.slice(0, 8)}).`);
}

if (checkOnly) {
  verifyVendoredIntegrity();
  process.exit(0);
}

const upstreamDir = process.env.TASKFLOW_UPSTREAM_DIR;
if (!upstreamDir || !existsSync(upstreamDir)) {
  console.error(
    'Set TASKFLOW_UPSTREAM_DIR to a local checkout of stefanf81/taskflow-enterprise to sync.',
  );
  process.exit(1);
}

const upstreamCommit = execFileSync('git', ['-C', upstreamDir, 'rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim();

const copies = [
  ['shared/domain', 'packages/domain'],
  ['shared/schemas', 'packages/schemas'],
  ['shared/theme', 'packages/theme'],
];

for (const [srcRel, dstRel] of copies) {
  const src = resolve(upstreamDir, srcRel);
  const dst = resolve(root, dstRel);
  rmSync(dst, { recursive: true, force: true });
  cpSync(src, dst, {
    recursive: true,
    filter: (p) => !p.includes('node_modules') && !p.includes('/dist'),
  });
}

cpSync(resolve(upstreamDir, 'api/openapi.json'), resolve(root, 'contracts/openapi.json'));
writeFileSync(commitFile, `${upstreamCommit}\n`, 'utf8');

verifyVendoredIntegrity();
console.log('Run `npm run theme:build && npm run test:all` to verify after syncing.');
