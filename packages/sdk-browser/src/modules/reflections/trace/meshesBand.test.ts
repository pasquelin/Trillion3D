// The meshes' fields stage of the reflections over a mirror under what stands on it (`traceReflectionMeshes`, `meshesWgsl.ts`, the shipped
// program run in JavaScript by `shaderRun`): a ray grazing the mirror stays farther than the meshes are traced within the global field's band
// over it — where the field holds the mirror and a car's floor 20 cm over it as one, and its march slides through the gap and leaves the ray
// open, the sky —; there it is traced on through the meshes listed near its pixel for a hit, and is never handed to the field past where it was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import type { GlobalDistanceFieldSettings } from '../../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import { reflectionTraceShader } from './trace.ts'
import { fieldBandOf } from '../../../lighting/reflections/frame.ts'
import { lanesOf, reflections } from '../../../lighting/reflections/viewLanes.fixture.ts'

const PROGRAM = reflectionTraceShader(false, false, 'none', WORD_LIGHT_FORMAT, 'native')
const toward = (degrees: number) => {
  const a = (degrees * Math.PI) / 180
  return [Math.cos(a), 0, Math.sin(a)]
}
const UP = [0, 0, 1]
/** The ray off the mirror (the plane z = 0 at the origin, facing +z), rising 5° along +x: the camera low, the mirror far. */
const R = toward(5)
/** The metres along the ray its trace starts at (`ReflectionView.reach.x`). */
const BIAS = 0.01
/** The car's floor, 20 cm over the mirror: the centimetres from its start the ray meets it at, 2.28 m, past the 1.8 m of the trace. */
const FLOOR = (100 * 0.2) / Math.sin((5 * Math.PI) / 180) - 100 * BIAS
/** The field's band of the trace's default sizes: a half voxel of 2500 / 140 cm in the finest clipmap, of 2 / 140 per metre from the eye past it. */
const BAND = { fieldVoxel: 25 / 140, fieldSlope: 2 / 140 }
const NONE = { fieldVoxel: 0, fieldSlope: 0 }
/** The farthest a mesh is traced at from the camera, and a ray through the meshes, centimetres. */
const MSDF = { distances: [4000, 180, 0, 0] }

const bitsOf = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!
const floatOf = (bits: number) => new Float32Array(new Uint32Array([bits]).buffer)[0]!
const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-4 * Math.max(1, Math.abs(b)), `${what}: ${a} against ${b}`)

/** What the stage does with the ray the screen missed 2 cm on, its pixel 10 m from the eye, the meshes of its cell meeting it `meets`
 *  centimetres from its start: the reach it is traced to (centimetres), what it writes in the fresh grid, and its entry in the list of the
 *  rays missed after it. `carded`: whether a card lights the hit; none does, and the hit takes (0.7, 0.8, 0.9) (`reflectionUncardedLight`). */
function traced(field: typeof BAND, meets: number, carded = true) {
  const reaches: number[] = []
  const stores: { radiance: number[]; distance: number }[] = []
  const entries = [[3 | (4 << 16), bitsOf(0.02)]]
  shaderRun<{ traceReflectionMeshes: (thread: number[], groups: number[]) => void }>(
    PROGRAM,
    ['traceReflectionMeshes'],
    {
      REFLECTION_LAYER: 0,
      flatIndex: () => 0,
      meshRaysIn: { count: 1, entries: [0] },
      pendingMesh: { entries },
      reflectionPickedPixel: (g: number[]) => g,
      surfaceFlagsAt: () => 0,
      reflectingPixelAt: () => ({ P: [0, 0, 0], N: UP, z: 10 }),
      reflectionStoredRay: () => ({ ray: { R }, cone: 0.001 }),
      reflectionView: { reach: [BIAS, 0, 0, 0], ...field },
      reflectionFar: () => 100,
      msdf: MSDF,
      msdfCellIndex: () => 0,
      msdfTraceCell: (ray: { maxTrace: number }) => (
        reaches.push(ray.maxTrace),
        { distance: Math.min(ray.maxTrace, meets), object: 0 }
      ),
      msdfTraceDerived: () => ({ normal: [0, 0, -1], instance: 0 }),
      view: { camera: [0, -10, 0, 1] },
      interleavedGradientNoise: () => 0.5,
      scMeshHit: () => ({ radiance: [0.1, 0.2, 0.3], valid: carded }),
      reflectionUncardedLight: () => [0.7, 0.8, 0.9],
      reflectionHitSpread: () => 0,
      reflectionDone: () => true,
      reflectionFogged: (c: number[]) => c,
      reflectionSkylightLeak: () => [0, 0, 0],
      reflectionClampRay: (c: number[]) => c,
      freshPack: (radiance: number[], distance: number) => ({ radiance, distance }),
      traceOut: {},
      textureStore: (_: unknown, __: number[], value: { radiance: number[]; distance: number }) =>
        stores.push(value),
    },
  ).traceReflectionMeshes([0, 0, 0], [1, 1, 1])
  return { reach: reaches[0]!, stores, entry: entries[0]! }
}

test('a ray grazing a mirror meets the floor of the car over it past the trace distance: traced on through the field’s band, the meshes answer it, where the field took it up at 1.8 m and left it open', () => {
  const cured = traced(BAND, FLOOR)
  // The band reaches 8.2 m at 5°: held to twice the trace distance.
  near(cured.reach, 360, 'the reach')
  assert.equal(cured.stores.length, 1, 'the fresh grid written')
  near(cured.stores[0]!.distance, BIAS + FLOOR / 100, 'the floor, unfaded: under 0.7 of the reach')
  assert.equal(cured.entry[1], 0xffffffff, 'answered: the scene stage leaves it')
  // No field, no band: the trace distance, the floor past it, the ray handed to the field there.
  const before = traced(NONE, FLOOR)
  assert.equal(before.reach, 180)
  assert.equal(before.stores.length, 0)
  near(floatOf(before.entry[1]!), 1.8, 'from the trace distance')
})

test('a mesh hit no card lights takes the light such a surface is taken to give, never black (kills: the meshes’ fields stage answering a card-less hit black)', () => {
  const dark = traced(BAND, FLOOR, false)
  assert.equal(dark.stores.length, 1)
  assert.deepEqual(dark.stores[0]!.radiance, [0.7, 0.8, 0.9])
  assert.deepEqual(traced(BAND, FLOOR).stores[0]!.radiance, [0.1, 0.2, 0.3], 'a card’s')
})

test('a ray the band holds no mesh for goes on to the field from the trace distance, never past it: what the meshes listed near its pixel do not hold, the field still meets', () => {
  const open = traced(BAND, Infinity)
  near(open.reach, 360, 'traced through the band')
  assert.equal(open.stores.length, 0)
  near(floatOf(open.entry[1]!), 1.8, 'handed over where it was')
})

test('the band is four half voxels of the field over the surface’s plane, the finest clipmap’s at least, the coarser one’s far from the eye; the meshes are traced through it, the trace distance at least, twice it at most', () => {
  const law = (field: typeof BAND) =>
    shaderRun<{
      reflectionFieldBand: (N: number[], R: number[], eye: number) => number
      reflectionMeshReach: (handover: number, band: number, most: number) => number
    }>(PROGRAM, ['reflectionFieldBand', 'reflectionMeshReach'], {
      reflectionView: field,
      msdf: MSDF,
    })
  const { reflectionFieldBand: band, reflectionMeshReach: reach } = law(BAND)
  const at = (degrees: number, eye: number) => reach(1.8, band(UP, toward(degrees), eye), 100)
  const half = 4 * (25 / 140)
  // 30°: 1.43 m, within the trace distance, which stands as before.
  near(band(UP, toward(30), 10), half / 0.5, 'steep')
  near(at(30, 10), 1.8, 'the trace distance')
  near(at(15, 10), half / Math.sin((15 * Math.PI) / 180), 'the band, 2.76 m')
  near(at(5, 10), 3.6, 'twice the trace distance at most')
  near(reach(1.8, 50, 2.5), 2.5, 'nor past the longest ray')
  // 50 m from the eye, past the finest clipmap: a half voxel of 0.71 m at most, the band at 30° 5.71 m.
  near(band(UP, toward(30), 50), (4 * (2 / 140) * 50) / 0.5, 'a coarser clipmap')
  // No field: no band, the trace distance.
  const none = law(NONE)
  assert.equal(none.reflectionFieldBand(UP, toward(5), 10), 0)
  near(none.reflectionMeshReach(1.8, 0, 100), 1.8, 'as before')
})

test('the band’s words are the finest clipmap’s half voxel and the half voxel per metre the clipmaps grow by, where the field is marched; none elsewhere', () => {
  const field = {
    globalDistanceFieldClipmaps: 4,
    globalDistanceFieldFastCameraMode: false,
    globalDistanceFieldResolution: 128,
    globalDistanceFieldViewDistance: 20000,
    globalDistanceFieldClipmapExponent: 2,
  } as unknown as GlobalDistanceFieldSettings
  // 128 voxels rounded up to 140 (whole groups of four pages of seven), a half side of 20000 / 2³ cm.
  const [voxel, slope] = fieldBandOf(field, true, [9, 9])
  near(voxel, 2500 / 140 / 100, 'the finest half voxel, metres')
  near(slope, 2 / 140, 'the exponent over the voxels along a clipmap')
  assert.deepEqual(fieldBandOf(field, false, [9, 9]), [0, 0], 'the scene’s triangles answer')
  assert.deepEqual(fieldBandOf({ ...field, globalDistanceFieldClipmaps: 0 }, true, [9, 9]), [0, 0])
  assert.deepEqual(fieldBandOf(undefined, true, [9, 9]), [0, 0], 'no field')
  const lanes = (extra: object) =>
    lanesOf({ settings: reflections({}), ...extra })
      .floats('fieldVoxel')
      .slice(0, 2)
  assert.deepEqual(lanes({ fieldBand: [0.25, 0.5] }), [0.25, 0.5], 'the view carries them')
  assert.deepEqual(lanes({}), [0, 0], 'none unsaid')
})
