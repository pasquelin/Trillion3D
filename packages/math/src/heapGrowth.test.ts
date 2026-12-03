import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { SAMPLES } from './heapGrowth.fixture.ts'

const fixture = new URL('./heapGrowth.fixture.ts', import.meta.url).href
/** A file started alone: its optimiser compiles in the background, where the engine's test flag
 *  `--concurrent-recompilation-delay` holds every compile a tenth of a second, as a loaded
 *  machine's busy cores do: compiles are asked faster than they end, and the background's queue
 *  fills. `K` functions, more than that queue holds, each of its own source: each has its own
 *  code, so its own compile. The body reaches them all from one call site, which the optimiser
 *  compiles as a plain call, inlining none of them into the body: each call runs that function's
 *  own code, whose lower tiers box the numbers it makes and whose optimised code boxes none. */
const probe = `
  import { grown } from ${JSON.stringify(fixture)};
  const K = 12;
  const acc = { v: 0.5 };
  const fns = Array.from({ length: K }, (_, k) => new Function(
    'acc',
    'return function f' + k + '(i) { const x = i * 1.5; acc.v = x + ' + k + '.25 }',
  )(acc));
  const body = (i) => { for (let k = 0; k < K; k++) fns[k](i) };
  const background = new Function('return %IsConcurrentRecompilationSupported()')();
  console.log(JSON.stringify({ background, bytes: grown(body) }));`

test('functions a slow background compiler has not reached are compiled before the measure', () => {
  // A minute bounds the probe, a second's work: a wait that never ends fails here, not the suite.
  const run = spawnSync(
    process.execPath,
    [
      '--concurrent-recompilation-delay=100',
      '--experimental-strip-types',
      '--input-type=module',
      '-e',
      probe,
    ],
    { encoding: 'utf8', timeout: 60_000 },
  )
  assert.equal(run.status, 0, run.error?.message ?? run.stderr)
  const { background, bytes } = JSON.parse(run.stdout) as { background: boolean; bytes: number }
  // Read from the engine: a child that compiled on its own thread would fill no queue, and its
  // bytes would pass whatever the warm-up does.
  assert.ok(background, 'the probe compiles in the background')
  assert.ok(bytes < SAMPLES, `a slow background compiler: ${bytes} bytes over ${SAMPLES} runs`)
})
