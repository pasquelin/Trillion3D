// The screen probes round the van's face as the run says them (`vanProbes.ts`, #1598): each probe's
// point off the face's plane, its normal against the face's, the weight the integration's plane test
// gives it, its light at each stage, and what its marches meet — the uniform probes of the window,
// and the adaptive ones its tiles list —; then the face pixel's integration and history. Pure: what
// it prints is held by its test.
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import {
  DIRECTION_NAMES,
  f32,
  luminance,
  NEAR_CM,
  NONE,
  type Face,
  type faceTexels,
  type ProbeBlock,
  type ProbeWindow,
} from './vanProbesReport.ts'

export const PREFIX = '[bench] van-pose   (s)'
export const fixed = (v: readonly number[], digits: number) =>
  `(${v.map((x) => x.toFixed(digits)).join(', ')})`
export const dot = (a: readonly number[], b: readonly number[]) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
/** A row of cells, each right-aligned in its width. */
const row = (widths: readonly number[], cells: readonly string[]) =>
  `${PREFIX} ${cells.map((c, k) => c.padStart(widths[k])).join(' ')}`
const COLUMNS = [16, 12, 8, 5, 7, 6, 6, 9, 6, 6, 5, 9, 7, 26]
const HEADS = [
  ...['tile', 'pixel', 'off cm', 'N·n', 'depth m', 'speed', 'moving', 'rays lum', 'black'],
  ...['moving', 'end m', 'gather', 'plane w', `marches <${NEAR_CM} cm/hits/faded`],
]
/** A probe's block, whatever lists it: its record, its rays, its gather, its marches. */
type Block = Omit<ProbeBlock, 'tile'>

/** A march as a probe's line says it: its hit, centimetres, the instance, the luminance of the cards' light there before the
 *  fade (`-` where they give none) and the fade. */
const marchWord = (m: Block['marches'][number]) => {
  if (m.hit < 0) return '-'
  const instance = m.instance === NONE ? '-' : m.instance
  const light = m.light < 0 ? '-' : m.light.toFixed(3)
  return `${m.hit.toFixed(1)}/${instance}/${light}/${m.fade.toFixed(2)}`
}

/** A probe's point from the face's, centimetres. */
export const offFace = (face: Face, b: { P: readonly number[] }) =>
  b.P.map((v, k) => (v - face.point[k]) * 100)
/** The weight the integration's plane test gives the probe `b` for the face pixel, at the scale `scale` (`sp.weights.x`). */
export const planeWeight = (face: Face, b: Pick<Block, 'P' | 'depth'>, scale: number) =>
  b.depth > 0 ? 2 ** (scale * (dot(offFace(face, b), face.normal) / 100 / face.depth) ** 2) : 0

/** The head of the table of probes, and a probe's row in it, under the label `label` (its tile). */
export const probeHead = () => row(COLUMNS, HEADS)
export function probeRow(face: Face, b: Block, label: string, scale: number) {
  const off = dot(offFace(face, b), face.normal) / 100
  const hits = b.marches.filter((m) => m.hit >= 0)
  const instances = [...new Set(hits.map((m) => m.instance).filter((i) => i !== NONE))]
  const counts = [hits.filter((m) => m.hit < NEAR_CM).length, hits.length]
  counts.push(hits.filter((m) => !(m.fade > 0)).length)
  return row(COLUMNS, [
    label,
    `(${b.pixel.join(',')})`,
    (off * 100).toFixed(1),
    dot(b.N, face.normal).toFixed(2),
    b.depth.toFixed(2),
    b.speed.toFixed(3),
    b.moving.toFixed(2),
    luminance(b.rays.light).toFixed(3),
    b.rays.black.toFixed(2),
    b.rays.moving.toFixed(2),
    b.rays.end.toFixed(1),
    luminance(b.gather.light).toFixed(3),
    planeWeight(face, b, scale).toFixed(3),
    `${counts.join('/')} [${instances.join(' ')}]`,
  ])
}

/** The marches of the probe `b`, labelled `label`, with its point off the face. */
export const marchesLine = (face: Face, b: Block, label: string) =>
  `${PREFIX} marches of ${label} at ${fixed(offFace(face, b), 1)} cm off the face,` +
  ` hit cm/instance/cards' light unfaded/fade: ` +
  b.marches.map((m, k) => `${DIRECTION_NAMES[k]} ${marchWord(m)}`).join('; ')

/** The lines of a read of the screen probes: the parameters, a row a probe of the window (the four
 *  tiles round the face pixel, jitter and noise aside, marked `*`), the marches of the probe nearest
 *  the face pixel, then the face pixel's integration and history. `at` is where each parameter lies
 *  among the words (`SCREEN_PROBE_PARAMS.at`). */
export function probeLines(
  face: Face,
  window: ProbeWindow,
  blocks: readonly ProbeBlock[],
  texels: ReturnType<typeof faceTexels>,
  at: Readonly<Record<string, number>>,
  sides: { side: number; final: number },
) {
  const { params } = texels
  const u = (name: string, k: number) => params[at[name] + k]
  const p = (name: string, k: number) => f32(u(name, k))
  const short = (name: string, k: number) => String(+p(name, k).toPrecision(4))
  const [px, py] = window.pixel
  const tile = u('size', 2)
  const corner = (t: readonly number[]) =>
    [0, 1].every((k) => [0, 1].includes(t[k] - Math.floor(window.pixel[k] / tile)))
  const canvas = face.canvas.map(Math.round).join(', ')
  const lines = [
    `${PREFIX} screen probes (records ${sides.side}, gather ${sides.final}): image` +
      ` ${u('size', 0)}×${u('size', 1)}, tile ${tile}, grid ${u('grid', 0)}×${u('grid', 1)},` +
      ` jitter ${u('mode', 0)}; bias ${p('scene', 0).toFixed(3)} m, marches from` +
      ` ${p('motion', 3).toFixed(4)} m, speed threshold ${short('motion', 0)}, plane weights` +
      ` ${short('weights', 0)} / ${short('weights', 1)}; face pixel (${px}, ${py}) under canvas` +
      ` (${canvas}), depth ${face.depth.toFixed(2)} m`,
    probeHead(),
  ]
  const scale = p('weights', 0)
  for (const b of blocks)
    lines.push(probeRow(face, b, `${corner(b.tile) ? '*' : ''}(${b.tile.join(',')})`, scale))
  // The marches of the corners the face pixel weighs (`*`, a plane weight above none), else of
  // the probe nearest it.
  const away = (b: ProbeBlock) => length2(b.pixel[0] - px, b.pixel[1] - py)
  const weighed = blocks.filter((b) => corner(b.tile) && planeWeight(face, b, scale) > 0)
  const nearest = [...blocks].sort((a, b) => away(a) - away(b)).slice(0, 1)
  for (const b of weighed.length ? weighed : nearest)
    lines.push(marchesLine(face, b, `(${b.tile.join(',')})`))
  const centre = texels.integrated[4]
  const state = centre.noise < 0 ? ' (estimated)' : centre.read ? '' : ' (read nothing)'
  const lums = (rows: readonly (readonly number[])[]) =>
    rows.map((c) => luminance(c).toFixed(3)).join(' ')
  const history = texels.history[4].irradiance
  lines.push(
    `${PREFIX} face pixel integrated: light ${fixed(centre.light, 3)}, moving` +
      ` ${centre.moving.toFixed(2)}, noise ${centre.noise.toFixed(2)}${state}; 3×3 luminance` +
      ` ${lums(texels.integrated.map((t) => t.light))}`,
    `${PREFIX} face pixel history: irradiance ${fixed(history, 3)}; 3×3 luminance` +
      ` ${lums(texels.history.map((t) => t.irradiance))}`,
  )
  return lines
}
