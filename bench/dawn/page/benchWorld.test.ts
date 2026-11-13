// A page's world in the bench is made at the quality a run asks before the page's script goes on:
// a setting the page makes of a group set over the preset keeps its value — made with the world or
// written after it —, the group's other settings take its level, the settings `BENCH_WORLD` names
// hold over both, and a group `BENCH_WORLD` names that the world lacks is refused by name. The
// world here is the engine's own settings as `createWorld` makes them of the options
// (`worldSwitches`), with no session.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldSwitches } from '../../../packages/sdk-browser/src/session/world/switches.ts'
import type { WorldOptions } from '../../../packages/sdk-browser/src/session/world/options.ts'
import { benchWorld } from './benchWorld.ts'

/** The engine's world settings made of `options`: their registry, families and quality. */
function make(_target: unknown, options: Record<string, unknown>) {
  const runtime = { explorer: null, settingsRead: false, invalidate() {} }
  return worldSwitches(options as WorldOptions, () => runtime, { last: null })
}
type Made = ReturnType<typeof make> & Record<string, unknown>

/** The line the site play prints for a browser that ran its shadows at `fine`, the rest at `max`. */
const BROWSER = { BENCH_QUALITY: 'max', BENCH_QUALITY_GROUPS: '{"shadows":"fine"}' }

test('a page’s setting of a group set over the preset keeps its value, made with the world or after it', () => {
  const world = benchWorld(make, ['view', { shadowNearLevels: 2 }], BROWSER) as Made
  const { settings, quality } = world
  assert.deepEqual([quality.get('shadows'), quality.get('textures')], ['fine', 'max'])
  assert.equal(settings.get('shadowNearLevels'), 2, 'the page’s, made with the world')
  assert.equal(settings.get('shadowDistanceScale'), 0.85, 'the group’s level, the page’s none')
  world.shadows = { shadowOverlapScale: 0.5 }
  assert.equal(settings.get('shadowOverlapScale'), 0.5, 'the page’s, written after the world')
})

test('the settings BENCH_WORLD names hold over the page’s and the levels; a group the world lacks is refused', () => {
  const env = { ...BROWSER, BENCH_WORLD: '{"shadows":{"shadowNearLevels":6}}' }
  const world = benchWorld(make, ['view', { shadowNearLevels: 2 }], env) as Made
  assert.equal(world.settings.get('shadowNearLevels'), 6)
  assert.throws(() => benchWorld(make, ['view', {}], { BENCH_WORLD: '{"nothing":{}}' }), {
    message: 'BENCH_WORLD: the world has no setting group nothing',
  })
})

test('a run that asks the deterministic mode makes the world on its step, a page’s own step holding over it', () => {
  const asked: Record<string, unknown>[] = []
  const keep = (_target: unknown, options: Record<string, unknown>) => (
    asked.push(options),
    make(_target, options)
  )
  benchWorld(keep, ['view', {}], { BENCH_FIXED_STEP_MS: String(1000 / 120) })
  benchWorld(keep, ['view', { fixedTimeStep: 20 }], { BENCH_FIXED_STEP_MS: '8' })
  benchWorld(keep, ['view', {}], {})
  assert.deepEqual(
    asked.map(({ fixedTimeStep }) => fixedTimeStep),
    [1000 / 120, 20, undefined],
  )
})
