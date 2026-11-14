// The screen probes round the van's face as the run reads and says them (`vanProbes.ts`, #1598):
// the window of tiles about the face pixel, each probe's block of words decoded — its record, its
// rays' light and ends, its gathered radiance, its marches — and the lines of a read: each probe's
// point off the face's plane, its normal against the face's, the weight the integration's plane test
// gives it, its light at each stage, and what its marches meet; then the face pixel's integration and
// history. Pure: what it prints is held by its test.
import { fromHalf } from '../../../packages/math/src/float/half.ts'
import { unpackLightWord } from '../../../packages/sdk-browser/src/gpu/core/smallFloat.ts'

/** The marches from each probe: along its normal, then four about it at each of 30°, 60° and 85°. */
export const PROBE_DIRECTIONS = 13
const DIRECTION_NAMES = ['N', ...[30, 60, 85].flatMap((d) => [0, 1, 2, 3].map((k) => `${d}°${k}`))]
/** A march that met something nearer than this, centimetres, met the probe's own surface. */
const NEAR_CM = 30
const NONE = 0xffffffff

/** What the kernel reads: the tiles (first column, first row, columns, rows); the rays and gather texels
 *  a side of a probe, the probes along an atlas row, the marches; the face pixel and its integration
 *  cell; the image's size and its cells'. */
export interface ProbeWindow {
  tiles: [number, number, number, number]
  sizes: [number, number, number, number]
  pixel: [number, number, number, number]
  bounds: [number, number, number, number]
}

/** The words of a probe's block: its record (4), normal word, pixel, moving share and index; its rays'
 *  light and ends; its gathered texels (4 words each); its marches (hit, instance, weight, fade). */
export const blockWords = ({ sizes: [T, G] }: Pick<ProbeWindow, 'sizes'>) =>
  8 + 2 * T * T + 4 * G * G + 4 * PROBE_DIRECTIONS

/** The pixel of an image of `image` pixels a pixel of a canvas of `canvas` pixels lies on. */
export const imagePixel = (
  at: readonly number[],
  canvas: readonly number[],
  image: readonly number[],
) => [0, 1].map((k) => Math.min(Math.floor(((at[k] + 0.5) * image[k]) / canvas[k]), image[k] - 1))

/** The image's probes as the window reads them (`ScreenProbeGeometry`). */
type Geometry = { width: number; height: number; tile: number; tilesX: number; tilesY: number }

/** Five columns and three rows of tiles about the tile of `pixel`, held in the grid, for an image
 *  of `g` whose probes trace `tracing` rays and gather `gather` texels a side, integrated one
 *  texel every `integrate` pixels a side. */
export function probeWindow(
  g: Geometry,
  sides: { tracing: number; gather: number },
  pixel: readonly number[],
  integrate: number,
): ProbeWindow {
  const [x, y] = pixel
  const held = (at: number, size: number, count: number) =>
    Math.max(0, Math.min(at, size - count))
  const w = Math.min(5, g.tilesX),
    h = Math.min(3, g.tilesY)
  const tx = held(Math.floor(x / g.tile) - 2, g.tilesX, w),
    ty = held(Math.floor(y / g.tile) - 1, g.tilesY, h)
  const cells = [Math.ceil(g.width / integrate), Math.ceil(g.height / integrate)]
  return {
    tiles: [tx, ty, w, h],
    sizes: [sides.tracing, sides.gather, g.tilesX, PROBE_DIRECTIONS],
    pixel: [x, y, Math.floor(x / integrate), Math.floor(y / integrate)],
    bounds: [g.width, g.height, cells[0], cells[1]],
  }
}

const scratch = new Uint32Array(1)
const floats = new Float32Array(scratch.buffer)
/** The float of the bits `word`. */
export const f32 = (word: number) => ((scratch[0] = word), floats[0])
const luminance = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

/** The unit normal of a probe's word (`spProbeWord`): its two octahedral bytes unfolded. */
export function probeNormal(word: number) {
  const e = [word & 255, (word >>> 8) & 255].map((q) => q * (2 / 255) - 1)
  const z = 1 - Math.abs(e[0]) - Math.abs(e[1])
  const xy = z < 0 ? [0, 1].map((k) => (1 - Math.abs(e[1 - k])) * (e[k] >= 0 ? 1 : -1)) : e
  const length = Math.hypot(xy[0], xy[1], z)
  return [xy[0] / length, xy[1] / length, z / length]
}

/** A probe's block: its tile, record, normal, speed, pixel and share of moving rays; the mean light of
 *  its rays, the share of them black and of them marked moving, the mean end they keep (metres); the
 *  mean of its gathered texels and of their nearest hits' codes; its marches. */
export function probeBlocks(words: Uint32Array, window: ProbeWindow) {
  const [tx, ty, w, h] = window.tiles
  const [T, G] = window.sizes
  const size = blockWords(window)
  return Array.from({ length: w * h }, (_, p) => {
    const o = p * size
    const at = (k: number) => words[o + k]
    const rays = Array.from({ length: T * T }, (_, t) => ({
      light: unpackLightWord(at(8 + t)),
      end: at(8 + T * T + t),
    }))
    const gathered = Array.from({ length: G * G }, (_, t) =>
      [0, 1, 2, 3].map((k) => f32(at(8 + 2 * T * T + 4 * t + k))),
    )
    const mean = (rows: readonly (readonly number[])[], k: number) =>
      rows.reduce((sum, row) => sum + row[k], 0) / Math.max(rows.length, 1)
    const marches = Array.from({ length: PROBE_DIRECTIONS }, (_, k) => {
      const m = 8 + 2 * T * T + 4 * G * G + 4 * k
      const [hit, light, fade] = [m, m + 2, m + 3].map((j) => f32(at(j)))
      return { hit, instance: at(m + 1), light, fade }
    })
    const share = (test: (ray: (typeof rays)[number]) => boolean) =>
      rays.filter(test).length / Math.max(rays.length, 1)
    const word = at(4)
    return {
      tile: [tx + (p % w), ty + Math.floor(p / w)],
      index: at(7),
      P: [0, 1, 2].map((k) => f32(at(k))),
      depth: f32(at(3)),
      N: probeNormal(word),
      speed: fromHalf((word >>> 16) & 0x7ffe),
      pixel: [at(5) & 0xffff, at(5) >>> 16],
      moving: f32(at(6)),
      rays: {
        light: [0, 1, 2].map((k) => mean(rays.map((r) => r.light), k)),
        black: share((r) => luminance(r.light) < 1e-5),
        moving: share((r) => (r.end & 1) === 1),
        end: mean(rays.map((r) => [f32(r.end & 0x7ffffffe)]), 0),
      },
      gather: { light: [0, 1, 2].map((k) => mean(gathered, k)), code: mean(gathered, 3) },
      marches,
    }
  })
}
export type ProbeBlock = ReturnType<typeof probeBlocks>[number]

/** The face pixel's texels, three by three about it, after the blocks: the integration's (its light,
 *  the share that moves, the four probes' noise — below zero an estimate —, its rough specular and
 *  back light) and the history's (irradiance, rough specular, back), then the parameters' words. */
export function faceTexels(words: Uint32Array, window: ProbeWindow, paramWords: number) {
  const tail = window.tiles[2] * window.tiles[3] * blockWords(window)
  const texel = (at: number) => Array.from(words.subarray(at, at + 4))
  const integrated = Array.from({ length: 9 }, (_, t) => {
    const [light, pair, rough, back] = texel(tail + 4 * t)
    return {
      light: unpackLightWord(light),
      moving: fromHalf(pair & 0xffff),
      noise: fromHalf(pair >>> 16),
      read: fromHalf(pair & 0xffff) > 0,
      rough: unpackLightWord(rough),
      back: unpackLightWord(back),
    }
  })
  const history = Array.from({ length: 9 }, (_, t) => {
    const [irradiance, rough, back] = texel(tail + 36 + 4 * t)
    return {
      irradiance: unpackLightWord(irradiance),
      rough: unpackLightWord(rough),
      back: unpackLightWord(back),
    }
  })
  return { integrated, history, params: words.slice(tail + 72, tail + 72 + paramWords) }
}

/** The face as (e) puts it: its point and the pixel's view depth, metres, its outward normal, and the
 *  pixel of the canvas it lies under. */
export interface Face {
  point: readonly number[]
  normal: readonly number[]
  depth: number
  canvas: readonly number[]
}

const PREFIX = '[bench] van-pose   (s)'
const fixed = (v: readonly number[], digits: number) =>
  `(${v.map((x) => x.toFixed(digits)).join(', ')})`
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
/** A row of cells, each right-aligned in its width. */
const row = (widths: readonly number[], cells: readonly string[]) =>
  `${PREFIX} ${cells.map((c, k) => c.padStart(widths[k])).join(' ')}`
const COLUMNS = [16, 12, 8, 5, 7, 6, 6, 9, 6, 6, 5, 9, 7, 26]
const HEADS = [
  ...['tile', 'pixel', 'off cm', 'N·n', 'depth m', 'speed', 'moving', 'rays lum', 'black'],
  ...['moving', 'end m', 'gather', 'plane w', `marches <${NEAR_CM} cm/hits/faded`],
]

/** A march as a probe's line says it: its hit, centimetres, the instance, the luminance of the cards' light there before the
 *  fade (`-` where they give none) and the fade. */
const marchWord = (m: ProbeBlock['marches'][number]) => {
  if (m.hit < 0) return '-'
  const instance = m.instance === NONE ? '-' : m.instance
  const light = m.light < 0 ? '-' : m.light.toFixed(3)
  return `${m.hit.toFixed(1)}/${instance}/${light}/${m.fade.toFixed(2)}`
}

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
    row(COLUMNS, HEADS),
  ]
  const offFace = (b: ProbeBlock) => b.P.map((v, k) => (v - face.point[k]) * 100)
  const relative = (b: ProbeBlock) => (dot(offFace(b), face.normal) / 100 / face.depth) ** 2
  const plane = (b: ProbeBlock) => (b.depth > 0 ? 2 ** (p('weights', 0) * relative(b)) : 0)
  for (const b of blocks) {
    const off = dot(offFace(b), face.normal) / 100
    const hits = b.marches.filter((m) => m.hit >= 0)
    const instances = [...new Set(hits.map((m) => m.instance).filter((i) => i !== NONE))]
    const counts = [hits.filter((m) => m.hit < NEAR_CM).length, hits.length]
    counts.push(hits.filter((m) => !(m.fade > 0)).length)
    lines.push(
      row(COLUMNS, [
        `${corner(b.tile) ? '*' : ''}(${b.tile.join(',')})`,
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
        plane(b).toFixed(3),
        `${counts.join('/')} [${instances.join(' ')}]`,
      ]),
    )
  }
  // The marches of the corners the face pixel weighs (`*`, a plane weight above none), else of the probe nearest it; each with
  // its point from the face's, centimetres.
  const away = (b: ProbeBlock) => Math.hypot(b.pixel[0] - px, b.pixel[1] - py)
  const weighed = blocks.filter((b) => corner(b.tile) && plane(b) > 0)
  const nearest = [...blocks].sort((a, b) => away(a) - away(b)).slice(0, 1)
  for (const b of weighed.length ? weighed : nearest)
    lines.push(
      `${PREFIX} marches of (${b.tile.join(',')}) at ${fixed(offFace(b), 1)} cm off the face,` +
        ` hit cm/instance/cards' light unfaded/fade: ` +
        b.marches.map((m, k) => `${DIRECTION_NAMES[k]} ${marchWord(m)}`).join('; '),
    )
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
