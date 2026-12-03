// The van's pose as the run asks and says it (`vanPose.ts`, #1598): the instrument and segments
// asked, the camera's ray of a pixel and the box it enters, and the lines of one read — each
// stage's position beside the world the CPU composed the root at (e), as its offset in
// centimetres and in images of the root's own motion, a stage one image behind reading −1.00 —,
// then the probe along the face (`vanPoseProbe.ts`). Pure: what it prints is held by its test.
import { drawnZoom, perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { clamp } from '../../../packages/math/src/scalar/reals.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import type { GpuPose } from './vanPoseGpu.ts'
import type { ProbeRead } from './vanPoseProbe.ts'

/** The centimetres of a metre: the field's and the imprints' unit. */
export const CM = 100

/** The pixel the van is looked for under where none is named: the dark lower part of its back in
 *  the image of long-district's far cars at `far 005`, drawn at 2634 × 1772 (its top edge is at row
 *  890: row 880 lies above it). */
const DEFAULT_PIXEL: [number, number] = [1455, 930]

/** The instruments a play may read beside its images: the van's pose (`vanPose.ts`), a glass pixel's reflection (`glassPixel.ts`), a
 *  pixel's temporal anti-aliasing (`taaPixel.ts`). */
const INSTRUMENTS = ['van-pose', 'glass-pixel', 'taa-pixel', 'bounce-pixel'] as const

/** What `--instrument` and `--instrument-at` ask, `null` where no instrument is: refused by name
 *  where they do not read as an instrument and the segments it reads at. */
export function readInstrument(kind?: string, at?: string) {
  if (kind === undefined) {
    if (at !== undefined) throw new Error('usage: --instrument-at goes with --instrument')
    return null
  }
  const [name, pixel, ...rest] = kind.split(':')
  const named = INSTRUMENTS.find((known) => known === name)
  // The van's pose reads at its pixel by default; the others name their own.
  const fallback = named === 'van-pose' ? DEFAULT_PIXEL : []
  const xy = pixel === undefined ? fallback : pixel.split(',').map(Number)
  if (!named || rest.length || xy.length !== 2 || !xy.every((v) => v >= 0))
    throw new Error(
      `BENCH_INSTRUMENT: --instrument ${kind}: van-pose[:<x>,<y>], glass-pixel:<x>,<y>, taa-pixel:<x>,<y> or bounce-pixel:<x>,<y>`,
    )
  const segments = (at ?? '').split(',').map((s) => s.trim())
  if (!segments.every(Boolean))
    throw new Error(
      `usage: --instrument ${named} reads at --instrument-at '<segment>[,<segment>]…'`,
    )
  return { kind: named, pixel: [xy[0], xy[1]] as const, at: segments }
}
export type InstrumentAsk = NonNullable<ReturnType<typeof readInstrument>>

/** A camera as the instrument reads it: its world matrix, by column, and its perspective. */
export type RayCamera = {
  matrixWorld: { elements: ArrayLike<number> }
  fov: number
  zoom: number
  overscan: number
}

/** The ray of pixel (`x`, `y`) of a `width × height` image of `camera`, through the pixel's
 *  centre: its eye, metres, and its unit direction. */
export function pixelRay(camera: RayCamera, width: number, height: number, x: number, y: number) {
  const m = camera.matrixWorld.elements
  const slope = perspectiveSlope(camera.fov, drawnZoom(camera))
  const vx = ((2 * (x + 0.5)) / width - 1) * slope * (width / height)
  const vy = (1 - (2 * (y + 0.5)) / height) * slope
  const dir = [0, 1, 2].map((k) => m[k] * vx + m[4 + k] * vy - m[8 + k])
  const length = length3(dir[0], dir[1], dir[2])
  return { eye: [m[12], m[13], m[14]], dir: dir.map((v) => v / length) }
}

/** The pixel of a `width × height` image of `camera` that the world point `p` (metres) lies
 *  under, `pixelRay`'s inverse; none behind the eye. */
export function pixelOf(camera: RayCamera, width: number, height: number, p: readonly number[]) {
  const m = camera.matrixWorld.elements
  const d = [0, 1, 2].map((k) => p[k] - m[12 + k])
  const along = (c: number) => d[0] * m[c] + d[1] * m[c + 1] + d[2] * m[c + 2]
  const ahead = -along(8)
  if (!(ahead > 0)) return null
  const slope = perspectiveSlope(camera.fov, drawnZoom(camera))
  const x = ((along(0) / ahead / (slope * (width / height)) + 1) / 2) * width - 0.5
  const y = ((1 - along(4) / ahead / slope) / 2) * height - 0.5
  return [x, y]
}

/** Where the ray from `eye` along `dir` enters the box `box` (`minX, minY, minZ, maxX, maxY,
 *  maxZ`): its distance along the ray, and the axis of the face it enters by; none for a ray that
 *  misses it or has it behind. An eye inside the box enters at 0. */
export function rayBoxEntry(
  eye: readonly number[],
  dir: readonly number[],
  box: ArrayLike<number>,
) {
  let near = -Infinity,
    far = Infinity,
    axis = -1
  for (let k = 0; k < 3; k++) {
    if (dir[k] === 0) {
      if (eye[k] < box[k] || eye[k] > box[3 + k]) return null
      continue
    }
    const a = (box[k] - eye[k]) / dir[k],
      b = (box[3 + k] - eye[k]) / dir[k]
    if (Math.min(a, b) > near) [near, axis] = [Math.min(a, b), k]
    far = clamp(b, a, far)
  }
  return axis >= 0 && near <= far && far >= 0 ? { t: Math.max(near, 0), axis } : null
}

/** How many of the root's images of motion `step` the offset `delta` is (a dot over the step's
 *  square length): −1 a stage one image behind; none without a motion. */
export function imagesOf(delta: readonly number[], step: readonly number[] | null) {
  const square = step ? step[0] ** 2 + step[1] ** 2 + step[2] ** 2 : 0
  if (!step || !(square > 1e-12)) return null
  return (delta[0] * step[0] + delta[1] * step[1] + delta[2] * step[2]) / square
}

/** The offset along the probe's line where the field's distance first falls to zero coming from
 *  outside — the largest offset in — by a line between the two samples about it; none where
 *  no sample is at or under zero beside one over it. */
export function surfaceAt(samples: readonly { s: number; distance: number }[]) {
  for (let i = samples.length - 1; i > 0; i--) {
    const [outer, inner] = [samples[i], samples[i - 1]]
    if (outer.distance > 0 && inner.distance <= 0)
      return inner.s + ((outer.s - inner.s) * -inner.distance) / (outer.distance - inner.distance)
  }
  return null
}

/** What the CPU held of the root at a read (`vanPose.ts`): the image, the root, (e) its world
 *  composed — `state.worlds · local`, none where no parent composes it — and its readers' world,
 *  its motion since the read before, metres an image, its records in the field (the tracker's
 *  world, metres, and box centre, centimetres, as the records last took them; the centre its
 *  world puts the field's volume at now), its placement in the surface atlas, and the probe's
 *  line, centimetres. */
export interface CpuPose {
  label: string
  index: number
  frame: number | null
  rank: number
  name: string | null
  composed: number[] | null
  slot: number | null
  reader: number[]
  worldAt: number | undefined
  step: number[] | null
  records: {
    record: number
    instance: number
    version: number
    moving: boolean
    taken: number[]
    box: number[]
    now: number[]
  }[]
  cache: { id: number; world: number[]; meshImprints: number; localToWorld: number[] | null } | null
  line: { origin: number[]; normal: number[] }
}

const PREFIX = '[bench] van-pose'
const fixed = (v: readonly number[], digits: number) =>
  `(${v.map((x) => x.toFixed(digits)).join(', ')})`
const minus = (a: readonly number[], b: readonly number[]) => [0, 1, 2].map((k) => a[k] - b[k])
const times = (a: readonly number[], s: number) => [0, 1, 2].map((k) => a[k] * s)
const translation = (m: readonly number[]) => [m[12], m[13], m[14]]
const lengthOf = (v: readonly number[]) => length3(v[0], v[1], v[2])

/** A cell's word as `instance:distance`, `-` for a place not taken. */
const cellWord = (w: number) => (w === 0xffffffff ? '-' : `${w & 0xffffff}:${w >>> 24}`)
const word = (w: number) => (w === 0xffffffff ? '-' : String(w))

/** `images` of motion as the report says it, nothing where there is no motion. */
const inImages = (images: number | null) =>
  images === null ? '' : ` = ${images >= 0 ? '+' : ''}${images.toFixed(2)} images`

/** The lines of one read: `cpu` beside `gpu`, then the probe. */
export function reportLines(cpu: CpuPose, gpu: GpuPose) {
  const e = times(translation(cpu.composed ?? cpu.reader), CM)
  const step = cpu.step && times(cpu.step, CM)
  const named = cpu.name ? ` near ${cpu.name}` : ''
  const motion = step ? `${fixed(step, 2)} cm` : 'unknown'
  const frame = cpu.frame ?? 'held'
  const lines = [
    `${PREFIX} ${cpu.label} image ${cpu.index} (frame ${frame}): root ${cpu.rank}${named},` +
      ` motion ${motion} an image`,
  ]
  const row = (stage: string, rest: string) => lines.push(`${PREFIX}   ${stage.padEnd(40)} ${rest}`)
  const say = (stage: string, at: readonly number[] | null, against = e, more = '') => {
    if (!at) return void row(stage, `unread${more}`)
    const delta = minus(at, against)
    row(stage, `Δ ${fixed(delta, 2)} cm${inImages(imagesOf(delta, step))}${more}`)
  }
  const composed = cpu.composed ? `state.worlds[${cpu.slot}]·local` : 'world sent (no parent)'
  row(`(e) cpu ${composed}`, `at ${fixed(e, 2)} cm, worldAt ${cpu.worldAt}`)
  say("(e) cpu the root's readers' world", times(translation(cpu.reader), CM))
  say("(a) gpu the roots' double world", gpu.rootWorld && times(translation(gpu.rootWorld), CM))
  const { table } = gpu
  say("(a) gpu the cut's worlds table, origin", table && times(table.origin, CM))
  say("(a) gpu the cut's worlds table, matrix", table && times(translation(table.matrix), CM))
  for (const r of cpu.records) {
    const read = gpu.records.find((g) => g.record === r.record)
    const flags = `instance ${r.instance}, version ${r.version}${r.moving ? ', moving' : ''}`
    say(`(b) cpu record ${r.record}, world as taken`, times(r.taken, CM), e, `; ${flags}`)
    say(`(b) cpu record ${r.record}, box as taken`, r.box, r.now)
    const gpuMore = read ? `; instance ${read.instance}, flags ${read.flags}` : ''
    say(`(b) gpu record ${r.record}, bounds centre`, read?.centre ?? null, r.now, gpuMore)
    say(`(b) gpu record ${r.record}, volume centre`, read?.volumeCentre ?? null, r.now)
  }
  const { cache } = cpu
  const imprints = gpu.probe?.imprints
  say(`(d) cpu cache placement ${cache?.id ?? '-'}, world`, cache && times(cache.world, CM))
  if (cache?.localToWorld && imprints) {
    // The imprints' origin in the unit their CPU matrix holds: the one nearer (e) in it.
    const t = translation(cache.localToWorld)
    const unit = lengthOf(minus(t, e)) < lengthOf(minus(t, times(e, 1 / CM))) ? 1 : CM
    say(
      `(d) gpu mesh imprints ${word(imprints.meshImprints)}, origin`,
      times(imprints.origin, unit),
      e,
    )
  }
  if (imprints)
    row(
      `(d) gpu instance ${cpu.records[0]?.instance ?? '-'}`,
      `placement ${word(imprints.placement)} (cpu ${cache?.id ?? '-'}), mesh imprints` +
        ` ${word(imprints.meshImprints)} (cpu ${cache?.meshImprints ?? '-'}), first imprint ${imprints.first}` +
        ` of ${imprints.count} centred at ${fixed(imprints.imprintCentre, 1)} cm`,
    )
  if (gpu.error) lines.push(`${PREFIX}   the reads' error: ${gpu.error}`)
  if (gpu.refused) lines.push(`${PREFIX}   the probe refused: ${gpu.refused}`)
  if (gpu.probe) appendAll(lines, probeLines(cpu, gpu.probe, step))
  return lines
}

/** The columns of a probe's sample, each its width, and their heads. */
const COLUMNS = [7, 9, 5, 36, 14, 7, 9, 6]
const HEADS = [
  's cm',
  'field cm',
  'clip',
  'grid cell (instance:distance)',
  'toward: hit cm',
  'weight',
  'instance',
  'imprint',
]

/** The probe's lines: where the field's surface stands on the line, and each sample. */
function probeLines(cpu: CpuPose, probe: ProbeRead, step: number[] | null) {
  const { origin, normal } = cpu.line
  const surface = surfaceAt(probe.samples)
  const along = step ? step[0] * normal[0] + step[1] * normal[1] + step[2] * normal[2] : 0
  const images = surface !== null && Math.abs(along) > 1e-6 ? surface / along : null
  const at = surface === null ? 'none' : `${surface.toFixed(1)} cm${inImages(images)}`
  const columns = (values: readonly string[]) =>
    `${PREFIX}   ${values.map((v, k) => v.padStart(COLUMNS[k])).join(' ')}`
  return [
    `${PREFIX}   (c) along ${fixed(normal, 2)} from ${fixed(origin, 1)} cm, the face (e) puts` +
      ` the pixel on: the field's surface at ${at}`,
    columns(HEADS) + ' | away: hit cm',
    ...probe.samples.map(
      (p) =>
        columns([
          String(p.s),
          p.distance.toFixed(1),
          String(p.clipmap),
          p.cell.map(cellWord).join(' '),
          p.toward.toFixed(1),
          p.weight.toFixed(2),
          word(p.instance),
          word(p.imprint),
        ]) + ` | ${p.away.toFixed(1)}`,
    ),
  ]
}
