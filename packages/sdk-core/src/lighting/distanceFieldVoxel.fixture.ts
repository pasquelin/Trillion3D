// The kernel's voxel on the CPU (`asset-compiler-rust/src/distance_field/gpu/field.wgsl`, printed in `distanceFieldKernel.ts`), step for
// step, each step rounded as single precision rounds it, over the words the kernel reads (`prepareField`): the rays of a voxel, the
// nearest triangle each meets, the doubt of each meeting — a ray within its doubt of a triangle's edges, of its plane while running along
// it, or of its own ends; two meetings within it —, and the voxel `DOUBTFUL` where the rays in doubt could change its sign. A stand-in for
// the device that settles every voxel's sign at the point it read settles one whose point lies on an edge — a tie single precision
// decides one way and the exact point the other, which every box's grid holds, its faces on voxel centres —, where the device leaves it
// to the CPU. The text this follows is run beside it (`distanceFieldVoxel.test.ts`).
import { echoOfBits } from './distanceFieldGpu.ts'
import {
  DISTANCE_FIELD_KERNEL_DOUBTFUL as DOUBTFUL,
  DISTANCE_FIELD_KERNEL_ECHO_SHIFT as SHIFT,
  DISTANCE_FIELD_KERNEL_MIP_RECORDS,
  DISTANCE_FIELD_KERNEL_NONE as NONE,
  DISTANCE_FIELD_KERNEL_PULLBACK,
} from './distanceFieldKernel.ts'
import type { Scene } from './distanceFieldScene.ts'

const f = Math.fround
const PULLBACK = f(DISTANCE_FIELD_KERNEL_PULLBACK)
/** The words of a node's records, a triangle's and a mip volume's, as the host packs them (`pack`, `distanceFieldGpu.ts`). */
const NODE_WORDS = 16
const TRIANGLE_WORDS = 12
const MIP_WORDS = 4 * DISTANCE_FIELD_KERNEL_MIP_RECORDS
/** The literals of `field.wgsl`: a ray's component with no reciprocal under the first, an edge's least length, a ray along a plane
 *  within the third of its length, and the share of its offset and length a grazing ray's height rounds by. */
const NO_RECIPROCAL = f(1e-20)
const LEAST_LENGTH = f(1e-30)
const ALONG_PLANE = f(1e-5)
const HEIGHT_ROUNDING = f(1e-6)
/** The walk's stack: past the kernel's (`STACK`, 73 for four children and 24 levels). */
const STACK = 128

/** `a · b` in single precision. */
const dot = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) =>
  f(f(f(ax * bx) + f(ay * by)) + f(az * bz))
const dot3 = (a: Float32Array, b: Float32Array) => dot(a[0], a[1], a[2], b[0], b[1], b[2])

/** How far inside the edge `edge` the corner-relative point `start` lies, in the plane of `normal` (`inside_edge`). */
function insideEdge(edge: Float32Array, start: Float32Array, normal: Float32Array) {
  const x = f(f(edge[1] * start[2]) - f(edge[2] * start[1]))
  const y = f(f(edge[2] * start[0]) - f(edge[0] * start[2]))
  const z = f(f(edge[0] * start[1]) - f(edge[1] * start[0]))
  const length = Math.max(f(Math.sqrt(dot3(edge, edge))), LEAST_LENGTH)
  return f(dot(x, y, z, normal[0], normal[1], normal[2]) / length)
}

/** What a ray meets (`Meeting`, `Hit`): whether a meeting is kept, its `t` (-1 for none), a back face, whether it is in doubt, and how
 *  far, as a share of the ray, `t` may lie from double precision's. */
interface Met {
  found: boolean
  t: number
  back: boolean
  doubtful: boolean
  unsure: number
}

/** `into` holding `t`, `back`, `doubtful` and `unsure`, `found` where it is a meeting kept. */
function met(
  into: Met,
  found: boolean,
  t: number,
  back: boolean,
  doubtful: boolean,
  unsure: number,
) {
  into.found = found
  into.t = t
  into.back = back
  into.doubtful = doubtful
  into.unsure = unsure
  return into
}

/**
 * The values `field.wgsl` writes for the voxels at `points` (four floats each, `VoxelJob.points`) of the scene `words` (`prepareField`),
 * two words each into `results` (`VoxelKernel`): every step the kernel's, in single precision, but the nearest triangle's distance,
 * measured on `scene` in double precision at the point the kernel read.
 */
export function kernelField(words: Uint32Array, scene: Scene) {
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  // The head (`pack`): where the nodes, the triangles, the rays and the mips start, in records; the fewest back faces that make a voxel
  // inside; the rays; the doubt.
  const nodesAt = 4 * words[0]
  const trianglesAt = 4 * words[1]
  const enough = words[3]
  const rays = words[4]
  const raysAt = 4 * words[5]
  const mipsAt = 4 * words[6]
  const doubt = floats[7]
  const origin = [0, 1, 2].map((k) => 0.5 * (scene.low[k] + scene.high[k]))
  const [ray, inverse, start, corner, normal, offset, at, ab, bc, ca, from] = Array.from(
    { length: 11 },
    () => new Float32Array(3),
  )
  const hit: Met = { found: false, t: 1, back: false, doubtful: false, unsure: 0 }
  const meeting: Met = { ...hit }
  const entries = new Float32Array(STACK)
  const held = new Uint32Array(STACK)
  const near = new Float32Array(4)
  const kids = new Uint32Array(4)

  /** Where the ray from `point`, `inverse` its reciprocal, enters the box whose low corner starts at word `box` and its high one four
   *  words on, between `least` and `most`; -1 where it does not (`slab`). */
  function slab(box: number, point: Float32Array, least: number, most: number) {
    let entry = least
    let exit = most
    for (let axis = 0; axis < 3; axis++) {
      const low = floats[box + axis]
      const high = floats[box + 4 + axis]
      if (inverse[axis] === 0) {
        if (point[axis] < low || point[axis] > high) return -1
        continue
      }
      const a = f(f(low - point[axis]) * inverse[axis])
      const b = f(f(high - point[axis]) * inverse[axis])
      entry = Math.max(entry, Math.min(a, b))
      exit = Math.min(exit, Math.max(a, b))
    }
    return entry <= exit ? entry : -1
  }

  /** What the ray from `start` along `ray`, `length` long, meets of the triangle at word `record`, either face (`ray_triangle`). */
  function rayTriangle(record: number, length: number) {
    for (let k = 0; k < 3; k++) {
      corner[k] = floats[record + k]
      normal[k] = floats[record + 4 * k + 3]
      offset[k] = start[k] - corner[k]
    }
    const height = dot3(offset, normal)
    const closing = dot3(ray, normal)
    // A ray nearly along the plane: doubtful when it runs within the doubt of it.
    if (Math.abs(closing) < f(ALONG_PLANE * length)) {
      const end = f(height + closing)
      const along = f(height * end) <= 0 || Math.min(Math.abs(height), Math.abs(end)) < doubt
      return met(meeting, false, -1, false, along, 0)
    }
    const reciprocal = f(1 / closing)
    const t = f(-height * reciprocal)
    const along = f(t * length)
    const grazing = f(length * Math.abs(reciprocal))
    const spread = f(f(f(Math.abs(offset[0]) + Math.abs(offset[1])) + Math.abs(offset[2])) + length)
    const unsure = Math.max(doubt, f(f(HEIGHT_ROUNDING * spread) * grazing))
    if (along <= -unsure || along >= f(length + unsure))
      return met(meeting, false, -1, false, false, 0)
    for (let k = 0; k < 3; k++) {
      at[k] = offset[k] + f(ray[k] * t)
      ab[k] = floats[record + 4 + k] - corner[k]
      bc[k] = floats[record + 8 + k] - floats[record + 4 + k]
      ca[k] = corner[k] - floats[record + 8 + k]
    }
    let edge = insideEdge(ab, at, normal)
    if (edge > -unsure) {
      for (let k = 0; k < 3; k++) from[k] = at[k] - ab[k]
      edge = Math.min(edge, insideEdge(bc, from, normal))
    }
    if (edge > -unsure) {
      for (let k = 0; k < 3; k++) from[k] = at[k] + ca[k]
      edge = Math.min(edge, insideEdge(ca, from, normal))
    }
    if (edge <= -unsure) return met(meeting, false, -1, false, false, 0)
    const ends = Math.abs(along) < unsure || Math.abs(f(length - along)) < unsure
    const doubtful = Math.abs(edge) < unsure || ends
    const kept = edge >= 0 && t > 0 && t < 1 ? t : -1
    const back = closing > 0 && (words[record + 3] & 1) === 0
    return met(meeting, false, kept, back, doubtful, f(unsure / length))
  }

  /** The nearest triangle the ray from `start` along `ray` meets for 0 < t < 1, either face, the ray in doubt where a meeting is or two
   *  meetings lie too near each other to tell which is first (`first_hit`): the nearer boxes along the ray walked first. */
  function firstHit() {
    const length = f(Math.sqrt(dot3(ray, ray)))
    const tie = f(doubt / length)
    met(hit, false, 1, false, false, tie)
    const root = slab(nodesAt, start, 0, 1)
    if (root < 0) return hit
    entries[0] = root
    held[0] = 0
    for (let depth = 1; depth > 0;) {
      depth--
      // A box entered within the best meeting's doubt may hold one double precision puts first: it is walked.
      const reach = f(hit.t + hit.unsure)
      if (entries[depth] > reach) continue
      const node = nodesAt + held[depth] * NODE_WORDS
      if (words[node + 8] === NONE) {
        const first = words[node + 12]
        for (let slot = first; slot < first + words[node + 13]; slot++) {
          const { t, back, doubtful, unsure } = rayTriangle(
            trianglesAt + slot * TRIANGLE_WORDS,
            length,
          )
          // A ray in doubt counts only for its doubt: nothing it meets next changes it.
          if (doubtful) return met(hit, hit.found, hit.t, hit.back, true, hit.unsure)
          if (t < 0) continue
          // Two meetings nearer each other than their doubts: which is first is in doubt.
          if (hit.found && Math.abs(f(t - hit.t)) < f(f(unsure + hit.unsure) - tie))
            return met(hit, hit.found, hit.t, hit.back, true, hit.unsure)
          if (t < hit.t) met(hit, true, t, back, false, unsure)
        }
        continue
      }
      // The children the ray enters before `reach`, in the order it enters them, pushed the nearest last: walked first.
      let count = 0
      for (let k = 0; k < 4 && words[node + 8 + k] !== NONE; k++) {
        const kid = words[node + 8 + k]
        const entry = slab(nodesAt + kid * NODE_WORDS, start, 0, reach)
        if (entry < 0) continue
        let slot = count++
        for (; slot > 0 && near[slot - 1] > entry; slot--) {
          near[slot] = near[slot - 1]
          kids[slot] = kids[slot - 1]
        }
        near[slot] = entry
        kids[slot] = kid
      }
      for (let k = count; k > 0; k--, depth++) {
        entries[depth] = near[k - 1]
        held[depth] = kids[k - 1]
      }
    }
    return hit
  }

  /** The rays of the voxel at `point` of the mip volume at word `mip`, `trace` long, cast as `field` casts them: the back faces met for
   *  certain and the rays in doubt, the cast stopped once enough back faces are met or the rays left, with those in doubt, could not
   *  make enough. */
  function cast(point: Float32Array, mip: number, trace: number) {
    let back = 0
    let open = 0
    const pull = f(PULLBACK * trace)
    for (let shot = 0; shot < rays && back + open + rays - shot >= enough; shot++) {
      const direction = raysAt + 4 * shot
      for (let a = 0; a < 3; a++) {
        ray[a] = floats[direction + a] * trace
        inverse[a] = Math.abs(ray[a]) < NO_RECIPROCAL ? 0 : 1 / ray[a]
        start[a] = point[a] - f(pull * floats[direction + a])
      }
      // A ray that misses the mip's volume meets nothing: every triangle lies a voxel or more inside it.
      if (slab(mip, point, 0, 1) < 0) continue
      const found = firstHit()
      if (found.doubtful) open++
      else if (found.back && ++back >= enough) break
    }
    return { back, open }
  }

  return (points: Float32Array, results: Uint32Array) => {
    const bits = new Uint32Array(points.buffer, points.byteOffset, points.length)
    const values = new Float32Array(results.buffer, results.byteOffset, results.length)
    for (let k = 0; k < points.length / 4; k++) {
      const point = points.subarray(4 * k, 4 * k + 3)
      const mip = mipsAt + points[4 * k + 3] * MIP_WORDS
      const trace = floats[mip + 3]
      // The nearest triangle looked for a doubt past the trace distance: one that near it is the CPU's to find or not.
      const reach = f(trace + doubt)
      const [x, y, z] = [0, 1, 2].map((a) => point[a] + origin[a])
      const squared = scene.nearest(x, y, z, reach)
      const nearest = squared < 0 ? reach : Math.sqrt(squared)
      const edge = Math.abs(nearest - trace) < doubt && nearest < reach
      // The second word: the back faces met for certain, the echo of the point read, `DOUBTFUL` where a step was in doubt.
      const echo = echoOfBits(bits, 4 * k) << SHIFT
      const second = (back: number, doubtful: boolean) =>
        (back | echo | (doubtful ? DOUBTFUL : 0)) >>> 0
      if (!(nearest < trace)) {
        values[2 * k] = trace
        results[2 * k + 1] = second(0, edge)
        continue
      }
      const { back, open } = cast(point, mip, trace)
      const inside = back >= enough
      values[2 * k] = inside ? -nearest : nearest
      // A ray in doubt leaves the sign open only while the rays counted for certain are too few and with those in doubt are enough.
      results[2 * k + 1] = second(back, edge || (!inside && back + open >= enough))
    }
  }
}
