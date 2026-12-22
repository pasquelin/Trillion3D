// The suns' penumbra drawn in JavaScript by its shaders' own entry points (`shaderRun.fixture.ts`), as its passes dispatch them: the
// marks list the tiles from the projection's words (`denoiseTilesWgsl.ts`), each tile listed is reduced to cells
// (`penumbraCellsWgsl.ts`), then the filter runs over the tiles of its own list (`penumbraWgsl.ts`), a group's lanes from one barrier to
// the next. A group is run when one of its pixels, or of its cells, is asked.
import { wgslSource } from '../../../../../../math/src/wgsl/source.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { pagedShadowPenumbraCellsWgsl } from './penumbraCellsWgsl.ts'
import { pagedShadowPenumbraWgsl } from './penumbraWgsl.ts'
import { pagedShadowDenoiseMarkWgsl } from './denoiseTilesWgsl.ts'

const MARKS = pagedShadowDenoiseMarkWgsl()
const PIXELS = DENOISE_GROUP ** 2

/** The uniform's fields the penumbra's passes read. */
interface PenumbraParams {
  rect: number[]
  extra: number[]
  phase: number[]
}

/** The image a penumbra is drawn over: the uniform's fields, the textures' reads, and the words the projection wrote of its tiles. */
export interface PenumbraInputs {
  dn: PenumbraParams & { suns: number[][] }
  dnDepth: { load: (p: number[]) => number }
  dnNormals: { load: (p: number[]) => number[] }
  dnSrc: { load: (p: number[], layer: number) => number[] }
  words: number[][]
  /** Whether every lane of a group gathers, as shipped, where the lane of the pixel asked alone does: the others' part of the group's
   *  memory is the same either way, and what they gather is their own. */
  whole?: boolean
}

/** The filter's text where the lanes `pnAsked` leaves out gather nothing past the last barrier of a band. */
const GATHERS = 'if(seen){sum=pnAddBand('
const FILTER = wgslSource(pagedShadowPenumbraWgsl())
const ASKED = FILTER.replace(GATHERS, 'if(seen&&pnAsked(lane)){sum=pnAddBand(')
if (ASKED === FILTER) throw new Error(`the filter's text holds no ${GATHERS}`)

type Entry = (wid: number[], lid: number[], lane: number) => unknown

/** Runs the lanes of a group of `entry` from one barrier to the next. */
function runGroup(entry: (lane: number) => unknown) {
  let lanes = Array.from({ length: PIXELS }, (_, lane) => entry(lane) as Generator)
  while (lanes.length) lanes = lanes.filter((lane) => !lane.next().done)
}
const barrier = {
  *workgroupBarrier() {
    yield
  },
}
const zeros = (length: number, lanes: number) =>
  Array.from({ length }, () => Array<number>(lanes).fill(0))

/** What the marks leave of the words `dnStats`: each tile's flag, the tiles listed for the filter and for the reduction, and the arguments
 *  of their dispatches, by the entry points run in the order `encodeTilePass` dispatches them. */
export function markPenumbra(dnStats: number[][], dn: PenumbraParams) {
  const [across, down] = [0, 1].map((k) => ceilDiv(dn.rect[k + 2]! - dn.rect[k]!, DENOISE_GROUP))
  const tiles = across! * down!
  const [dnFlags, dnList] = [Array<number>(tiles).fill(0), Array<number>(tiles + 1).fill(0)]
  const [dnArgs, dnSources] = [Array<number>(8).fill(0), Array<number>(2 * tiles + 2).fill(0)]
  const run = shaderRun<Record<string, (gid?: number[]) => void>>(
    MARKS,
    ['pagedShadowPenumbraMark', 'pagedShadowDenoiseArgs', 'pagedShadowPenumbraSources'],
    { dn, dnStats, dnFlags, dnList, dnArgs, dnSources, dnCounter: 0 },
  )
  // The groups' lanes past the tiles run as well.
  for (let y = 0; y < ceilDiv(down!, 8) * 8; y++)
    for (let x = 0; x < ceilDiv(across!, 8) * 8; x++) run.pagedShadowPenumbraMark!([x, y, 0])
  run.pagedShadowDenoiseArgs!()
  run.pagedShadowPenumbraSources!()
  return {
    ...{ flags: dnFlags, list: dnList, args: dnArgs, sources: dnSources, across: across! },
    listed: dnList.slice(1, 1 + dnList[0]!),
    reduced: dnSources.slice(2, 2 + dnSources[1]!),
  }
}

/** The share at a pixel under the sun of `layer`, drawn when asked, and the reads of textures the filter and the reduction made. */
export function drawPenumbra(inputs: PenumbraInputs) {
  const { dn, dnDepth, dnNormals, dnSrc, words } = inputs
  const { flags, list, args, sources, across, listed, reduced } = markPenumbra(words, dn)
  const reads = { filter: 0, cells: 0 }
  const counted = (from: 'filter' | 'cells') => ({
    dnDepth: { load: (p: number[]) => (reads[from]++, dnDepth.load(p)) },
    dnNormals: { load: (p: number[]) => (reads[from]++, dnNormals.load(p)) },
    dnSrc: { load: (p: number[], layer: number) => (reads[from]++, dnSrc.load(p, layer)) },
  })
  const cells = new Map<string, number[]>()
  const made = new Set<number>()
  const reductionOf = (pnSources: number[], dnSrc: object) =>
    shaderRun<{ pagedShadowPenumbraCells: (wid: number[], lane: number) => void }>(
      pagedShadowPenumbraCellsWgsl(),
      ['pagedShadowPenumbraCells'],
      {
        ...{ dn, ...counted('cells'), ...barrier, pnSources, dnSrc },
        ...{ pnSurface: zeros(128, 4), pnLit: zeros(128, 4) },
        ...{ pnBlocked: zeros(128, 4), pnHidden: zeros(128, 2) },
        pnCells: {
          store: (at: number[], layer: number, value: number[]) =>
            cells.set(`${at},${layer}`, value),
        },
      },
    )
  const reduction = reductionOf(sources, counted('cells').dnSrc)
  // A tile the marks left out holds an earlier frame's cells: here all its pixels under an occluder far behind, which a pixel that
  // gathered them would show.
  const DARK = { load: (_: number[], layer: number) => [layer < dn.extra[1]! ? 0 : 1e3, 0, 0, 1] }
  const make = (tile: number) => {
    const i = reduced.indexOf(tile)
    const { pagedShadowPenumbraCells } = i < 0 ? reductionOf([0, 1, tile], DARK) : reduction
    const of = Math.max(i, 0)
    runGroup((lane) => pagedShadowPenumbraCells([of % 1024, of >> 10, 0], lane))
  }
  // The tile a texel of the cells' image is of, by where the image keeps it (`pnCellOrigin`).
  const down = flags.length / across
  const tileOfCell = ([x, y]: number[]) => {
    const quad = y! < 4 * down
    const wide = !quad && x! >= 2 * across
    const side = quad ? 4 : wide ? 1 : 2
    return (
      Math.floor((y! - (quad ? 0 : 4 * down)) / side) * across +
      Math.floor((x! - (wide ? 2 * across : 0)) / side)
    )
  }
  const load = (at: number[], layer: number) => {
    reads.filter++
    const tile = tileOfCell(at)
    if (!made.has(tile)) {
      made.add(tile)
      make(tile)
    }
    return cells.get(`${at},${layer}`) ?? [0, 0, 0, 0]
  }
  const passOf = (phase: number[], dnSrc: PenumbraInputs['dnSrc'], counting = false) => {
    const out = new Map<string, number>()
    let asked = (_lane: number) => false
    // The group's cells, their reads counted: each is one turn of a pixel's loops.
    let turns = 0
    const plain = zeros(1000, 4)
    const pnHeld = !counting
      ? plain
      : new Proxy(plain, {
          get: (held, at) => {
            if (typeof at === 'string' && at !== 'length') turns++
            return Reflect.get(held, at)
          },
        })
    const { pagedShadowDenoise } = shaderRun<{ pagedShadowDenoise: Entry }>(
      inputs.whole ? FILTER : ASKED,
      ['pagedShadowDenoise'],
      {
        ...{ ...counted('filter'), ...barrier, dn: { ...dn, phase }, dnFlags: flags, dnList: list },
        dnSrc: { load: (p: number[], layer: number) => (reads.filter++, dnSrc.load(p, layer)) },
        pnCells: { load },
        dnOut: {
          store: (at: number[], layer: number, value: number[]) =>
            out.set(`${at},${layer}`, value[0]!),
        },
        ...{ pnHeld, pnDown: 0, pnAcross: 0, pnLean: 0, pnBeside: 0, pnLongest: 0 },
        pnTwofold: 0,
        pnAsked: (lane: number) => asked(lane),
      },
    )
    /** Runs the group of the listed tile of place `i` for the lanes `of`: the reads its lanes made, a pixel. */
    const group = (i: number, layer: number, of = asked) => {
      const from = reads.filter
      const wid = [i % 1024, i >> 10, layer]
      asked = of
      runGroup((lane) => pagedShadowDenoise(wid, [lane % 8, lane >> 3, 0], lane))
      return (reads.filter - from) / PIXELS
    }
    const drawn = new Map<string, number>()
    return {
      group,
      turnsAt: (x: number, y: number, layer = 0) => {
        turns = 0
        const i = listed.indexOf(Math.floor(y / 8) * across + Math.floor(x / 8))
        if (i >= 0) group(i, layer, (lane) => lane === (y % 8) * 8 + (x % 8))
        return turns
      },
      at: (x: number, y: number, layer = 0) => {
        const i = listed.indexOf(Math.floor(y / 8) * across + Math.floor(x / 8))
        if (i < 0) return dnSrc.load([x, y], layer)[0]!
        const key = `${[x, y]},${layer}`
        const held = inputs.whole ? out.get(key) : drawn.get(key)
        if (held !== undefined) return held
        // Of the group's lanes, those of the pixel's row and column: a proof reads along one.
        const lined = (lane: number) => lane % 8 === x % 8 || lane >> 3 === y % 8
        group(i, layer, lined)
        for (let lane = 0; lane < PIXELS; lane++) {
          const [px, py] = [x - (x % 8) + (lane % 8), y - (y % 8) + (lane >> 3)]
          const its = `${[px, py]},${layer}`
          if (lined(lane) && out.has(its)) drawn.set(its, out.get(its)!)
        }
        return out.get(key)!
      },
    }
  }
  const filter = passOf(dn.phase, dnSrc)
  const counting = passOf(dn.phase, dnSrc, true)
  /** The share the copy pass leaves in the mask, of the filter's own. */
  const copied = passOf([0, 1, 0, 0], {
    load: ([x, y]: number[], layer: number) => [filter.at(x!, y!, layer), 0, 0, 1],
  })
  /** The reads of textures a pixel of the listed tiles makes on average, the filter's and the reduction's. */
  const readsAPixel = () =>
    listed.reduce((sum, _, i) => sum + filter.group(i, 0), 0) / listed.length +
    (4 * reduced.length) / listed.length
  return {
    ...{ at: filter.at, copied: copied.at, turnsAt: counting.turnsAt, readsAPixel },
    ...{ flags, listed, reduced, args, across },
  }
}
