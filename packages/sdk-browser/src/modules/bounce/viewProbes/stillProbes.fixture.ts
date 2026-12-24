// A still view of a square of probes on one surface, image after image, on the shipped WGSL of what a probe keeps: the light a reused probe
// reads (`spReusedOr`), the composite whole — the horizon, the landing of each ray by the tile's noise (`spLanding`, `octWrapBorder`), its
// texels, its share of moving light and its extra occlusion — and the spatial filter's texels (`spFilterTexel`). Its trace is the test's: the light and end of each lane. For `stillReuse.test.ts` and `guidedReuse.test.ts`.
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { compositeShader } from './compositeWgsl.ts'
import { spatialFilterShader } from './spatialWgsl.ts'
import { traceScreenShader } from './traceWgsl.ts'

export const SIDE = 8
const RAYS = SIDE * SIDE
/** Probes a side of the square: each has four neighbours on a grid that wraps. */
const TILES = 3
const PROBES = TILES * TILES
/** Metres from a probe to the next. */
const STEP = 0.3
/** The four neighbours a still probe's filter reads, in tiles. */
const ASIDE = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]
/** The bit the meshes' stage sets in the end word of a ray it answers (`SP_MESH_HIT`). */
const MESH_HIT = 0x80000000
/** The furthest hit the extra occlusion counts, metres. */
const NEAR = 1

/** The end of a lane: `mesh`, a triangle of the meshes' stage answered it (`SP_MESH_HIT`, in its end word). */
export type Hit = {
  light: number
  distance: number
  moving?: boolean
  mesh?: boolean
  word?: number
}
type Reuse = { reused: boolean; base: number[]; weights: number[] }
type Trace = {
  spReusedOr: (
    reuse: Reuse,
    t: number[],
    light: number[],
    hit: number,
  ) => { light: number[]; hit: number }
  spHitWord: (distance: number, moving: boolean) => number
  packLight: (c: number[]) => number
}
type Filter = { spFilterTexel: (id: number[], group: number[]) => void }
type Composite = { composite: (group: number[], lane: number) => Generator }
/** A texture of `size` texels a side a kernel loads and stores. */
const picture = (size: number) => {
  const texels: number[][] = Array.from({ length: size * size }, () => [0, 0, 0, 0])
  return {
    texels,
    load: (at: number[]) => texels[at[1]! * size + at[0]!]!,
    store: (at: number[], value: number[]) => void (texels[at[1]! * size + at[0]!] = [...value]),
  }
}

/** The four probes' weights a jittered placement reads, by image. */
export const spread = (image: number) => {
  const f = (image * 0.618) % 1
  return [(1 - f) * 0.7, f * 0.7, (1 - f) * 0.3, f * 0.3]
}

/** A still view: `trace` gives the end of the ray `lane` of a probe traced at image `image`, `noise` the point of its texel its direction takes; `weights`, those of the four probes a reused
 *  one reads, by image. `run` plays `images` of them, every probe traced once in `period`. */
export function stillProbes(
  trace: (lane: number, image: number, probe: number, noise: number[]) => Hit,
  weights: (image: number) => number[] = () => [1, 0, 0, 0],
  { guided = false, passes = 1 } = {},
) {
  const size = TILES * SIDE,
    random = mulberry32(1663)
  const rayWords = picture(size),
    radiance = picture(size),
    ends = picture(size),
    ao = picture(size)
  const gathered = picture(size)
  let kept = picture(size)
  const moving = new Array<number>(PROBES).fill(0)
  let noise: number[][] = []
  const shared = {
    sp: {
      counts: [10, PROBES, 0, SIDE],
      grid: [TILES, TILES, TILES, 0],
      mode: [0, 0, 0, 0],
      size: [0, 0, 16, 0],
      weights: [0, 0, 0, 40],
      screen: [0, 0, NEAR, 1],
      // The angle to a neighbour's hit past which it gives none: ten degrees.
      spatial: [0, Math.PI / 18, 0, 0],
    },
    view: { preExposure: [1, 1] },
    probePixels: new Array<number>(PROBES).fill(0),
    spProbeTile: (index: number) => [index % TILES, Math.floor(index / TILES)],
  }
  const t = shaderRun<Trace>(
    traceScreenShader(SIDE, [4, 2], 'none', true, undefined, true),
    ['spReusedOr', 'spHitWord', 'packLight'],
    { ...shared, reuseGather: gathered, reuseMoving: moving },
  )
  const c = shaderRun<Composite>(compositeShader(SIDE, SIDE, [4, 2], true, true), ['composite'], {
    ...shared,
    rayWords,
    radianceIn: radiance,
    hitIn: ends,
    gatherOut: { store: (at: number[], value: number[]) => gathered.store(at, value) },
    aoOut: ao,
    accumulated: new Array<number>(RAYS * 6).fill(0),
    movingBytes: 0,
    nearSum: 0,
    nearCount: 0,
    spCornerWanted: [],
    probeMoving: moving,
    spProbeOrDead: () => ({ depth: 1 }),
    workgroupBarrier: function* () {
      yield
    },
    SP_FLAG_IMPORTANCE: 1,
    // The importance names the rays only where the trace gives their words; no other flag.
    spFlag: (flag: number) => flag === 1 && imported,
    // The surface's normal, along the octahedron's axis: a texel is whole above the horizon.
    spPdfWanted: (_index: number, d: number[]) => d[2]! >= 0,
    blueNoiseVec2: (tile: number[], turn: number) =>
      noise[(tile[1]! * TILES + tile[0]!) * 2 + (turn ? 1 : 0)]!,
  })
  const filtering = { from: kept, to: kept }
  const s = shaderRun<Filter>(
    spatialFilterShader(SIDE, [4, 2], false, true, guided),
    ['spFilterTexel'],
    {
      ...shared,
      spProbeTile: (index: number) => [(index % TILES) + TILES, Math.floor(index / TILES) + TILES],
      gatherIn: {
        load: (at: number[]) => filtering.from.load([at[0]! % size, at[1]! % size]),
      },
      gatherOut: { store: (at: number[], value: number[]) => filtering.to.store(at, value) },
      disocclusion: new Array<number>(PROBES).fill(0),
      probeMoving: new Array<number>(PROBES).fill(0),
      spatialPass: [0, 0, 0, 0],
      SP_NEIGHBOUR_OFFSETS: ASIDE,
      spPairs: ASIDE.map(([x, y]) => [x! * STEP, y! * STEP, 0, 1]),
      spProbeOrDead: () => ({ depth: 1, P: [0, 0, 0] }),
      blueNoiseVec2: () => [0.5, 0.5],
      blueNoiseScalar: () => 0.5,
    },
  )
  let imported = false
  const probeImage = (p: number, image: number, period: number) => {
    const atlas = [p % TILES, Math.floor(p / TILES)]
    const reused = image > 0 && image % period !== p % period
    const reuse = { reused, base: atlas, weights: weights(image) }
    for (let lane = 0; lane < RAYS; lane++) {
      const at = [lane % SIDE, Math.floor(lane / SIDE)]
      const texel = [atlas[0]! * SIDE + at[0]!, atlas[1]! * SIDE + at[1]!]
      const hit = trace(lane, image, p, noise[p * 2]!)
      imported = hit.word !== undefined
      const end = t.spReusedOr(
        reuse,
        at,
        [hit.light, hit.light, hit.light],
        t.spHitWord(hit.distance, hit.moving ?? false),
      )
      radiance.store(texel, [t.packLight(end.light)])
      // The meshes' stage answers after the screen's: no ray of a probe that reuses is listed for it.
      ends.store(texel, [(!reused && hit.mesh ? end.hit | MESH_HIT : end.hit) >>> 0])
      rayWords.store(texel, [hit.word ?? 0])
    }
  }
  return {
    moving,
    /** Plays `images` images; `seen` reads the filtered probes of one in `every` of them: the light, the codes and
     *  the occlusion by texel. No probe reuses filtered light: the images not read leave their filter out. */
    run(
      period: number,
      images: number,
      seen: (image: number, texels: number[][], ao: number[][]) => void,
      every = 1,
    ) {
      for (let image = 0; image < images; image++) {
        noise = Array.from({ length: PROBES * 2 }, () => [random(), random()])
        shared.sp.size[3] = image
        for (let p = 0; p < PROBES; p++) probeImage(p, image, period)
        for (let p = 0; p < PROBES; p++) composite(p)
        if (image % every) continue
        filter()
        seen(image, kept.texels, ao.texels)
      }
    },
  }
  /** The composite's group of the probe `p`, its lanes in turn from one barrier to the next. */
  function composite(p: number) {
    const atlas = [p % TILES, Math.floor(p / TILES), 0]
    let lanes = Array.from({ length: RAYS }, (_, lane) => c.composite(atlas, lane))
    while (lanes.length) lanes = lanes.filter((lane) => !lane.next().done)
  }
  /** The spatial filter's passes over the probe `p` (`spFilterTexel`), its four neighbours `STEP` metres aside on its plane. */
  function filter() {
    kept = gathered
    for (let pass = 0; pass < passes; pass++) {
      const to = picture(size)
      Object.assign(filtering, { from: kept, to })
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++)
          s.spFilterTexel([x, y], [Math.floor(x / SIDE), Math.floor(y / SIDE)])
      kept = to
    }
  }
}
