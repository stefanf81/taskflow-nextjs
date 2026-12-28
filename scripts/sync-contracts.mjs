#!/usr/bin/env node
/**
 * Syncs or verifies vendored TaskFlow contracts (`packages/domain`, `packages/schemas`,
 * `packages/theme`, `contracts/openapi.json`) pinned to `contracts/UPSTREAM_COMMIT` and
 * checksummed in `contracts/CHECKSUMS.json`.
 *
 * Usage:
 *   node scripts/sync-contracts.mjs --check          # Verify integrity & SHA-256 checksums
 *   TASKFLOW_UPSTREAM_DIR=/path/to/repo node scripts/sync-contracts.mjs --check  # Also diff upstream
 *   TASKFLOW_UPSTREAM_DIR=/path/to/repo node scripts/sync-contracts.mjs          # Re-sync & hash
 */
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const commitFile = resolve(root, 'contracts/UPSTREAM_COMMIT');
const checksumsFile = resolve(root, 'contracts/CHECKSUMS.json');
const checkOnly = process.argv.includes('--check');

const VENDORED_TARGETS = [
  ['shared/domain', 'packages/domain'],
  ['shared/schemas', 'packages/schemas'],
  ['shared/theme', 'packages/theme'],
];

const REQUIRED_PATHS = [
  'contracts/UPSTREAM_COMMIT',
  'contracts/CHECKSUMS.json',
  'contracts/openapi.json',
  'packages/domain/src/index.ts',
  'packages/schemas/src/index.ts',
  'packages/schemas/src/generated/api-types.ts',
  'packages/schemas/src/generated/api-responses.ts',
  'packages/theme/tokens.json',
];

function sha256File(absPath) {
  return createHash('sha256').update(readFileSync(absPath)).digest('hex');
}

function collectFiles(baseDir, relDir, out) {
  const absDir = resolve(baseDir, relDir);
  if (!existsSync(absDir)) return;
  for (const entry of readdirSync(absDir).sort()) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.DS_Store') continue;
    const childRel = posix.join(relDir, entry);
    const childAbs = resolve(baseDir, childRel);
    const st = statSync(childAbs);
    if (st.isDirectory()) {
      collectFiles(baseDir, childRel, out);
    } else if (st.isFile()) {
      out[childRel] = sha256File(childAbs);
    }
  }
}

function computeVendoredChecksums() {
  const files = {};
  files['contracts/openapi.json'] = sha256File(resolve(root, 'contracts/openapi.json'));
  for (const [, dstRel] of VENDORED_TARGETS) {
    collectFiles(root, dstRel, files);
  }
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
}

function computeUpstreamChecksums(upstreamDir) {
  const files = {};
  files['contracts/openapi.json'] = sha256File(resolve(upstreamDir, 'api/openapi.json'));
  for (const [srcRel, dstRel] of VENDORED_TARGETS) {
    const raw = {};
    collectFiles(upstreamDir, srcRel, raw);
    for (const [key, hash] of Object.entries(raw)) {
      const suffix = relative(srcRel, key).split('\\').join('/');
      files[posix.join(dstRel, suffix)] = hash;
    }
  }
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
}

function verifyChecksumsMatch(expected, actual, label) {
  const errors = [];
  for (const [file, hash] of Object.entries(expected)) {
    if (!(file in actual)) {
      errors.push(`Missing file (${label}): ${file}`);
    } else if (actual[file] !== hash) {
      errors.push(`Checksum mismatch (${label}): ${file}`);
    }
  }
  for (const file of Object.keys(actual)) {
    if (!(file in expected)) {
      errors.push(`Unexpected extra file (${label}): ${file}`);
    }
  }
  if (errors.length > 0) {
    for (const err of errors) console.error(err);
    process.exit(1);
  }
}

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

  const manifest = JSON.parse(readFileSync(checksumsFile, 'utf8'));
  if (manifest.commit !== commit || typeof manifest.files !== 'object' || !manifest.files) {
    console.error('contracts/CHECKSUMS.json is out of sync with contracts/UPSTREAM_COMMIT.');
    process.exit(1);
  }

  const actual = computeVendoredChecksums();
  verifyChecksumsMatch(manifest.files, actual, 'CHECKSUMS.json');

  const upstreamDir = process.env.TASKFLOW_UPSTREAM_DIR?.trim();
  if (upstreamDir) {
    if (!existsSync(upstreamDir)) {
      console.error(`TASKFLOW_UPSTREAM_DIR does not exist: ${upstreamDir}`);
      process.exit(1);
    }
    const upstreamHead = execFileSync('git', ['-C', upstreamDir, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
    if (upstreamHead !== commit) {
      console.error(
        `Upstream checkout HEAD (${upstreamHead}) does not match contracts/UPSTREAM_COMMIT (${commit}).`,
      );
      process.exit(1);
    }
    const upstreamFiles = computeUpstreamChecksums(upstreamDir);
    verifyChecksumsMatch(upstreamFiles, actual, 'upstream checkout');
  }

  console.log(
    `Vendored contracts OK (${Object.keys(actual).length} files verified against taskflow-enterprise@${commit.slice(0, 8)}).`,
  );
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

for (const [srcRel, dstRel] of VENDORED_TARGETS) {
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

const manifest = {
  commit: upstreamCommit,
  files: computeVendoredChecksums(),
};
writeFileSync(checksumsFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

verifyVendoredIntegrity();
console.log('Run `npm run theme:build && npm run test:all` to verify after syncing.');
