// A ghost run's options (#1598): the reference drawn by one play at the display's scale, at the
// play's own quality, under its own folder; a live play held to it, or two live plays to each
// other; a plan overridden by the run; what would draw or judge in silence refused by name.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { benchOptions } from './options.ts'
import { GHOST_STEP_MS, ghostScenario, stridePathRefusal } from './ghostOptions.ts'
import { imagesPlayed } from './shots.ts'
import type { Scenario } from './scenario.ts'
import { GHOST_SETTINGS, TRUTH_SETTINGS } from '../truth/settings.ts'
import { capturedShots } from '../truth/record.ts'

const page = 'an-open-world-of-every-cost'

/** A path's scenario file: a still view of 4 frames, then 40 frames captured by a plan. */
function scenarioFile(t: TestContext, plan: object | null = { windows: [5], every: 10 }) {
  const dir = mkdtempSync(join(tmpdir(), 'ghost-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'walk.json')
  const walk = { name: 'walk', frames: 40, capture: true, ...(plan ? { shots: plan } : {}) }
  writeFileSync(
    file,
    JSON.stringify({
      name: 'walk',
      segments: [
        { name: 'start', frames: 4, stand: true, capture: true, shots: { every: 1 } },
        walk,
      ],
    }),
  )
  return file
}

/** `BENCH_QUALITY` set to `quality` for the test, given back after it. */
function atQuality(t: TestContext, quality: string) {
  const kept = process.env.BENCH_QUALITY
  process.env.BENCH_QUALITY = quality
  t.after(() =>
    kept === undefined ? delete process.env.BENCH_QUALITY : (process.env.BENCH_QUALITY = kept),
  )
}

test('a ghost reference is one play at the display’s scale, its settings the ghost’s, under its display’s folder', (t) => {
  atQuality(t, 'fine')
  const scenario = scenarioFile(t)
  const args = [page, '--scenario', scenario, '--display', '800x600@2', '--dirty']
  const drawn = benchOptions([...args, '--ghost', '--repeat', '3', '--scale', 'page'])
  assert.deepEqual(
    [drawn.truth, drawn.repeat, drawn.scale, drawn.ghost],
    [true, 1, '1', 'reference'],
  )
  assert.equal(drawn.reference, GHOST_SETTINGS)
  assert.match(
    drawn.truthDir,
    /\.mesure\/ghost\/an-open-world-of-every-cost-walk\/800x600@2\/\w{10}/,
  )
  assert.ok(drawn.timeoutS > 600, 'the play’s timeout covers its references’ holds')
  const judged = benchOptions([...args, '--ghost-from', 'out', '--scale', 'page'])
  assert.deepEqual(
    [judged.truth, judged.ghost, judged.ghostFrom, judged.scale],
    [false, 'judged', 'out', 'page'],
  )
  assert.equal(
    benchOptions([...args, '--ghost-aa', '--repeat', '1']).repeat,
    2,
    'two live plays at least',
  )
  assert.equal(benchOptions([...args, '--ghost-aa']).repeat, 3, 'the bench’s own count otherwise')
  assert.equal(benchOptions([...args, '--ghost-aa', '--repeat', '3']).repeat, 3)
  assert.equal(benchOptions([page, '--truth', '--dirty']).reference, TRUTH_SETTINGS)
})

test('a ghost run draws the references its plans ask, none of a still view; another run, its last frames', (t) => {
  atQuality(t, 'fine')
  const scenario = scenarioFile(t)
  const ghost = benchOptions([page, '--scenario', scenario, '--ghost', '--dirty']).scenario
  assert.deepEqual(capturedShots(ghost, true), [
    'walk-f00000',
    'walk-f00004',
    ...[5, 6, 7, 8, 9, 10, 11, 12, 13].map((frame) => `walk-f${String(frame).padStart(5, '0')}`),
    'walk-f00020',
    'walk-f00030',
  ])
  const override = ['--ghost-windows', '20', '--ghost-every', '25']
  const args = [page, '--scenario', scenario, '--ghost-from', 'out', ...override, '--dirty']
  const overridden = benchOptions(args).scenario
  assert.deepEqual(overridden.segments[1].shots, { windows: [20], every: 25 })
  assert.deepEqual(overridden.segments[0].shots, { every: 1 }, 'a still view keeps its every frame')
  assert.deepEqual(capturedShots(overridden, false), ['walk'], 'unplanned: the last frame')
})

test('a ghost run drawn or judged in silence is refused by name', (t) => {
  atQuality(t, 'fine')
  const scenario = scenarioFile(t)
  const run =
    (...more: string[]) =>
    () =>
      benchOptions([page, '--scenario', scenario, '--dirty', ...more])
  for (const beside of [
    ['--ghost-from', 'out'],
    ['--truth'],
    ['--truth-from', 'out'],
    ['--ab', 'A', 'B'],
    ['--dissect', 'pass'],
    ['--cpu-profile'],
    ['--no-capture'],
    ['--view', 'indirect-diffuse'],
    ['--world', '{"indirectLight":{}}'],
  ])
    assert.throws(run('--ghost', ...beside), /^Error: BENCH_GHOST: --ghost plays alone, not with/)
  for (const beside of [
    ['--view', 'indirect-diffuse'],
    ['--world', '{"indirectLight":{}}'],
  ])
    assert.throws(
      run('--ghost-from', 'out', ...beside),
      /^Error: BENCH_GHOST: --ghost-from plays alone/,
    )
  assert.throws(run('--ghost-windows', '20'), /^Error: BENCH_GHOST: --ghost-windows go with/)
  assert.throws(
    run('--ghost', '--ghost-tighten'),
    /--ghost-tighten lowers the thresholds a run held/,
  )
  assert.doesNotThrow(run('--ghost-from', 'out', '--ghost-tighten'))
  assert.throws(
    run('--ghost', '--ghost-windows', '35'),
    /BENCH_GHOST_SHOTS: walk: the window at 35/,
  )
  assert.throws(run('--ghost', '--ghost-every', '0'), /BENCH_GHOST_SHOTS: --ghost-every 0/)
  delete process.env.BENCH_QUALITY
  assert.throws(run('--ghost'), /^Error: BENCH_GHOST_QUALITY/)
  process.env.BENCH_QUALITY = 'ultra'
  assert.throws(run('--ghost-aa'), /^Error: BENCH_GHOST_QUALITY: .* \(given ultra\)/)
})

test('a ghost run of a scenario no moving segment of which declares a plan is refused by name', (t) => {
  atQuality(t, 'fine')
  const scenario = scenarioFile(t, null)
  assert.throws(
    () => benchOptions([page, '--scenario', scenario, '--ghost', '--dirty']),
    /^Error: BENCH_GHOST_SHOTS: walk captures no frame of a moving segment by a plan/,
  )
  assert.throws(
    () => benchOptions([page, '--scenario', scenario, '--ghost', '--ghost-every', '5', '--dirty']),
    /BENCH_GHOST_SHOTS: the scenario declares no shots to override/,
  )
})

test('a ghost run refuses a path drawn at another rate than the step its worlds live', () => {
  const walk = { name: 'walk', frames: 40, capture: true, shots: { windows: [5], every: 10 } }
  const paced = { name: 'paced', frames: 10, track: { fps: 60 } }
  const scenario = (track: object) =>
    ({ name: 'walk', segments: [walk, { ...paced, track }] }) as unknown as Scenario
  assert.throws(() => ghostScenario(scenario({ fps: 60 }), 'aa', {}), {
    message:
      /^BENCH_GHOST_STEP: a ghost run's world lives 8\.33 ms a frame; paced is drawn at 60 images a second$/,
  })
  assert.equal(ghostScenario(scenario({ fps: 120 }), 'aa', {}).segments.length, 2)
  assert.equal(GHOST_STEP_MS, 1000 / 120)
})

// Mutants, each red here: `--step-ms` still a ghost run's alone (`ghostMode` listing it among a
// plan's overrides); a segment counted in images, not display frames (`imagesPlayed` reading no
// stride); a parity path taken at a step it does not keep (`stridePathRefusal` reading no stride).
test('a plain play lives several display intervals a frame as a live ghost play does, a reference never', (t) => {
  const plain = (...more: string[]) => benchOptions([page, '--dirty', ...more]).stride
  assert.equal(plain(), 1)
  assert.equal(plain('--step-ms', '25'), 3)
  assert.equal(plain('--step-ms', '25', '--view', 'taa-motion'), 3)
  assert.throws(() => plain('--step-ms', '20'), /^Error: BENCH_GHOST_STEP: --step-ms 20/)
  atQuality(t, 'fine')
  const ghost = (...more: string[]) =>
    benchOptions([page, '--scenario', scenarioFile(t), '--dirty', '--step-ms', '25', ...more])
  assert.equal(ghost('--ghost-aa').stride, 3)
  assert.throws(() => ghost('--ghost'), /references are drawn at the display's step/)
  // A scenario counts the display's frames: a segment of 3 at 25 ms is one image.
  assert.deepEqual(
    [1, 3, 4, 40].map((frames) => imagesPlayed(frames, 3)),
    [1, 1, 2, 14],
  )
  assert.equal(imagesPlayed(40, 1), 40)
  const path = [{ name: 'still' }, { name: 'walk', track: {} }]
  assert.match(stridePathRefusal(3, path) ?? '', /^BENCH_GHOST_STEP: .* walk is a parity path/)
  assert.equal(stridePathRefusal(1, path), null)
  assert.equal(stridePathRefusal(3, [{ name: 'still' }]), null)
})
