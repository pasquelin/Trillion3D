import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { changedSteps, gateScript, MATERIAL_READS_SCRIPT, pushSteps } from './changed-steps.ts'
import { TREE_GATES } from './validate-steps.ts'
import { goldenChecks } from '../native/golden-checks.ts'

// Behaviour: a gate run by its name has its script where the name says: a gate that moves fails here,
// not in the middle of `check:changed`.
test('every gate run by its name has its script', () => {
  for (const gate of [...TREE_GATES, 'check:unused']) assert.ok(existsSync(gateScript(gate)), gate)
})

// Behaviour: the native step runs for a Rust source, the message catalogue the compiler embeds, and
// not a golden value alone (only the golden step reads it); a TypeScript change leaves it out.
test('the native step follows the files the crates build from or read', () => {
  for (const file of [
    'packages/math/rust/src/geometry/aabb.rs',
    'packages/sdk-node/src/messages/messages.json',
  ])
    assert.ok(changedSteps([file], [file], 0).includes('rust'), file)
  const golden = 'packages/math/golden/quantize.json'
  const steps = changedSteps([golden], [golden], 0)
  assert.ok(!steps.includes('rust') && steps.includes('golden'))
  const typescript = 'packages/math/src/index.ts'
  assert.ok(!changedSteps([typescript], [typescript], 0).includes('rust'))
})

// Behaviour: the probe of what each kind of material reads, minutes long, runs where a change reaches
// it, before the tests, and nowhere else.
test('the material reads are checked where a change reaches their probe alone', () => {
  const file = 'packages/sdk-browser/src/materials/table/materialRecord.ts'
  assert.ok(!changedSteps([file], [file], 3).includes('check:material-reads'))
  const steps = changedSteps([file], [file], 3, true)
  assert.ok(steps.indexOf('check:material-reads') < steps.indexOf('tests'))
  assert.ok(existsSync(MATERIAL_READS_SCRIPT))
})

// Behaviour: a changed reference value runs the golden tests that read it — the crates whose
// `golden_twins` test names it and the TypeScript tests that assert it — and no other.
test('a changed reference value runs the golden tests that read it', () => {
  const file = 'packages/math/golden/grid.json'
  assert.ok(changedSteps([file], [file], 0).includes('golden'))
  const sources: Record<string, string> = {
    'packages/page-codec-wasm/src/golden/grid.rs': 'Twin {\n    file: "grid",',
    'packages/math/rust/src/golden/tests.rs': 'Twin { file: "acos",',
    'packages/sdk-browser/src/geometry/runtime/cutGrid.golden.test.ts':
      "assertGolden('grid', 'tile_log2'",
    'packages/math/src/float/trig.golden.test.ts': "assertGolden('acos', 'acos'",
  }
  assert.deepEqual(
    goldenChecks([file], Object.keys(sources), (path) => sources[path]),
    {
      crates: ['packages/page-codec-wasm'],
      tests: ['packages/sdk-browser/src/geometry/runtime/cutGrid.golden.test.ts'],
    },
  )
  assert.deepEqual(goldenChecks(['packages/math/src/index.ts'], Object.keys(sources)), {
    crates: [],
    tests: [],
  })
})

// Behaviour: a tracked file deleted in the working tree is skipped, not read.
test('a candidate deleted in the working tree is no crash', () => {
  const sources: Record<string, string> = {
    'packages/math/rust/src/golden/tests.rs': 'Twin { file: "grid",',
    'packages/math/src/gone.golden.test.ts': "assertGolden('grid', 'tile'",
  }
  assert.deepEqual(
    goldenChecks(['packages/math/golden/grid.json'], Object.keys(sources), (path) =>
      path === 'packages/math/src/gone.golden.test.ts' ? null : sources[path],
    ),
    { crates: ['packages/math/rust'], tests: [] },
  )
})

// Behaviour: a reference file is found whatever its name holds — a dash, a dot —, the name matched
// as written, never as a pattern.
test('a reference file of any name runs the golden tests that read it', () => {
  const sources: Record<string, string> = {
    'packages/math/rust/src/golden/tests.rs': 'Twin { file: "page-grid.v2",',
    'packages/math/src/grid.golden.test.ts': "assertGolden('page-grid.v2', 'tile'",
    'packages/math/src/other.golden.test.ts': "assertGolden('page-gridXv2', 'tile'",
  }
  assert.deepEqual(
    goldenChecks(
      ['packages/math/golden/page-grid.v2.json'],
      Object.keys(sources),
      (path) => sources[path],
    ),
    {
      crates: ['packages/math/rust'],
      tests: ['packages/math/src/grid.golden.test.ts'],
    },
  )
})

// Behaviour: several changed reference files read each candidate once, every name tested against
// it at once.
test('several changed reference files read each candidate once', () => {
  const sources: Record<string, string> = {
    'packages/page-codec-wasm/src/golden/grid.rs': 'Twin {\n    file: "grid",',
    'packages/math/rust/src/golden/tests.rs': 'Twin { file: "acos",',
    'packages/sdk-browser/src/geometry/runtime/cutGrid.golden.test.ts':
      "assertGolden('grid', 'tile_log2'",
    'packages/math/src/float/trig.golden.test.ts': "assertGolden('acos', 'acos'",
  }
  const reads: string[] = []
  const changed = ['packages/math/golden/grid.json', 'packages/math/golden/acos.json']
  const checks = goldenChecks(changed, Object.keys(sources), (path) => {
    reads.push(path)
    return sources[path]
  })
  assert.deepEqual(checks, {
    crates: ['packages/page-codec-wasm', 'packages/math/rust'],
    tests: Object.keys(sources).filter((file) => file.endsWith('.golden.test.ts')),
  })
  assert.deepEqual(reads.toSorted(), Object.keys(sources).toSorted())
})

// Behaviour: what an engine module keeps is read where an engine source changed — deleted too, which
// can leave a name of the baseline nothing writes — or the gate's reading or its baseline did, never
// for another script, a test or a fixture alone.
test('the held-state gate follows the engine sources, its reading and its baseline', () => {
  const engine = 'packages/sdk-browser/src/frame/frameRecord.ts'
  assert.ok(changedSteps([engine], [engine], 0).includes('check:held'))
  assert.ok(changedSteps([engine], [], 0).includes('check:held'), 'deleted')
  for (const gate of [
    'scripts/check/check-held-baseline.json',
    'scripts/check/check-held.ts',
    'tsconfig.browser.json',
  ])
    assert.ok(changedSteps([gate], [gate], 0).includes('check:held'), gate)
  for (const alone of [
    'scripts/check/changed-steps.ts',
    'packages/sdk-browser/src/frame/frameRecord.test.ts',
    'packages/sdk-browser/src/frame/frameRecord.fixture.ts',
  ])
    assert.ok(!changedSteps([alone], [alone], 0).includes('check:held'), alone)
})

test('the scene caches the tests read come first, and only when tests run', () => {
  // A worktree without the native compiler ran the selected tests all the same, and they failed
  // one by one on the missing caches, twenty minutes on: the gate stops at this first step instead.
  const file = 'packages/sdk-core/src/x.ts'
  assert.equal(changedSteps([file], [file], 3)[0], 'compile:caches')
  assert.ok(!changedSteps([file], [file], 0).includes('compile:caches'), 'no test, no cache')
})

test('a push runs the gates of the changed files alone, never one that builds or reads the whole tree', () => {
  // A push of one commit held the machine more than half an hour, and the remote closed its
  // connection before the hook ended: the build, the types, the duplicates are the CI's.
  const files = ['packages/sdk-core/src/x.ts', 'packages/math/rust/src/x.rs']
  assert.deepEqual(pushSteps(changedSteps(files, files, 3, true)), [
    'check:lines',
    'format',
    'lint',
    'check:cohesion',
  ])
})

test('the list of slow tests is checked when it or a test file changes, deleted ones included', () => {
  const steps = (changed: string, existing = [changed]) => changedSteps([changed], existing, 0)
  assert.ok(steps('scripts/check/slow-tests.json').includes('check:slow-tests'))
  assert.ok(steps('packages/math/src/gone.test.ts', []).includes('check:slow-tests'))
  assert.ok(!steps('packages/math/src/some.ts').includes('check:slow-tests'))
})
