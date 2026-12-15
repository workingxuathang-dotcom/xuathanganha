// Runs every *.test.mjs here with a fixed number of files (Chromes) at a time: `node app/tests/run.mjs`.
// test.cmd calls this. TEST_CONCURRENCY=N overrides the measured default.
import { spawnSync } from 'node:child_process';

const N = Number(process.env.TEST_CONCURRENCY) || 4; // measured: 2, 3 and 4 all reliable, 4 the fastest
const r = spawnSync(process.execPath, ['--test', '--test-concurrency=' + N, import.meta.dirname], { stdio: 'inherit' });
if (r.error) console.error('Cannot start node --test: ' + r.error.message);
process.exit(r.status ?? 1);
