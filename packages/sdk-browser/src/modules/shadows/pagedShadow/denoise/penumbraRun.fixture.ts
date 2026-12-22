// The suns' penumbra drawn in JavaScript by its shaders' own texts (`shaderRun.fixture.ts`), as its passes run them: the tiles the marks
// list reduced to cells (`penumbraCellsWgsl.ts`), then each group's cells read and gathered for its pixels (`penumbraWgsl.ts`); a tile is
// drawn when one of its pixels is asked.
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { PENUMBRA_BANDS } from './penumbraBandsWgsl.ts'
import { pagedShadowPenumbraCellsWgsl } from './penumbraCellsWgsl.ts'
import { pagedShadowPenumbraWgsl } from './penumbraWgsl.ts'

const CELLS = pagedShadowPenumbraCellsWgsl()
const FILTER = pagedShadowPenumbraWgsl()
const PIXELS = DENOISE_GROUP ** 2

/** The image a penumbra is drawn over: the uniform's fields, the textures' reads, and each tile's bands. */
export interface PenumbraInputs {
  dn: { rect: number[]; extra: number[]; suns: number[][] }
  dnDepth: { load: (p: number[]) => number }
  dnNormals: { load: (p: number[]) => number[] }
  dnSrc: { load: (p: number[], layer: number) => number[] }
  flags: number[]
}

interface Reduction {
  pnLight: (layer: number) => number[]
  pnLeaf: (first: number[], at: number, layer: number, l: number[]) => void
  pnMerge: (first: number[], cell: number[], band: number) => void
  pnMerged: (cell: number[], band: number) => number[]
  pnCellOrigin: (band: number) => number[]
}

interface Filter {
  pnLight: (layer: number) => number[]
  pnSide: (band: number) => number
  pnGather: (tile: number[], at: number, band: number, layer: number, l: number[]) => void
  pnPoint: (p: number[], z: number) => number[]
  pnEllipse: (p: number[], at: number[], n: number[], l: number[], r: number) => number[]
  pnShapeOf: (e: number[]) => object
  pnAddBand: (...args: unknown[]) => { shadow: number; light: number; laid: number }
  pnShare: (c: number, sum: object) => number
  dnViewZ: (d: number) => number
  dnNormalView: (p: number[]) => number[]
  dnPlaneOffset: (z: number, n: number[], p: number[]) => number
}

const zeros = (length: number, lanes: number) =>
  Array.from({ length }, () => Array<number>(lanes).fill(0))

/** The share at a pixel under the sun of `layer`, drawn when asked, and the reads of textures the filter and the reduction made. */
export function drawPenumbra({ dn, dnDepth, dnNormals, dnSrc, flags }: PenumbraInputs) {
  const [across, down] = [dn.rect[2], dn.rect[3]].map((side) => ceilDiv(side!, DENOISE_GROUP))
  const cells = new Map<string, number[]>()
  const held = new Map<string, number[][]>()
  const reads = { filter: 0, cells: 0 }
  const counted = (from: 'filter' | 'cells') => ({
    dnDepth: { load: (p: number[]) => (reads[from]++, dnDepth.load(p)) },
    dnNormals: { load: (p: number[]) => (reads[from]++, dnNormals.load(p)) },
    dnSrc: { load: (p: number[], layer: number) => (reads[from]++, dnSrc.load(p, layer)) },
  })
  const reduction = shaderRun<Reduction>(
    CELLS,
    ['pnLight', 'pnLeaf', 'pnMerge', 'pnMerged', 'pnCellOrigin'],
    {
      ...{ dn, ...counted('cells') },
      ...{ pnSurface: zeros(PIXELS, 4), pnLight1: zeros(PIXELS, 3), pnBlocked: zeros(PIXELS, 3) },
      ...{ pnReached: zeros(PIXELS, 3), pnHidden: zeros(PIXELS, 3) },
    },
  )
  // A cell is made of its own pixels alone: they are read and merged up to its band, as the group does for all of its tile.
  const reduce = (tile: number[], cell: number[], band: number, layer: number) => {
    const first = tile.map((t) => t * DENOISE_GROUP)
    const l = reduction.pnLight(layer)
    const [x, y] = cell.map((v) => v << band) as [number, number]
    const side = 1 << band
    for (let j = y; j < y + side; j++)
      for (let i = x; i < x + side; i++) reduction.pnLeaf(first, 8 * j + i, layer, l)
    for (let b = 1; b <= band; b++)
      for (let j = y >> b; j < (y + side) >> b; j++)
        for (let i = x >> b; i < (x + side) >> b; i++) reduction.pnMerge(first, [i, j], b)
    return reduction.pnMerged(cell, band)
  }
  const cellAt = ([x, y]: number[], layer: number) => {
    reads.filter++
    const key = `${x},${y},${layer}`
    let made = cells.get(key)
    if (!made) {
      // The band and the tile the cell is of, by where the image keeps it.
      const band = y! < 4 * down! ? 1 : x! < 2 * across! ? 2 : 3
      const side = DENOISE_GROUP >> band
      const at = reduction.pnCellOrigin(band).map((from, axis) => [x!, y!][axis]! - from)
      const tile = at.map((v) => Math.floor(v / side))
      made = reduce(
        tile,
        at.map((v) => v % side),
        band,
        layer,
      )
      cells.set(key, made)
    }
    return made
  }
  const [pnNear, pnHeld] = [zeros(16 * 16, 4), zeros(16 * 16, 3)]
  const filter = shaderRun<Filter>(
    FILTER,
    [
      ...['pnLight', 'pnSide', 'pnGather', 'pnPoint', 'pnEllipse', 'pnShapeOf', 'pnAddBand'],
      ...['pnShare', 'dnViewZ', 'dnNormalView', 'dnPlaneOffset'],
    ],
    { ...{ dn, ...counted('filter'), pnCells: { load: cellAt } }, ...{ pnNear, pnHeld } },
  )
  /** Puts in the group's memory the cells of a band about the pixel (x, y) of the tile, each read once an image; every other holds no
   *  number, so that one read astray shows in the share. */
  const gathered = (x: number, y: number, tile: number[], band: number, layer: number) => {
    const side = filter.pnSide(band)
    const cell = 1 << band
    const l = filter.pnLight(layer)
    pnNear.fill([NaN, NaN, NaN, NaN])
    pnHeld.fill([255, NaN, 0])
    const around = (side - DENOISE_GROUP / cell) / 2
    const first = tile.map((t) => (t * DENOISE_GROUP) / cell - around)
    const [cx, cy] = [x, y].map((v, axis) => Math.floor(v / cell) - first[axis]!) as [
      number,
      number,
    ]
    for (let j = cy - around; j <= cy + around; j++)
      for (let i = cx - around; i <= cx + around; i++) {
        const key = `${first[0]! + i},${first[1]! + j},${band},${layer}`
        const at = j * side + i
        let read = held.get(key)
        if (!read) {
          pnHeld[at] = [0, 0, 0]
          filter.pnGather(tile, at, band, layer, l)
          held.set(key, (read = [pnNear[at]!, pnHeld[at]!]))
        }
        ;[pnNear[at], pnHeld[at]] = read as [number[], number[]]
      }
  }
  /** The texture reads a pixel of the tile makes: its group's for the tile's bands, and the reduction's of the tiles its cells are of,
   *  shared by the tiles about it. */
  const readsAt = (tx: number, ty: number, layer = 0) => {
    const bands = (flags[ty * across! + tx]! >>> (4 * layer)) & 15
    reads.filter = 0
    for (let band = 0; band < PENUMBRA_BANDS; band++)
      if (bands & (1 << band))
        for (let at = 0; at < filter.pnSide(band) ** 2; at++)
          filter.pnGather([tx, ty], at, band, layer, filter.pnLight(layer))
    return reads.filter / PIXELS
  }
  const at = (x: number, y: number, layer = 0) => {
    const p = [x, y]
    const tile = p.map((v) => Math.floor(v / DENOISE_GROUP)) as [number, number]
    const bands = (flags[tile[1] * across! + tile[0]]! >>> (4 * layer)) & 15
    const c = dnSrc.load(p, layer)[0]!
    if (!bands || !(dnDepth.load(p) > 0)) return c
    const z = filter.dnViewZ(dnDepth.load(p))
    const n = filter.dnNormalView(p)
    const plane = filter.dnPlaneOffset(z, n, p)
    const l = filter.pnLight(layer)
    const shape = filter.pnShapeOf(filter.pnEllipse(p, filter.pnPoint(p, z), n, l, 1))
    let sum = { shadow: 0, light: 0, laid: 0 }
    for (let band = 0; band < PENUMBRA_BANDS; band++) {
      if (!(bands & (1 << band))) continue
      gathered(x, y, tile, band, layer)
      sum = filter.pnAddBand(sum, p, tile, band, layer, plane, z, n, shape)
    }
    return filter.pnShare(c, sum)
  }
  return { at, readsAt }
}
