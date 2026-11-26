#!/usr/bin/env node
// token-radar-01 entry point.
//
// Runs under Node 22 with no dependencies. The grader mounts the sealed snapshot at
// /input/snapshot.json and reads its results out of /output. Locally, --input and --output
// (or MAKEFUN_OUTPUT_DIR) stand in for those two mounts.
//
// The work happens in four moves:
//   1. read and validate the snapshot (lib/model.ts: parseSnapshot)
//   2. fit the comparables and score every rankable protocol (buildRadar)
//   3. refuse to write a board the gate would reject (boardIssue)
//   4. write board.json, the dashboard's data.js, the dashboard and screenshots, and the dossier
//
// The dashboard is plain HTML, CSS and one script with no framework and no network access:
// it reads window.RADAR out of data.js, which is written from the same board, so the page
// and board.json cannot disagree.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

// ---------------------------------------------------------------------------------------------
// The gate's own numbers. Changing them here does not change what the grader enforces, so they
// are named once and read from one place.
// ---------------------------------------------------------------------------------------------

const GATE = {
  textMaxBytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
  /** A screenshot's file name: letters, digits and . _ -, not starting with a dot. */
  imageName: /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/,
  /** The gate hands in three views: the board, a detail view, a filtered view. */
  minScreenshots: 3,
};

// ---------------------------------------------------------------------------------------------
// Arguments. Everything optional: with no flags at all the program behaves exactly as the
// grader runs it.
// ---------------------------------------------------------------------------------------------

/** The value after `--name`, `--name=value`, or `fallback` when absent. */
function flag(name: string, fallback: string): string {
  const argv = process.argv;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === `--${name}`) return argv[i + 1] ?? fallback;
    if (a.startsWith(`--${name}=`)) return a.slice(name.length + 3);
  }
  return fallback;
}

const inputPath = flag('input', '/input');
const snapshotFile = inputPath.endsWith('.json') ? inputPath : join(inputPath, 'snapshot.json');
const outputDir = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const repoRoot = dirname(fileURLToPath(import.meta.url));

/** Stop with a message on stderr: the grader reads a non-zero exit as a refusal, not a crash. */
function stop(code: number, message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

// ---------------------------------------------------------------------------------------------
// 1. The snapshot.
// ---------------------------------------------------------------------------------------------

if (!existsSync(snapshotFile)) {
  stop(
    2,
    `no snapshot at ${snapshotFile}: pass --input <snapshot.json|directory>, or mount the sealed /input`,
  );
}

let snapshotText: string;
try {
  snapshotText = readFileSync(snapshotFile, 'utf8');
} catch (error) {
  stop(2, `cannot read ${snapshotFile}: ${(error as Error).message}`);
}

let snapshot;
try {
  snapshot = parseSnapshot(snapshotText);
} catch (error) {
  stop(2, `${snapshotFile} is not the snapshot this model reads: ${(error as Error).message}`);
}

// ---------------------------------------------------------------------------------------------
// 2. The model.
// ---------------------------------------------------------------------------------------------

const { board, radar } = buildRadar(snapshot);

// ---------------------------------------------------------------------------------------------
// 3. The gate. A board the grader would reject is never written: failing here says why.
// ---------------------------------------------------------------------------------------------

const refusal = boardIssue(board, snapshot);
if (refusal !== null) {
  stop(1, `the model produced a board the gate refuses: ${refusal}`);
}

// ---------------------------------------------------------------------------------------------
// 4. The output.
// ---------------------------------------------------------------------------------------------

mkdirSync(outputDir, { recursive: true });

writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board }, null, 0)}\n`);
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

/** Copy the regular, non-hidden files of one directory into another, returning their names. */
function copyFlat(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from).filter((name) => !name.startsWith('.'));
  const copied: string[] = [];
  for (const name of names) {
    const source = join(from, name);
    if (!statSync(source).isFile()) continue;
    copyFileSync(source, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashboardFiles = copyFlat(join(repoRoot, 'dashboard'), join(outputDir, 'dashboard'));

const screenshots = copyFlat(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'));
if (screenshots.length < GATE.minScreenshots) {
  stop(
    1,
    `screenshots/ holds ${screenshots.length} image${screenshots.length === 1 ? '' : 's'} and the gate ` +
      `wants ${GATE.minScreenshots}: the board, a detail view, and a filtered view`,
  );
}
for (const name of screenshots) {
  if (!GATE.imageName.test(name)) {
    stop(1, `screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with a dot`);
  }
}

// The dossier last: the grader rebuilds it from this output directory and compares bytes.
writeFileSync(
  join(outputDir, 'dossier.json'),
  buildDossier(outputDir, {
    text_max_bytes: GATE.textMaxBytes,
    screenshots: GATE.screenshots,
    dashboard: GATE.dashboard,
  }),
);

// ---------------------------------------------------------------------------------------------
// Report, on one line each, so a run is readable in a log.
// ---------------------------------------------------------------------------------------------

const early = radar.early_size;
process.stdout.write(
  [
    `token radar: ${snapshot.protocols.length} protocols read, ${snapshot.watchlist.length} on the watchlist`,
    `token radar: ${board.length} rows ranked (${early} below the floor, ${radar.live_size} live tokens set aside)`,
    `token radar: comparables n=${radar.fit.n}, slope ${radar.fit.slope.toFixed(3)}, R2 ${radar.fit.r2.toFixed(3)}`,
    `token radar: wrote board.json, data.js, dashboard (${dashboardFiles.length} files), screenshots (${screenshots.length}) and dossier.json to ${outputDir}`,
    '',
  ].join('\n'),
);
