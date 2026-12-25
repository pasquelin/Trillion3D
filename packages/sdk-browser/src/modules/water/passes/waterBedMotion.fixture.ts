// The bed's motion (`waterBedMotionWgsl.ts`) run in JavaScript from the shipped text over a level water and a level bed, a camera
// that looks down at them and a normal the same over the view: the vector it writes, and where the bed's point it stands for was
// drawn in the last image, by the angles alone.
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { waterBedMotionWgsl } from './waterBedMotionWgsl.ts'

const PROGRAM = waterBedMotionWgsl()
const flags = shaderRun<{ waterFlag: (ior: number) => number; waterBendOf: (f: number) => number }>(
  PROGRAM,
  ['waterFlag', 'waterBendOf'],
  {},
)
/** The flag the shading writes where the bed is seen through water, and the index it tells. */
const FLAG_OF_WATER = Math.round(flags.waterFlag(1.333) * 255)
export const IOR = flags.waterBendOf(FLAG_OF_WATER)

type Vec = readonly number[]
const dot = (a: Vec, b: Vec) => a.reduce((sum, v, i) => sum + v * b[i]!, 0)
const unit = (v: Vec) => v.map((c) => c / Math.hypot(...v))

/** The render grid. */
const GRID = [32, 32] as const
/** The column a wave's lean is told from. */
const MIDDLE = 16
const NEAR = 0.1
const ZOOM = 2

/** An image of the water: the eye over it, how far the view is pitched down from the level, radians, and the surface's normal. */
export interface BedView {
  readonly eye: Vec
  readonly pitch: number
  readonly normal: Vec
  /** How much more the surface leans to the right from one texel to the next, about the middle texel: a wave. */
  readonly curl?: number
  /** How many times narrower than a right angle's the view's half width is: 2 unless said. */
  readonly zoom?: number
}

/** The rows of the view of `v`: its right, its up and its way in. */
const axesOf = ({ pitch }: BedView) => {
  const [s, c] = [Math.sin(pitch), Math.cos(pitch)]
  return { right: [1, 0, 0], up: [0, c, -s], ahead: [0, -s, -c] }
}

/** The view-projection of `v` from the eye `from`, reversed depth without a far plane, and its inverse, by columns. */
function matricesOf(v: BedView, from: Vec) {
  const { right, up, ahead } = axesOf(v)
  const back = from.map((c, i) => c - v.eye[i]!)
  const S = v.zoom ?? ZOOM
  const row = (axis: Vec, scale: number) => [...axis.map((c) => c * scale), dot(axis, back) * scale]
  const rows = [row(right, S), row(up, S), [0, 0, 0, NEAR], row(ahead, 1)]
  const columns = [0, 1, 2, 3].flatMap((k) => rows.map((r) => r[k]!))
  const inverse = [
    ...[...right.map((c) => c / S), 0],
    ...[...up.map((c) => c / S), 0],
    ...[...back.map((c) => -c / NEAR), 1 / NEAR],
    ...[...ahead, 0],
  ]
  return { columns, inverse }
}

/** The pixel of the world's `point` in the view `v`, and its device depth. */
function drawn(v: BedView, point: Vec) {
  const { right, up, ahead } = axesOf(v)
  const way = point.map((c, i) => c - v.eye[i]!)
  const w = dot(ahead, way)
  const [x, y] = [dot(right, way), dot(up, way)].map((c) => (c * (v.zoom ?? ZOOM)) / w)
  return { at: [(x! * 0.5 + 0.5) * GRID[0], (0.5 - y! * 0.5) * GRID[1]], z: NEAR / w }
}

/** The point of the level `height` that the straight ray of the pixel `at` meets. */
function levelAt(v: BedView, at: Vec, height: number) {
  const { right, up, ahead } = axesOf(v)
  const x = ((at[0]! / GRID[0]) * 2 - 1) / (v.zoom ?? ZOOM),
    y = (1 - (at[1]! / GRID[1]) * 2) / (v.zoom ?? ZOOM)
  const way = ahead.map((c, i) => c + right[i]! * x + up[i]! * y)
  const t = (height - v.eye[1]!) / way[1]!
  return v.eye.map((c, i) => c + way[i]! * t)
}

/** The bed's point the pixel `at` of `v` shows through the water, `depth` under it, of index `ior` (Snell's law). */
export function bedSeen(v: BedView, at: Vec, depth: number, ior: number) {
  const P = levelAt(v, at, 0)
  const [lean, up, away] = v.normal as [number, number, number]
  const N = unit([lean + (v.curl ?? 0) * (at[0]! - MIDDLE - 0.5), up, away])
  const toward = unit(P.map((c, i) => c - v.eye[i]!))
  const cos = -dot(toward, N)
  const inside = Math.sqrt(1 - (1 - cos * cos) / (ior * ior))
  const bent = toward.map((c, i) => c / ior + N[i]! * (cos / ior - inside))
  return P.map((c, i) => c + (bent[i]! * depth) / -bent[1]!)
}

/** Where the view `v` draws the bed's point `bed`: the pixel that shows it, by Newton's steps from `from`. */
export function pixelShowing(v: BedView, bed: Vec, from: Vec, depth: number, ior: number) {
  let at = [...from]
  const miss = (p: Vec) => {
    const seen = bedSeen(v, p, depth, ior)
    return [seen[0]! - bed[0]!, seen[2]! - bed[2]!]
  }
  for (let step = 0; step < 12; step++) {
    const here = miss(at)
    const h = 1e-4
    const dx = miss([at[0]! + h, at[1]!]).map((c, i) => (c - here[i]!) / h),
      dy = miss([at[0]!, at[1]! + h]).map((c, i) => (c - here[i]!) / h)
    const area = dx[0]! * dy[1]! - dx[1]! * dy[0]!
    at = [
      at[0]! - (here[0]! * dy[1]! - here[1]! * dy[0]!) / area,
      at[1]! - (dx[0]! * here[1]! - dx[1]! * here[0]!) / area,
    ]
  }
  return at
}

type Run = {
  waterBedAt: (p: number[]) => void
  keptNormal: (n: number[]) => number
  decodeVector: (word: number) => number[]
  hasOwnMotion: (word: number) => boolean
  encodeOwnVector: (v: number[], own: boolean) => number
}

/** What the pass is given beside its two images: the water's depth and flag, whether the last normals are held, and what the two
 *  jitters lie apart. */
export interface BedRun {
  readonly depth: number
  readonly flag?: number
  readonly held?: boolean
  readonly dry?: boolean
  /** How deep a stone under the texel itself leaves the water, where one lies there. */
  readonly stone?: number
  /** How much more the surface leans to the right from one texel to the next, and the two images' jitters to the right. */
  readonly curl?: number
  readonly jitters?: readonly [now: number, before: number]
  /** The last image's grid over this one's: 1 unless the scale of the resolution moved. */
  readonly grown?: number
  /** How far the bed moved by itself since the last image, metres, along the level. */
  readonly moved?: Vec
  /** The columns of texels that hold what moved, all unless told, and how deep it lies there. */
  readonly movedIn?: { readonly columns: Vec; readonly depth?: number }
}

/** The motion written at the texel `p` of the image `now` after the image `before`, in pixels; none where the surface's vector
 *  stays. */
export function bedMotion(now: BedView, before: BedView, p: Vec, run: BedRun, text = PROGRAM) {
  const { depth, flag = FLAG_OF_WATER, held = true, dry = false } = run
  const { stone = depth, curl = 0, jitters = [0, 0], grown = 1, moved, movedIn } = run
  const moves = (c: Vec) => !movedIn || movedIn.columns.includes(c[0]!)
  const stored: number[][] = []
  const [w, h] = GRID
  const { inverse } = matricesOf(now, now.eye)
  const last = matricesOf(before, now.eye)
  const stood = JSON.stringify([now.eye, now.pitch]) === JSON.stringify([before.eye, before.pitch])
  const zAt = (c: Vec, level: number) =>
    drawn(now, levelAt(now, [c[0]! + 0.5, c[1]! + 0.5], level)).z
  // The normal the texel `c` holds: the surface's where the jitter brings its centre from.
  const leant = (v: BedView, c: Vec, jitter: number) =>
    unit([
      v.normal[0]! + curl * (c[0]! - p[0]! - jitter) + (v.curl ?? 0) * (c[0]! - MIDDLE - jitter),
      v.normal[1]!,
      v.normal[2]!,
    ])
  // The one the last image's texel `c` held, on its own grid.
  const leantBefore = (c: Vec) =>
    leant(
      before,
      c.map((v) => (v + 0.5) / grown - 0.5),
      jitters[1] / grown,
    )
  // The vector the velocity stage gave the bed there, before the water covered it: seen straight, the camera's motion in it.
  const ownAt = (c: Vec) => {
    const at = [c[0]! + 0.5, c[1]! + 0.5]
    const from = drawn(
      before,
      levelAt(now, at, -depth).map((v, i) => v - (moved?.[i] ?? 0)),
    ).at
    return [((at[0]! - from[0]!) * 2) / w, (-(at[1]! - from[1]!) * 2) / h]
  }
  const scope = {
    view: {
      prevViewProj: new Mat([...last.columns]),
      invViewProj: new Mat([...inverse]),
      prevInvViewProj: new Mat([...last.inverse]),
      render: [w, h, 1 / w, 1 / h],
      prevRender: [w * grown, h * grown, 1 / (w * grown), 1 / (h * grown)],
      params: [0, 0, 0, 0],
      draws: [0, stood ? 1 : 0, 0, 0],
    },
    since: {
      apart: [(jitters[1] / grown - jitters[0]) / w, 0],
      held: held ? 1 : 0,
      moves: moved ? 1 : 0,
    },
    ownVectors: (c: Vec) => [moved && moves(c) ? pass.encodeOwnVector(ownAt(c), true) : 0, 0, 0, 0],
    waterDepth: (c: Vec) => zAt(c, 0),
    opaqueDepth: (c: Vec) =>
      zAt(
        c,
        c[0] === p[0] && c[1] === p[1]
          ? -stone
          : movedIn?.depth && moves(c)
            ? -movedIn.depth
            : -depth,
      ),
    waterNormals: (c: Vec) => [...leant(now, c, jitters[0]), 0],
    waterSpecular: () => [0, 0, 0, flag],
    lastNormals: (c: Vec) => [dry ? 0 : pass.keptNormal(leantBefore(c)), 0, 0, 0],
    pack2x16unorm: ([a, b]: number[]) =>
      (Math.round(a! * 65535) | (Math.round(b! * 65535) << 16)) >>> 0,
    unpack2x16unorm: (word: number) => [(word & 0xffff) / 65535, (word >>> 16) / 65535],
    // The last normals about the corner `at`, in a gather's order.
    textureDimensions: () => GRID,
    lastPoint: null,
    textureGather: (_: number, read: (c: Vec) => number[], __: null, at: Vec) => {
      const [x, y] = at.map((v, axis) => Math.floor(v * GRID[axis]! - 0.5)) as [number, number]
      return [
        [x, y + 1],
        [x + 1, y + 1],
        [x + 1, y],
        [x, y],
      ].map((c) => read(c)[0]!)
    },
    normalsOut: 'normals',
    vectorOut: 'vectors',
    textureLoad: (read: (c: Vec) => number | number[], c: Vec) => read(c),
    textureStore: (to: string, _p: Vec, value: number[]) =>
      void (to === 'vectors' && stored.push(value)),
  }
  const pass = shaderRun<Run>(
    text,
    ['waterBedAt', 'keptNormal', 'decodeVector', 'hasOwnMotion', 'encodeOwnVector'],
    scope,
  )
  pass.waterBedAt([...p])
  if (!stored.length) return undefined
  const [x, y] = pass.decodeVector(stored[0]![0]!)
  return { pixels: [(x! * w) / 2, (-y! * h) / 2], own: pass.hasOwnMotion(stored[0]![0]!) }
}
