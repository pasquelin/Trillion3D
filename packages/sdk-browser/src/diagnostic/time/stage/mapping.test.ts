import test from 'node:test'
import assert from 'node:assert/strict'
import { addGpuPasses, directLightTimings, gpuPassBlockOf, gpuPassStageOf } from './mapping.ts'
import { WEBGPU_STAGES } from './passDeclaration.ts'
import type { GpuPassTimings } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { referenceDirectLightTimings } from '../../../../../../bench/oracles/browser/stage-profile.ts'
import {
  GRASS_BLADES_PASS_PREFIX,
  GRASS_BLADES_PUSH_FIELD_PASS,
  GRASS_BLADES_SHADOW_PASS,
  LIGHT_TILES_PASS,
  PAGED_SHADOW_PASS_PREFIX,
  SURFACE_COLOUR_PASS,
} from './passLabels.ts'

/** A pass of the paged shadow maps: timed with the Shadows stage by its family's prefix. */
const PAGED_SHADOW_PASS = `${PAGED_SHADOW_PASS_PREFIX}pass`

function sample(passes: GpuPassTimings['passes']): GpuPassTimings {
  return { frame: 1, totalMs: null, passes }
}

function collect(s: GpuPassTimings | null | undefined) {
  const deposits: Array<[string, number]> = []
  addGpuPasses(s, (at, ms) => deposits.push([WEBGPU_STAGES[at], ms]))
  return deposits
}

// Each case: the passes of a sample, then the deposits its stages take.
for (const [name, passes, deposits] of [
  [
    'two passes of the same stage sum into one deposit',
    [
      { name: 'Trillion3D visibility primary', gpuMs: 1 },
      { name: 'Trillion3D visibility secondary', gpuMs: 2 },
    ],
    [['geometry', 3]],
  ],
  [
    'a pass with an unknown label joins no stage',
    [
      { name: 'never-seen pass', gpuMs: 5 },
      { name: 'Trillion3D visibility primary', gpuMs: 1 },
    ],
    [['geometry', 1]],
  ],
  [
    'an unmeasured pass after a measured one invalidates the whole stage, never a partial sum',
    [
      { name: 'Trillion3D visibility primary', gpuMs: 1 },
      { name: 'Trillion3D visibility secondary', gpuMs: null },
    ],
    [],
  ],
  [
    'an unmeasured pass before a measured one invalidates the whole stage',
    [
      { name: 'Trillion3D visibility secondary', gpuMs: null },
      { name: 'Trillion3D visibility primary', gpuMs: 1 },
    ],
    [],
  ],
  [
    // A tiled GPU skips an empty pass (`unwritten-timestamps`): it ran nothing.
    'a pass the driver skipped counts 0 on its stage, never voiding it',
    [
      { name: 'Trillion3D visibility primary', gpuMs: 1 },
      { name: 'Trillion3D visibility secondary', gpuMs: null, reason: 'unwritten-timestamps' },
    ],
    [['geometry', 1]],
  ],
  [
    'the three transparent passes sum onto their stage, never onto geometry',
    [
      { name: 'Trillion3D transparents', gpuMs: 2 },
      { name: 'Trillion3D blend responsiveness', gpuMs: 3 },
      { name: 'Trillion3D transparent compaction', gpuMs: 1 },
    ],
    [['transparents', 6]],
  ],
] as [string, GpuPassTimings['passes'], [string, number][]][])
  test(name, () => assert.deepEqual(collect(sample(passes)), deposits))

test('an unknown label names no stage', () => {
  assert.equal(gpuPassStageOf('never-seen pass'), undefined)
})

test("the grass blades' passes are filed with the geometry, never unclassified", () => {
  for (const pass of ['seed', 'draw', 'seal']) {
    assert.equal(gpuPassStageOf(`${GRASS_BLADES_PASS_PREFIX}${pass}`), 'geometry', pass)
    assert.equal(gpuPassBlockOf(`${GRASS_BLADES_PASS_PREFIX}${pass}`), 'other', pass)
  }
  // Their push field's pass, by the name it is given.
  assert.equal(gpuPassStageOf(GRASS_BLADES_PUSH_FIELD_PASS), 'geometry')
  assert.equal(gpuPassBlockOf(GRASS_BLADES_PUSH_FIELD_PASS), 'other')
})

test("the grass blades' shadows are filed with the shadows, by the name their pass is given", () => {
  assert.equal(gpuPassStageOf(GRASS_BLADES_SHADOW_PASS), 'shadows')
  assert.equal(gpuPassBlockOf(GRASS_BLADES_SHADOW_PASS), 'other')
})

test('a missing sample deposits no stage', () => {
  assert.deepEqual(collect(null), [])
  assert.deepEqual(collect(undefined), [])
})

// Each case: the passes of a sample, then the direct light's durations read of it.
for (const [name, passes, timings] of [
  [
    'directLightTimings reads the three durations by label, null if the pass is absent',
    [
      { name: PAGED_SHADOW_PASS, gpuMs: 2 },
      { name: LIGHT_TILES_PASS, gpuMs: 3 },
    ],
    { gpuLightListsMs: 3, gpuShadowsMs: 2, gpuLightingMs: null },
  ],
  [
    'direct lighting keeps its values even when another stage is invalidated',
    [
      { name: PAGED_SHADOW_PASS, gpuMs: 2 },
      { name: LIGHT_TILES_PASS, gpuMs: 3 },
      { name: SURFACE_COLOUR_PASS, gpuMs: 4 },
      { name: 'Trillion3D visibility primary', gpuMs: null },
      { name: 'Trillion3D empty surfaces', gpuMs: 1 },
    ],
    { gpuLightListsMs: 3, gpuShadowsMs: 2, gpuLightingMs: 4 },
  ],
] as [string, GpuPassTimings['passes'], ReturnType<typeof directLightTimings>][])
  test(name, () => assert.deepEqual(directLightTimings(sample(passes)), timings))

test('the bench reference reads the same direct-light durations as the engine', () => {
  const s = sample([
    { name: PAGED_SHADOW_PASS, gpuMs: 4 },
    { name: `${PAGED_SHADOW_PASS_PREFIX}other pass`, gpuMs: 1 },
    { name: LIGHT_TILES_PASS, gpuMs: 2 },
    { name: SURFACE_COLOUR_PASS, gpuMs: 5 },
  ])
  assert.deepEqual(referenceDirectLightTimings(s), directLightTimings(s))
  assert.equal(directLightTimings(s).gpuShadowsMs, 5)
})

// The Shadows stage spans the paged shadow maps' passes, by their prefix, and no other pass.
test('the Shadows stage sums only the paged shadow map passes', () => {
  const shadows = [PAGED_SHADOW_PASS, `${PAGED_SHADOW_PASS_PREFIX}other pass`]
  const others = [LIGHT_TILES_PASS, SURFACE_COLOUR_PASS, 'Trillion3D visibility primary']
  const s = sample([
    ...shadows.map((name) => ({ name, gpuMs: 1 })),
    ...others.map((name) => ({ name, gpuMs: 100 })),
  ])
  assert.equal(directLightTimings(s).gpuShadowsMs, shadows.length)
  assert.deepEqual(
    referenceDirectLightTimings(s),
    directLightTimings(s),
    'the bench reads the same',
  )
})
