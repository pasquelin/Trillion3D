// The face pixel's pick as the run reads and says it (`vanPick.ts`, #1598): the words the
// integration's own code wrote for the face pixel's cell and for each rank of the window's tiles
// decoded, then the lines — the pixel's surface and jitter, the uniform corners' weights, the best
// adaptive probe of each corner's tile, the probes it reads with their light along its normal; the
// indexing checked end to end (a listed probe's pixel against its sample's, its record against the
// surface at that pixel, the readback's block against the integration's record); a line for each
// adaptive probe the tiles list, with its rays, its gather and its marches. Pure: held by its test.
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import { f32, type AdaptiveBlock, type Face, type ProbeWindow } from './vanProbesReport.ts'
import { dot, fixed, marchesLine, offFace, PREFIX, probeHead, probeRow } from './vanProbesLines.ts'

/** The words of the pixel's part, and of each rank of each tile of the window (`PICK_WGSL`). */
export const PICK_HEAD = 64
export const PICK_SLOT = 24
export const pickWords = ({ tiles: [, , w, h], sizes: [, , S] }: ProbeWindow) =>
  PICK_HEAD + w * h * S * PICK_SLOT

const unpack = (word: number) => [word & 0xffff, word >>> 16]
const vec = (words: Uint32Array, at: number, n: number) =>
  Array.from({ length: n }, (_, k) => f32(words[at + k]))
const kindOf = (word: number) => ({
  lit: (word & 1) !== 0,
  foliage: (word & 2) !== 0,
  hair: (word & 4) !== 0,
})
const distance = (a: readonly number[], b: readonly number[]) =>
  length3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const same = (a: readonly number[], b: readonly number[]) => a[0] === b[0] && a[1] === b[1]

/** The pick's words decoded: the pixel's part, then the ranks its tiles keep a probe at. */
export function pickOf(words: Uint32Array, window: ProbeWindow) {
  const [tx, ty, w, h] = window.tiles
  const S = window.sizes[2]
  const slots = Array.from({ length: w * h * S }, (_, q) => {
    const o = PICK_HEAD + q * PICK_SLOT
    const t = Math.floor(q / S)
    return {
      tile: [tx + (t % w), ty + Math.floor(t / w)],
      rank: q % S,
      kept: words[o] !== 0,
      beyond: words[o] === 1,
      number: words[o + 1],
      index: words[o + 2],
      place: unpack(words[o + 3]),
      pixel: unpack(words[o + 4]),
      sample: unpack(words[o + 5]),
      P: vec(words, o + 6, 3),
      depth: f32(words[o + 9]),
      N: vec(words, o + 10, 3),
      speed: f32(words[o + 13]),
      now: { P: vec(words, o + 14, 3), ...kindOf(words[o + 17]), N: vec(words, o + 21, 3) },
      weight: vec(words, o + 18, 2),
      light: f32(words[o + 20]),
    }
  })
  return {
    pixel: unpack(words[0]),
    surface: { ...kindOf(words[1]), P: vec(words, 2, 3), N: vec(words, 5, 3), z: f32(words[8]) },
    depth: f32(words[9]),
    offset: vec(words, 10, 2),
    weights: { plane: vec(words, 12, 4), gentler: vec(words, 16, 4), place: vec(words, 20, 4) },
    tile: unpack(words[24]),
    best: [0, 1, 2, 3].map((c) => ({
      place: unpack(words[25 + 4 * c]),
      weight: vec(words, 26 + 4 * c, 2),
      found: words[28 + 4 * c] === 1,
    })),
    picked: [0, 1, 2, 3].map((c) => ({
      place: unpack(words[41 + c]),
      weight: f32(words[45 + c]),
      light: f32(words[50 + c]),
    })),
    valid: (words[49] & 1) !== 0,
    estimated: (words[49] & 2) !== 0,
    spread: vec(words, 54, 2),
    placed: words[56],
    four: words[57] === 1,
    uniform: words[58],
    most: words[59],
    gridX: words[60],
    extraAo: f32(words[62]),
    irradiance: f32(words[63]),
    slots: slots.filter((s) => s.kept),
  }
}
export type Pick = ReturnType<typeof pickOf>

/** The lines of the pick `pick` for the face `face`, beside the readback's blocks of the adaptive probes `blocks`, the plane
 *  test's scale `scale` (`sp.weights.x`). */
export function pickLines(face: Face, pick: Pick, blocks: readonly AdaptiveBlock[], scale: number) {
  const along = (P: readonly number[]) => dot(offFace(face, { P }), face.normal).toFixed(1)
  const facing = (N: readonly number[]) => dot(N, face.normal).toFixed(2)
  const probe = (place: readonly number[]) => {
    const index = place[1] * pick.gridX + place[0]
    return index < pick.uniform
      ? `uniform (${place.join(',')})`
      : `adaptive #${index - pick.uniform} at (${place.join(',')})`
  }
  const s = pick.surface
  const w = pick.weights
  const read = pick.picked.filter((p) => p.weight > 0)
  const sum = read.reduce((total, p) => total + p.weight * p.light, 0)
  const state = !pick.valid ? 'nothing' : pick.estimated ? 'an estimate' : 'a measure'
  const lines = [
    `${PREFIX} pick (the integration's code) of pixel (${pick.pixel.join(', ')}): ` +
      `${s.lit ? 'lit' : 'unlit'}${s.foliage ? ', foliage' : ''}, its point ${along(s.P)} cm along` +
      ` the face's normal, N·n ${facing(s.N)}, depth ${pick.depth.toFixed(2)} m; jitter` +
      ` ${fixed(pick.offset, 1)} px; first tile (${pick.tile.join(',')})`,
    `${PREFIX} pick: the uniform corners weigh by the plane ${fixed(w.plane, 3)}, the gentler` +
      ` plane ${fixed(w.gentler, 3)}, their place ${fixed(w.place, 3)}`,
    `${PREFIX} pick: the best adaptive probe of each corner's tile: ` +
      pick.best
        .map((b, k) =>
          b.found
            ? `${k} ${probe(b.place)} ${b.weight.map((v) => v.toFixed(3)).join('/')}`
            : `${k} none`,
        )
        .join('; '),
    `${PREFIX} pick: reads ${state}: ` +
      pick.picked
        .map((p, k) =>
          p.weight > 0
            ? `${k} ${probe(p.place)} ×${p.weight.toFixed(3)}, light ${p.light.toFixed(3)}`
            : `${k} -`,
        )
        .join('; ') +
      `; Σ ${sum.toFixed(3)}, spread ${fixed(pick.spread, 4)},` +
      ` the four read ${pick.four ? 'yes' : 'no'};` +
      ` their irradiance along it ${pick.irradiance.toFixed(3)}, extra occlusion` +
      ` ${pick.extraAo.toFixed(2)}; adaptive probes placed ${pick.placed} of ${pick.most}`,
  ]
  // The indexing end to end: each listed probe's pixel is its sample's, its record the surface at that pixel, and the readback's
  // block of it (read at the place the list names, `vanProbes.ts`) the integration's record.
  const kept = pick.slots.filter((t) => !t.beyond)
  const blockOf = (t: Pick['slots'][number]) =>
    blocks.find((b) => same(b.tile, t.tile) && b.rank === t.rank)
  const moved = kept.filter((t) => !same(t.pixel, t.sample))
  const stale = kept.filter((t) => !(distance(t.P, t.now.P) <= 0.01))
  const apart = kept.filter((t) => {
    const b = blockOf(t)
    return !b || !('P' in b) || b.index !== t.index || !(distance(b.P, t.P) <= 0.01)
  })
  const name = (t: Pick['slots'][number]) => `(${t.tile.join(',')})#${t.rank}`
  const listed = (ts: readonly Pick['slots'][number][]) =>
    ts.length ? ts.map(name).join(' ') : 'none'
  lines.push(
    `${PREFIX} indexing: ${kept.length} adaptive probes listed in the window's tiles,` +
      ` ${pick.slots.length - kept.length} past the atlas; a pixel not its sample's: ${listed(moved)};` +
      ` a record not the surface at its pixel (> 1 cm): ${listed(stale)}; a block read elsewhere` +
      ` than the integration's record: ${listed(apart)}`,
  )
  for (const t of kept)
    lines.push(
      `${PREFIX} adaptive ${name(t)}: number ${t.number}, index ${t.index} at` +
        ` (${t.place.join(',')}); pixel (${t.pixel.join(',')})` +
        `${same(t.pixel, t.sample) ? '' : ` (its sample (${t.sample.join(',')}))`}; record` +
        ` ${along(t.P)} cm along n, N·n ${facing(t.N)}, depth ${t.depth.toFixed(2)} m, speed` +
        ` ${t.speed.toFixed(3)}; the surface at its pixel now ${(distance(t.P, t.now.P) * 100).toFixed(1)}` +
        ` cm from it, N·n ${facing(t.now.N)}${t.now.lit ? '' : ', unlit'}; weight for the face` +
        ` pixel ${t.weight.map((v) => v.toFixed(3)).join('/')}; light along its normal ${t.light.toFixed(3)}`,
    )
  const rows = kept.flatMap((t) => {
    const b = blockOf(t)
    return b && 'P' in b ? [{ t, b }] : []
  })
  if (rows.length)
    appendAll(lines, [probeHead(), ...rows.map(({ t, b }) => probeRow(face, b, name(t), scale))])
  // The marches of the adaptive probes the face pixel reads.
  for (const { t, b } of rows)
    if (read.some((p) => same(p.place, t.place))) lines.push(marchesLine(face, b, name(t)))
  return lines
}
