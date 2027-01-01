// The light a page captured again starts with where its mesh deforms: a texel its surface comes to takes the light of the nearest that had one (`carriedLight`,
// `copyWgsl.ts`), where it was black in every reflection until its page was lit again. The shipped WGSL run as JavaScript over an atlas of one imprint.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { resampleLightingProgramOf } from './copyWgsl.ts'
import { createGrownImprints } from './grownImprints.ts'
import { PAGE_FLAGS } from './layout.ts'

/** The texels along the side of the imprint and of a tile, and the threads of a tile. */
const SIDE = 128,
  TILE = 8,
  LANES = TILE * TILE
type Pair = [number, number]
type Carried = { direct: number[]; indirect: number[]; covered: boolean }

/** The reads of an imprint whose texel (x, y) had a surface, lit 5 directly and 2 by bounces, where `had` says: none elsewhere. */
const imprintOf = (had: (x: number, y: number) => boolean) => {
  const texels = ([x, y]: Pair): Pair[] => [
    [x, y + 1],
    [x + 1, y + 1],
    [x + 1, y],
    [x, y],
  ]
  return {
    params: { radiosity: 1, tiles: 1, captureSide: SIDE },
    directAtlas: 5,
    indirectAtlas: 2,
    scImprintLocal: (_: unknown, uv: Pair) => [...uv, 0],
    scComputeSample: (_: unknown, __: number, uv: Pair) => ({
      valid: true,
      uv,
      weights: [0, 0, 0, 1],
    }),
    scGatherBase: (uv: Pair) => uv.map((x) => Math.floor(x * SIDE)),
    scDepths4: (b: Pair) => texels(b).map(([x, y]) => (had(x, y) ? 0.5 : 1)),
    scLight4: (light: number, b: Pair, w: number[]) =>
      Array<number>(3).fill(
        texels(b).reduce((sum, [x, y], i) => sum + (had(x, y) ? light * w[i] : 0), 0),
      ),
  }
}

/** The kernel shipped, its one shift in place written out: the runner reads `a=a>>b`. */
const PROGRAM = wgslSource(resampleLightingProgramOf(false, WORD_LIGHT_FORMAT)).replaceAll(
  'stride>>=1u',
  'stride=stride>>1u',
)

/** The direct and the indirect light the whole kernel stores for the tile at `tile` of a page that covers the imprint, its threads met at
 *  each barrier. */
function storedLight(had: (x: number, y: number) => boolean, tile: Pair, flags: number) {
  const stored: Record<string, number[]> = { direct: [], indirect: [] }
  const run = shaderRun<{
    resampleLightingPages(group: number[], n: number[], texel: number[], lane: number): Generator
  }>(PROGRAM, ['resampleLightingPages'], {
    ...imprintOf(had),
    workAt: (_: number, at: Pair) => ({
      rect: [0, 0, SIDE, SIDE],
      info: [0, 0, 0, flags],
      uv: [0, 0, 1, 1],
      flags,
      capture: at.map((x, i) => tile[i] * TILE + x),
      local: at.map((x, i) => tile[i] * TILE + x),
    }),
    scImprint: () => ({ extent: [1, 1, 1] }),
    scAtlasSide: () => SIDE,
    packLight: ([light]: number[]) => light,
    textureLoad: () => [0, 0, 0, 0],
    textureStore: (layer: string, [x, y]: Pair, [light]: number[]) =>
      stored[layer] && (stored[layer][(y % TILE) * TILE + (x % TILE)] = light),
    outDirect: 'direct',
    outIndirect: 'indirect',
    outFrames: 'frames',
    framesAtlas: 0,
    oldFactors: Array<number>(4 * SIDE * SIDE).fill(0),
    newFactors: [],
    framesSum: [],
    keptFactors: [],
    nearDirect: [],
    nearIndirect: [],
    nearest: 0,
    carried: 0,
    *workgroupBarrier() {
      yield
    },
    *workgroupUniformLoad(at: { get(): number }) {
      yield
      return at.get()
    },
  })
  let threads = Array.from({ length: LANES }, (_, lane) =>
    run.resampleLightingPages(
      [0, 0, 0],
      [1, 1, 1],
      [lane % TILE, Math.floor(lane / TILE), 0],
      lane,
    ),
  )
  while (threads.length) threads = threads.filter((thread) => !thread.next().done)
  return stored
}

test('a tile a deformed surface comes to is written with the nearest light, never black', () => {
  const { resampleLighting, deforms } = PAGE_FLAGS
  // The surface lay left of x = 36; the tile holds x 32 to 39: half of it had none.
  const had = (x: number) => x < 36
  const all = (light: number) => Array<number>(LANES).fill(light)
  assert.deepEqual(storedLight(had, [4, 7], resampleLighting | deforms), {
    direct: all(5),
    indirect: all(2),
  })
  // A tile none of whose texels had a surface.
  assert.deepEqual(storedLight(had, [7, 7], resampleLighting | deforms).direct, all(5))
  // A mesh at rest keeps its light as it was, texel for texel.
  assert.deepEqual(
    storedLight(had, [4, 7], resampleLighting).direct,
    all(0).map((_, lane) => (lane % TILE < 4 ? 5 : 0)),
  )
})

/** The carry's own functions over that imprint, a sample between two texels. */
const carryOver = (had: (x: number, y: number) => boolean) =>
  shaderRun<{
    carryOffset(lane: number): Pair
    carriedAt(imprint: object, index: number, uv: Pair): Carried
  }>(PROGRAM, ['carryOffset', 'carriedAt'], {
    ...imprintOf(had),
    scComputeSample: (_: unknown, __: number, uv: Pair) => ({
      valid: true,
      uv,
      weights: [0, 0, 0.5, 0.5],
    }),
  })

test('a texel that had a surface keeps the light of the surface alone; one that had none finds the nearest', () => {
  const run = carryOver((x) => x < 40)
  const at = (x: number, y: number) => run.carriedAt({}, 0, [(x + 0.5) / SIDE, (y + 0.5) / SIDE])
  assert.deepEqual(at(20, 60), { direct: [5, 5, 5], indirect: [2, 2, 2], covered: true })
  // On the edge, the empty texel beside it takes none of its light away.
  assert.deepEqual(at(39, 60).direct, [5, 5, 5])
  assert.equal(at(44, 60).covered, false)
  assert.equal(at(-3, 60).covered, false, 'outside the imprint there is none')
  const nearest = (x: number, y: number) => {
    for (let lane = 0; lane < LANES; lane++) {
      const [dx, dy] = run.carryOffset(lane)
      if (at(x + dx, y + dy).covered) return Math.hypot(dx, dy)
    }
    return undefined
  }
  assert.equal(Math.round(nearest(44, 60)!), 8)
  assert.equal(Math.round(nearest(100, 60)!), 128 / 2 + 0, 'sixty texels away')
})

test('the imprints of a mesh that deforms say so, those of one at rest do not', () => {
  const imprintsOf = createGrownImprints()
  const localBox = new Float64Array([0, 0, 0, 1, 2, 1])
  assert.equal(imprintsOf({ localBox })?.deforms, false)
  assert.equal(imprintsOf({ localBox: localBox.slice(), deformReach: 0.1 })?.deforms, true)
})
