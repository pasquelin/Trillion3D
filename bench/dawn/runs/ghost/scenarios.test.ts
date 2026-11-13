// The ghost scenarios of the mission's paths (#1598): each one reads as a scenario, its plans fit
// its segments, its still views stand and capture each frame, and its references stay within what
// a quarter of an hour draws (`../shots.ts`, the cost of a reference); and the thresholds kept
// beside them are each those of a page and of one of these paths.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { readThresholds } from '../../ghost/thresholds.ts'
import { thresholdsFile } from '../../report/ghostRun.ts'
import { readScenario } from '../scenario.ts'
import { withPlans } from '../shots.ts'
import { capturedShots } from '../../truth/record.ts'

/** The most references a path's plan asks: some 13 s each, a quarter of an hour with its frames. */
const MOST_REFERENCES = 60

/** A path's thresholds are kept beside the scenarios (`thresholdsFile`): told apart by their end. */
const THRESHOLDS = '.thresholds.json'
const kept = readdirSync(import.meta.dirname).filter((file) => file.endsWith('.json'))
const files = kept.filter((file) => !file.endsWith(THRESHOLDS))

test('the eight paths of the mission each have their scenario', () => {
  assert.deepEqual(files.map((file) => file.replace(/\.json$/, '')).sort(), [
    'bumpBlow',
    'fastStrafe',
    'forwardRun',
    'highOrbit',
    'rotation',
    'slowPan',
    'turn360',
    'wallSlidePush',
  ])
})

test('the thresholds kept beside the scenarios each read as thresholds, hold a limit, and are those of a page and of one of the paths, in the file the bench reads for both', () => {
  for (const file of kept.filter((name) => name.endsWith(THRESHOLDS))) {
    const thresholds = readThresholds(join(import.meta.dirname, file))
    assert.ok(files.includes(`${thresholds.path}.json`), `${file}: ${thresholds.path} is no path`)
    assert.equal(
      join(import.meta.dirname, file),
      thresholdsFile(thresholds.page, thresholds.path),
      `${file}: not the file its page and path are read from`,
    )
    assert.ok(Object.keys(thresholds.limits).length > 0, `${file}: no limit`)
  }
})

test('each scenario’s plans fit its segments, its still views capture each frame, its references a quarter of an hour', () => {
  for (const file of files) {
    const scenario = readScenario(join(import.meta.dirname, file))
    assert.equal(scenario.name, file.replace(/\.json$/, ''), `${file}: named after its file`)
    const segments = withPlans(scenario.segments, {})
    const moving = segments.filter(({ shots, stand }) => shots && !stand)
    assert.equal(moving.length, 1, `${file}: one moving segment captured by a plan`)
    for (const still of segments.filter(({ stand, capture }) => stand && capture))
      assert.deepEqual(still.shots, { every: 1 }, `${file}: ${still.name} captures each frame`)
    const references = capturedShots({ ...scenario, segments }, true).length
    assert.ok(references <= MOST_REFERENCES, `${file}: ${references} references`)
  }
})
