// The temporal filter of the screen probes run in JavaScript (`probeFilterWgsl.ts`, `shaderRun`), as the tests of the integration and
// of the probes' memory by direction read it: its program over probes of eight texels a side, the wall probe it filters, the draws a
// run's noise is taken from, and the run of one texel amid the last image's probes (`filterAt`) with the history it should give.
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { historyReads } from './probeHistory.fixture.ts'
import { compositeShader } from './screen/compositeWgsl.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { SCREEN_PROBE_FLAGS } from './screen/screenProbeLayout.ts'

/** The texels a side of the probes' octahedra the filter runs over. */
export const GATHER = 8
/** The temporal filter of the probes' program, over probes of `GATHER` texels a side. */
export const PROBE_FILTER = probeFilterShader(GATHER, [4, 2])
/** The composite's program over the same probes, one ray a texel; the span of a hit's codes it writes whole numbers of above a texel's code; the
 *  words of a texel's accumulator and the one of the least images its moving rays allow, as the program reads them. */
export const COMPOSITE = compositeShader(GATHER, GATHER, [4, 2])
export const CODE_SPAN = Number(/const SP_CODE_SPAN:f32=(\d+)\.0;/.exec(COMPOSITE)![1])
export const WORDS = Number(/SP_ACCUMULATED_WORDS:u32=SP_TEXELS\*(\d+)u;/.exec(COMPOSITE)![1])
export const IMAGES = Number(
  /atomicMin\(&accumulated\[base\+(\d+)u\],spHitImages/.exec(COMPOSITE)![1],
)

/** The least images the texels beside a texel of a probe allow, by the shipped composite (`spBesideImages`: its eight neighbours across the
 *  octahedron's folds), `moving` the images each texel's moving rays allow (none where none of them moves): past seven where none moves. */
export function besideOf(moving: (t: number[]) => number | undefined) {
  const at = (lane: number) => moving([lane % GATHER, Math.floor(lane / GATHER)])
  const accumulated = new Array<number>(GATHER * GATHER * WORDS).fill(0)
  for (let lane = 0; lane < GATHER * GATHER; lane++)
    accumulated[lane * WORDS + IMAGES] = at(lane) ?? 7
  const { spBesideImages } = shaderRun<{ spBesideImages: (t: number[]) => number }>(
    COMPOSITE,
    ['spBesideImages'],
    { accumulated, spTexelMoving: (lane: number) => (at(lane) === undefined ? 0 : 255) },
  )
  return spBesideImages
}

/** The composite's texels `fresh` as the filter reads them (`spCompositeTexel`): one a mover's ray met — its code negative, the images its
 *  light may be kept over above it, whole numbers of `CODE_SPAN` — as it is; one beside such texels with the least images they allow, six at
 *  most, and one above its code. */
function composited(fresh: (t: number[]) => Texel) {
  const beside = besideOf((t) => {
    const w = fresh(t)[3]!
    return w < 0 ? Math.floor(-w / CODE_SPAN) : undefined
  })
  return (t: number[]): Texel => {
    const texel = fresh(t)
    const least = beside(t)
    if (texel[3]! < 0 || least > 7) return texel
    return [...texel.slice(0, 3), texel[3]! + (Math.min(least, 6) + 1) * CODE_SPAN]
  }
}

/** The probe the filter runs on: on a wall toward +z, its point half a metre on, of depth `depth`, its surface moving at `speed`. */
export const wallProbe = (depth: number, speed = 0) => ({
  P: [0, 0, 0.5],
  depth,
  N: [0, 0, 1],
  speed,
  foliage: false,
  hair: false,
})

/** A draw of [0, 1) a call, the same for the same seed (`Math.imul`: no double past 2^53). */
export function draws(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** The texel the filter is run on (`filterAt`): (3, 5) of the probe of the atlas’s first tile; its composite’s texel, the history’s
 *  word of its code (the halved hit, `SP_DIRECTION_WORD`), and the dither the filter is handed. */
export const FILTERED = [3, 5]
export const FRESH = [0.31, 0.47, 0.83, 40]
export const HIT_WORD = 20 * 16
export const DITHER = 0.37
/** A view that puts every point behind its eye: the clip’s `w` negative. */
const BEHIND = builtins.mat4x4f(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1)

/** How the filter is run (`filterAt`): the code of the images each probe round the point holds at the texel (none: no history), how
 *  far off the probe’s plane the last image’s probe (2, 2) stands, a share of its depth, the image’s flags, the probe’s depth (none:
 *  dead), its point behind the last image’s eye or off its view. */
export type FilterDraw = {
  held?: number
  away?: number
  flags?: number
  depth?: number
  behind?: boolean
  off?: boolean
}

type FilterRun = {
  spFillFilterProbes: (wg: number[], lane: number) => void
  spFilterTexel: (id: number[], wg: number[]) => void
}

/** The last image's lists of the tiles' adaptive probes where a run names none: no tile kept one. */
const NO_LISTS = {
  lastHeader: new Array<number>(64).fill(0),
  lastIndices: new Array<number>(512).fill(0),
}

/** The shipped temporal filter of the probes (`program`, over probes of `GATHER` texels a side unless named) run as the device runs a
 *  workgroup of it (`probeFilter`) over `scope`: its 64 lanes make the probes its texels lie in (`spFillFilterProbes`), then each texel
 *  of `ids`, all of the workgroup of the first, is filtered (`spFilterTexel`), the workgroup's memory the run's own; the last image's
 *  lists of the tiles' adaptive probes empty unless `scope` names them. */
export function runProbeFilter(
  scope: object,
  ids: readonly (readonly number[])[],
  program: string = PROBE_FILTER,
) {
  const run = shaderRun<FilterRun>(program, ['spFillFilterProbes', 'spFilterTexel'], {
    ...NO_LISTS,
    ...scope,
    spFilterProbes: [],
  })
  const wg = ids[0]!.slice(0, 2).map((x) => Math.floor(x / 8))
  for (let lane = 0; lane < 64; lane++) run.spFillFilterProbes(wg, lane)
  for (const id of ids) run.spFilterTexel([...id], wg)
}

/** The images a still direction accumulates in the runs of the memory (`screenProbeMaxFramesAccumulated`, `sp.counts.x`). */
export const LONGEST = 10
/** The parameters of an image of the memory whose history is read, the light kept unrounded. */
export const MEMORY_PARAMS = {
  grid: [1, 1, 1, 0],
  mode: [0, 0, SCREEN_PROBE_FLAGS.temporal | SCREEN_PROBE_FLAGS.exactLight, 0],
  counts: [LONGEST, 1, 0, GATHER],
}

export type Texel = number[]
export type Texels = Map<string, Texel>

/** How an image of the memory is drawn: the probe's surface's speed (none: still), where its point stood in the last image (in tiles
 *  from its own: there unless named), the longest history and the grid of the last image's probes (the probe's own alone unless named:
 *  the others hold no history). */
type MemoryDraw = { speed?: number; at?: number[]; longest?: number; grid?: number[] }

/** One image of the shipped temporal filter of the probes over every texel of a wall probe drawn as `draw` says, `fresh` the texel its
 *  rays gave at each (its code negative where one met what moves, the images it may be kept over above it; the composite's mark of the
 *  texels beside those, `composited`, laid on)
 *  and `history` the last image's words of the probe: what it writes for the spatial filter and for the next image. */
export function memoryImage(fresh: (t: number[]) => Texel, history: Texels, draw: MemoryDraw = {}) {
  const { speed = 0, at = [0, 0], longest = LONGEST, grid = MEMORY_PARAMS.grid } = draw
  const read = composited(fresh)
  const composite = {},
    historyRadiance = {},
    historyInfo = {},
    filtered = {},
    historyOut = {}
  const probe = wallProbe(1, speed)
  const out = { filtered: new Map() as Texels, history: new Map() as Texels }
  const texels = Array.from({ length: GATHER * GATHER }, (_, i) => [
    i % GATHER,
    Math.floor(i / GATHER),
  ])
  runProbeFilter(
    {
      sp: { ...MEMORY_PARAMS, grid, counts: [longest, 1, 0, GATHER] },
      probePixels: [0],
      composite,
      historyRadiance,
      historyInfo,
      filtered,
      historyOut,
      spProbeOrDead: () => probe,
      spHistoryTile: () => [...at, 1],
      spTargetDither: () => 0.5,
      textureLoad: (texture: object, at: number[]) => {
        if (texture === composite) return read(at)
        if (texture === historyInfo) return [0, 0, 0.5, 1]
        return history.get(String(at)) ?? [0, 0, 0, 0]
      },
      textureStore: (texture: object, at: number[], value: Texel) =>
        void (texture === filtered ? out.filtered : out.history).set(String(at), value),
    },
    texels,
  )
  return out
}

/** The shipped temporal filter of the probes run on texel `FILTERED` as `draw` says, the probe’s point standing in the last image
 *  where `historyReads` puts it — amid that image’s probes (1, 1) to (2, 2), a 32nd of a tile short of (2, 2) —, each probe holding at
 *  every texel its place and the texel’s rank in its octahedron: what it writes for the spatial filter and for the next image, and
 *  the dithers it asks. */
export function filterAt(draw: FilterDraw = {}) {
  const { held = 6, away = 0.1, flags = SCREEN_PROBE_FLAGS.temporal, depth = 1 } = draw
  const reads = historyReads(() => (held ? HIT_WORD + held : 0))
  const probe = wallProbe(depth)
  const composite = {}
  const filtered = {}
  const out = { filtered: [] as number[], history: [] as number[], dithers: [] as number[][] }
  runProbeFilter(
    {
      ...reads,
      sp: { ...reads.sp, mode: [0, 0, flags, 0] },
      reflectionView: draw.behind
        ? { ...reads.reflectionView, radianceViewProj: BEHIND }
        : reads.reflectionView,
      spMotionOf: () => ({ ndc: draw.off ? [2, 0] : [0, 0], speed: 0 }),
      probePixels: [0],
      composite,
      filtered,
      historyOut: {},
      spProbeOrDead: () => probe,
      spTargetDither: (texel: number[], salt: number) => {
        out.dithers.push([...texel, salt])
        return DITHER
      },
      textureLoad: (texture: object, at: number[]) => {
        if (texture === composite) return FRESH
        if (texture === reads.historyInfo && String(at) === '2,2') return [0, 0, 0.5 + away, 1]
        const read = reads.textureLoad(texture, at)
        if (texture === reads.historyRadiance) read[2] = (at[0]! % 8) + 8 * (at[1]! % 8)
        return read
      },
      textureStore: (texture: object, _at: number[], value: number[]) => {
        if (texture === filtered) out.filtered = value
        else out.history = value
      },
    },
    [FILTERED],
  )
  return out
}

/** The last image’s uniform probes round where the point stood, each with its share of the read (`spCornerShare`): it stood a 32nd
 *  of a tile short of (2, 2), at 31.5 / 16 tiles each way. */
const NEAR = 31.5 / 16 - 1
export const CORNERS = [
  [1, 1, (1 - NEAR) * (1 - NEAR)],
  [2, 1, NEAR * (1 - NEAR)],
  [1, 2, (1 - NEAR) * NEAR],
  [2, 2, NEAR * NEAR],
]

/** What the corners `read` hold at the filtered texel, weighed by their shares among them: their places, the texel’s rank. */
export function historyOf(read: readonly number[][]) {
  const weight = read.reduce((sum, corner) => sum + corner[2]!, 0)
  const mean = (channel: number) =>
    read.reduce((sum, corner) => sum + corner[channel]! * corner[2]!, 0) / weight
  return [mean(0), mean(1), FILTERED[0]! + 8 * FILTERED[1]!]
}
