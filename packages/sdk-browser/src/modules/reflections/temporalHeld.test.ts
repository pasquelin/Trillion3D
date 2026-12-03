// What a reflecting pixel that resolves nothing this image writes for its history (`temporalHeld`, through `temporalPixel`, run in
// JavaScript by `shaderRun`): at rest, the history its texel holds, as the last image left it — the jitter puts a pixel of a grazing
// glass facade on a rough frame one image and on the glass the next, and the frame's image wiped the glass's history every time —;
// in motion, on a surface that moves by itself, on a pixel that reflects nothing or where no history is read, none, as before. The
// front surface, which has no vector, moves by itself where its layer drew a motion of its own (#1598); mutants, each red here: the
// layers' motion not read (`frontStillAt` as `reflectionFrontStill`), its bound made none, the unknown motion taken still.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { REFLECTION_BILATERAL_WGSL } from './bilateralWgsl.ts'
import { NO_LAYER_MOTION } from '../../blend/responsive.ts'

const SIZE = [64, 32]
/** A history texel's four words, as the last image left them. */
const TEXEL = [7, 8, 9, 10]
/** The same texel told it reflected a mover (`historyMover`, the count's sign bit). */
const MARKED = [7, 8, 9, 10 | 0x8000]
const NONE = [0, 0, 0, 0]
/** The layers' motion the last image drew (`frontMotion`), loaded as the run says it was drawn at the pixel. */
const MOTION = {}

/** The last view, orthographic, looking along −z as this one: the pixel's point, the origin, at the centre of texel (20, 10) — or half a
 *  texel right of it where the view `moved`. */
function lastView(moved: boolean) {
  const bx = 20.5 / 32 - 1 + (moved ? 1 / 64 : 0)
  return new Mat([0.25, 0, 0, 0, 0, 0.25, 0, 0, 0, 0, -1, 0, bx, 1 - 10.5 / 16, 10, 1])
}

/** How the pixel (20, 10) runs: its view `moved` half a texel since the last image, its surface moving by itself (`own`), whether it
 *  reflects at all, whether the history is read (`traced`), on the surface `layer`, on an image where something moves by itself
 *  (`movers`, the default) or none does, where no see-through surface does (`layersStill`, the view's third bit), and where the layers'
 *  motion the last image drew is their own (`layersOwn`, its fourth), the motion drawn at the pixel (`drawn`, none); where the movers'
 *  list is this image's (`listed`, its fifth), whether a ray round the pixel went through a place a mover left (`left`). */
interface Run {
  moved?: boolean
  own?: boolean
  reflects?: boolean
  traced?: boolean
  layer?: number
  movers?: boolean
  layersStill?: boolean
  layersOwn?: boolean
  drawn?: number[]
  texel?: number[]
  listed?: boolean
  left?: boolean
}

/** What the pixel writes, a resolve that gave it nothing (its lobe traces no ray this image), and the history texels it loaded. */
function written(run: Run = {}) {
  const {
    moved = false,
    own = false,
    reflects = true,
    traced = true,
    layer = 0,
    movers = true,
  } = run
  const word =
    (movers ? 0 : 2) | (run.layersStill ? 4 : 0) | (run.layersOwn ? 8 : 0) | (run.listed ? 16 : 0)
  const HISTORY = {}
  const loads: number[][] = []
  const out = shaderRun<{
    temporalPixel: (coord: number[], local: number[], layer: number) => number[]
  }>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['temporalPixel'], {
    reflectionView: {
      traced: [traced ? 1 : 0, 0, 0, 0],
      temporal: [0, 0, 0, word],
      radiance: [...SIZE, 0, 0],
      jitter: [0, 0, 0, 0],
      radianceViewProj: lastView(moved),
    },
    reflectionDone: () => true,
    temporalShare: () => [0, 0, 0, 0],
    temporalLeftAround: () => run.left === true,
    surfaceFlagsAt: () => 0,
    surfaceReflects: () => reflects,
    temporalVectorsAt: () => [own ? 1 : 0, 0, 0, 0],
    hasOwnMotion: (word: number) => word !== 0,
    surfacePointAt: () => [0, 0, 0],
    surfaceTopAt: () => [0, 0, 1, 0],
    viewToEye: () => [0, 0, 1],
    historyIn: HISTORY,
    frontMotion: MOTION,
    textureLoad: (texture: object, at: number[]) => {
      if (texture === MOTION) return [...(run.drawn ?? [0, 0]), 0, 1]
      return texture === HISTORY ? (loads.push([at[0]!, at[1]!]), run.texel ?? TEXEL) : NONE
    },
  }).temporalPixel([20, 10], [0, 0], layer)
  return { out: Array.from(out), loads }
}

test('a reflecting pixel that traces nothing this image hands on, at rest, the history its texel holds, whole, for the next image to read', () => {
  const held = written()
  assert.deepEqual(held.out, TEXEL)
  assert.deepEqual(held.loads, [[20, 10]], 'its own texel, once')
})

test('in motion, on a surface that moves by itself, on a pixel that reflects nothing or where no history is read, it writes none, as before', () => {
  for (const run of [
    { moved: true },
    { own: true },
    { reflects: false },
    { traced: false },
  ] as Run[]) {
    const none = written(run)
    assert.deepEqual(none.out, NONE, JSON.stringify(run))
    assert.deepEqual(none.loads, [], JSON.stringify(run))
  }
})

test('a history told it reflected a mover is handed on where nothing moves, its mark with it, and dropped where its mover may have moved (no list, something moving by its vectors): no light of this image would keep it', () => {
  assert.deepEqual(written({ texel: MARKED, movers: false }).out, MARKED)
  assert.deepEqual(written({ texel: MARKED }).out, NONE)
  assert.deepEqual(written().out, TEXEL, 'one no mark tells, handed on as before')
})

test('where the movers’ list is this image’s, a marked history is handed on unless a ray round its pixel went through a place a mover left; one no mark tells whatever the rays (#1598)', () => {
  assert.deepEqual(written({ texel: MARKED, listed: true }).out, MARKED, 'a mover elsewhere')
  assert.deepEqual(written({ texel: MARKED, listed: true, left: true }).out, NONE)
  assert.deepEqual(written({ listed: true, left: true }).out, TEXEL)
})

test('the transparents’ front surface, which has no vector to tell its motion, hands on its history only where nothing in the image moves by itself', () => {
  assert.deepEqual(written({ layer: 1 }).out, NONE)
  assert.deepEqual(written({ layer: 1, movers: false }).out, TEXEL)
})

test('the front surface hands on its history where no see-through surface moves by itself, though something else in the image does (#1598)', () => {
  // A car driving below a glass tower: the tower's panes stand.
  assert.deepEqual(written({ layer: 1, layersStill: true }).out, TEXEL)
  // The opaque surface reads its own vector, which the image's word for the see-through ones overrules nowhere.
  assert.deepEqual(written({ own: true, layersStill: true }).out, NONE)
})

test('the front surface hands on its history where its layer drew no motion of its own, though a car’s window elsewhere drives; where it drew one, or an unknown one, or the camera moved since, none (#1598)', () => {
  const front = { layer: 1, layersOwn: true }
  assert.deepEqual(written(front).out, TEXEL, 'a pane that stands')
  assert.deepEqual(written({ ...front, drawn: [0.01, 0] }).out, TEXEL, 'within a 64th')
  for (const drawn of [
    [0.5, 0],
    [NO_LAYER_MOTION, NO_LAYER_MOTION],
  ]) {
    const moving = written({ ...front, drawn })
    assert.deepEqual(moving.out, NONE, `drew ${drawn}`)
    assert.deepEqual(moving.loads, [], `drew ${drawn}`)
  }
  // No fourth bit, the camera moved since the image that drew the motion: none, as before.
  assert.deepEqual(written({ layer: 1 }).out, NONE, 'the camera moved')
  // The opaque surface reads its own vector, whatever the layers drew.
  assert.deepEqual(written({ ...front, layer: 0, own: true }).out, NONE, 'the opaque one, moving')
})

test('the last pass reflects a history handed on by a pixel no ray answers as it reflects none: the environment, no filter run', () => {
  // The environment through the base lobe (`reflectionEnvironmentOf`), which the shipped `bilateralEnvironment` reads for the front
  // surface alone — the opaque one leaves its rough light to the opaque resolve and reads none.
  const ENVIRONMENT = [0.3, 0.2, 0.1]
  const OWN = { N: [0, 0, 1], V: [0, 0, 1], rough: 0.5 }
  let filtered = 0
  type Seen = { ray: number[]; field: number[]; share: number[] }
  const seen = (layer: number, share: number[], held = true) => {
    const out = shaderRun<{ bilateralSeen: (coord: number[], own: object, layer: number) => Seen }>(
      wgslModule(REFLECTION_BILATERAL_WGSL),
      ['bilateralSeen'],
      {
        bilateralIn: {},
        textureLoad: () => TEXEL,
        historyValid: () => held,
        bilateralShares: () => share,
        reflectionEnvironmentOf: () => ({ base: ENVIRONMENT, coat: [0, 0, 0] }),
        bilateralTop: () => (filtered++, [9, 9, 9]),
      },
    ).bilateralSeen([20, 10], OWN, layer)
    return { ray: out.ray.map(Number), field: out.field.map(Number), share: out.share.map(Number) }
  }
  for (const layer of [0, 1]) {
    const handed = seen(layer, [0, 0])
    // As a pixel with no history at all reflects, bit for bit.
    assert.deepEqual(handed, seen(layer, [0, 0], false), `${layer}`)
    assert.deepEqual(handed.ray, [0, 0, 0], `${layer}`)
    assert.deepEqual(handed.field, layer === 1 ? ENVIRONMENT : [0, 0, 0], `${layer}`)
    assert.deepEqual(handed.share, [0, 0], `${layer}`)
  }
  assert.equal(filtered, 0)
  // A pixel a ray answers reads its history through the filter, as before.
  assert.deepEqual(seen(0, [1, 0]).ray, [9, 9, 9])
  assert.equal(filtered, 1)
})
