// The ghost scenarios of the mission's paths (#1598): each one reads as a scenario, its plans fit
// its segments, its still views stand and capture each frame, and its references stay within what
// a quarter of an hour draws (`../shots.ts`, the cost of a reference).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { readScenario } from '../scenario.ts'
import { withPlans } from '../shots.ts'
import { capturedShots } from '../../truth/record.ts'

/** The most references a path's plan asks: some 13 s each, a quarter of an hour with its frames. */
const MOST_REFERENCES = 60

const files = readdirSync(import.meta.dirname).filter((file) => file.endsWith('.json'))

test('the eight paths of the mission each have their scenario', () => {
  assert.deepEqual(
    files.map((file) => file.replace(/\.json$/, '')).sort(),
    [
      'bumpBlow',
      'fastStrafe',
      'forwardRun',
      'highOrbit',
      'rotation',
      'slowPan',
      'turn360',
      'wallSlidePush',
    ],
  )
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
