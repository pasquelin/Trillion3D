// A rough reflection's ray that reads the radiance cache past its distance (`cacheLimitsTexel`, `cacheReadsTexel`, run in JavaScript by
// `shaderRun`), #1598: the cache answers it only where no stage met a surface within that distance — the scene stage's word, the
// distance's lowest bit (`traceSceneRay`). The limits wrote the distance as a float whose own lowest bit was set at about one texel in two,
// so the reads laid the cache over those rays whatever stage had met a surface on them: on the rough chart the metal at the wall's foot,
// whose rays meet the wall 0.5 to 1 m off, read the probes, which hold what lies past the wall — 116 where 138 with the cache off.
// Mutant, red here: in `radianceCache/wgsl.ts`, `,reach<far*0.99))&~1u,0u,0u,0u));` as `,reach<far*0.99)),0u,0u,0u));`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { radianceCacheProgram } from './wgsl.ts'

const PROGRAM = radianceCacheProgram(WORD_LIGHT_FORMAT)
/** The layer of a ray's texel its distance is held in (`REFLECTION_RAY_DISTANCE`). */
const DISTANCE = 3

/** A ray's texel, its four layers' words as they are stored. */
const texel = () => {
  const layers = [0, 0, 0, 0]
  return {
    layers,
    load: (_at: number[], layer: number) => [layers[layer]!, 0, 0, 0],
    store: (_at: number[], layer: number, value: number[]) => {
      layers[layer] = value[0]!
    },
  }
}
const asFloat = (word: number) => new Float32Array(new Uint32Array([word]).buffer)[0]!

/** The limits kernel over the texel `rays` of a ray of roughness `rough`, the cache covering its point: the view's numbers, the
 *  rough lobes from 0.2 to 0.35 traced 50 m down to 10 m, the longest ray 1000 m. */
function limit(rays: ReturnType<typeof texel>, rough: number) {
  shaderRun<{ cacheLimitsTexel: (g: number[]) => void }>(PROGRAM, ['cacheLimitsTexel'], {
    surfaceRays: rays,
    reflectionRayTraces: () => true,
    reflectionPickedPixel: (g: number[]) => g,
    surfaceFlagsAt: () => 0,
    reflectingPixelAt: () => ({ top: rough, P: [0, 0, 0] }),
    blueNoiseScalar: () => 0,
    interleavedGradientNoise: () => 0,
    reflectionCacheCovered: () => ({ valid: true, minTrace: 0 }),
    reflectionView: {
      cache: [0.2, 0.35, 0.05, 10],
      cacheTrace: [50, 10, 1, 0],
      march: [0, 0, 0, 1000],
      temporal: [0, 0, 0, 0],
    },
  }).cacheLimitsTexel([3, 4])
}

/** Whether the reads kernel lays the cache over the ray of the texel `rays`. */
function read(rays: ReturnType<typeof texel>) {
  let written = false
  shaderRun<{ cacheReadsTexel: (g: number[]) => void }>(PROGRAM, ['cacheReadsTexel'], {
    sp: {},
    spBase: { cache: [1.5, 0, 0, 0] },
    reflectionView: {
      cache: [0.2, 0.35, 0.05, 10],
      cacheTrace: [50, 10, 1, 0],
      temporal: [0, 0, 0, 0],
    },
    surfaceRays: rays,
    reflectionRayTraces: () => true,
    reflectionLimit: 20,
    reflectionStoredRay: () => ({ ray: { R: [0, 0, 1] }, cone: 0.1 }),
    reflectionPickedPixel: (g: number[]) => g,
    surfaceFlagsAt: () => 0,
    reflectingPixelAt: () => ({ P: [0, 0, 0], N: [0, 0, 1] }),
    spCacheGatherFacing: () => {},
    interleavedGradientNoise: () => 0,
    blueNoiseScalar: () => 0,
    reflectionStochasticProbe: () => {},
    spFarOf: () => ({ radiance: [1, 1, 1] }),
    reflectionSkylightLeak: () => [0, 0, 0],
    reflectionFogged: (c: number[]) => c,
    reflectionClampRay: (c: number[]) => c,
    reflectionShownBy: (c: number[]) => c,
    freshPack: () => [0, 0, 0, 0],
    traceOut: {
      store: () => {
        written = true
      },
    },
  }).cacheReadsTexel([3, 4])
  return written
}

/** Forty roughnesses through the cache's fade and past it. */
const ROUGHS = Array.from({ length: 40 }, (_, k) => 0.205 + k * 0.01)

test('the limits write a cached ray’s distance, its lowest bit clear: the word the scene stage alone sets where the ray met nothing', () => {
  for (const rough of ROUGHS) {
    const rays = texel()
    limit(rays, rough)
    const word = rays.layers[DISTANCE]! >>> 0
    assert.equal(word & 1, 0, `a roughness of ${rough}: its lowest bit`)
    const alpha = Math.min(Math.max((rough - 0.2) / 0.15, 0), 1)
    const reach = 50 + (10 - 50) * alpha
    assert.ok(
      Math.abs(asFloat(word) + reach) < reach * 1e-6,
      `a roughness of ${rough}: ${asFloat(word)} for −${reach}`,
    )
  }
})

// Mutant: a ray sent whole shortened as well — under a cache roughness a project lowered, its miss within the cache's reach handed to the
// cache, and the marking of the own rays reading its record's "nothing within the reach" as "nothing at all".
test('the limits leave a ray sent whole to the scene’s triangles as the ray generation wrote it: its walk is whole', () => {
  const rays = texel()
  // A depth of 0.25, its lowest bit the ray generation's mark (`REFLECTION_RAY_WHOLE`).
  rays.layers[0] = 0x3e800001
  limit(rays, 0.3)
  assert.equal(rays.layers[DISTANCE], 0, 'whole: the longest ray')
  rays.layers[0] = 0x3e800000
  limit(rays, 0.3)
  assert.notEqual(rays.layers[DISTANCE], 0, 'the screen’s: shortened')
})

test('a cached ray a stage met a surface on keeps that stage’s answer, at every roughness; the cache answers one the scene stage told met nothing', () => {
  for (const rough of ROUGHS) {
    const rays = texel()
    limit(rays, rough)
    // The screen, the meshes' fields or the scene stage met the wall: the distance stays as the limits wrote it.
    assert.equal(read(rays), false, `a roughness of ${rough}: the wall the stage met`)
    // The scene stage met nothing within the distance: its lowest bit set (`traceSceneRay`).
    rays.layers[DISTANCE] = (rays.layers[DISTANCE]! | 1) >>> 0
    assert.equal(read(rays), true, `a roughness of ${rough}: nothing met`)
  }
})
