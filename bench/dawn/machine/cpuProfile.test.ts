// The profiled play's CPU by area: each function's own time summed in the engine's area it lies in,
// whichever package holds it, and per image profiled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { areaOf, areaTimes } from './cpuProfile.ts'

test('a function lies in its folder under src/, a site’s in its folder, the rest by kind', () => {
  const audio = 'packages/sdk-browser/src/modules/audio/voice.ts:12'
  assert.equal(areaOf('step', audio), 'modules/audio')
  assert.equal(areaOf('step', 'packages/sdk-core/src/modules/audio/engine.ts:3'), 'modules/audio')
  assert.equal(
    areaOf('drive', 'packages/sdk-browser/src/physics/vehicles/wheels/tyre.ts:40'),
    'physics/vehicles',
  )
  assert.equal(areaOf('post', 'packages/sdk-browser/src/physics/physicsLink.ts:9'), 'physics')
  assert.equal(areaOf('createWorld', 'packages/sdk-browser/src/index.ts:1'), 'index')
  assert.equal(
    areaOf('mark', '.mesure/engine/12-HEAD/packages/sdk-browser/src/modules/marks/markFrame.ts:5'),
    'modules/marks',
    "a commit's export as its checkout",
  )
  assert.equal(areaOf('tick', '../../Site/site/examples/chase/game.ts:241'), 'site/chase')
  assert.equal(areaOf('(anonymous)', '../../Site/site/examples/engine.ts:14'), 'site/page')
  assert.equal(areaOf('hookAfter', 'bench/dawn/page/hook.ts:18'), 'bench')
  assert.equal(areaOf('emit', 'node:events:500'), '(node)')
  assert.equal(areaOf('(garbage collector)', ''), '(garbage collector)')
  assert.equal(areaOf('f', 'wasm://wasm/abc:1'), '(wasm)')
  assert.equal(areaOf('f', '.mesure/out/bench-gpu/pages/a-1.mjs:1'), 'other')
})

test('the areas sum their functions’ own time, per image, the largest first', () => {
  const at = (where: string, selfMs: number) => ({ name: 'f', where, selfMs, totalMs: selfMs })
  const areas = areaTimes(
    [
      at('packages/sdk-core/src/modules/audio/a.ts:1', 30),
      at('packages/sdk-browser/src/modules/audio/b.ts:1', 10),
      at('packages/sdk-browser/src/frame/render/c.ts:1', 50),
    ],
    100,
  )
  assert.deepEqual(areas, [
    { area: 'frame/render', selfMs: 50, perImageMs: 0.5 },
    { area: 'modules/audio', selfMs: 40, perImageMs: 0.4 },
  ])
  assert.deepEqual(areaTimes([at('', 5)], 0), [{ area: 'f', selfMs: 5, perImageMs: 0 }])
})
