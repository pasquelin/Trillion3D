// The TypeScript twin of the push field's shaders (`pushWgsl.ts`), step for step: the deposit of
// a pusher (`pushDeposit`), the pass over the whole field (`pushUpdateMain`) and the read of it
// (`pushTexels`) and a blade's bend under it (`pushBend`), on texels held as two numbers each, row by row. A test runs frames on it as the
// device would, and holds it to the shipped text (`shaderRun`).
import {
  PUSH_FADE_TEXELS,
  PUSH_FIELD_SIDE,
  PUSH_FIELD_TEXEL,
  PUSH_FLOOR,
  PUSH_FORWARD,
  PUSH_FULL_SPEED,
  PUSH_LIFE_SECONDS,
} from './pushWgsl.ts'

const SIDE = PUSH_FIELD_SIDE,
  MASK = SIDE - 1,
  TINY = 1e-12

/** A field's texels, all upright: two numbers a texel, `SIDE` texels a row. */
export const pushTexels = () => new Float64Array(2 * SIDE * SIDE)

/** `pushDeposit`: the push `v` at `q` after the pusher at `(px, pz)` of radius `r`, moving at
 *  `(vx, vz)` for `seconds`. */
export function pushDeposit(
  v: readonly [number, number],
  q: readonly [number, number],
  pusher: readonly [number, number, number],
  velocity: readonly [number, number],
  seconds: number,
): [number, number] {
  const [px, pz, r] = pusher,
    [vx, vz] = velocity
  const tx = px - vx * seconds,
    tz = pz - vz * seconds
  const ax = px - tx,
    az = pz - tz,
    along = ax * ax + az * az
  const t =
    along > TINY ? Math.min(Math.max(((q[0] - tx) * ax + (q[1] - tz) * az) / along, 0), 1) : 0
  const ox = q[0] - (tx + ax * t),
    oz = q[1] - (tz + az * t),
    d2 = ox * ox + oz * oz
  if (d2 >= r * r) return [v[0], v[1]]
  const speed = Math.hypot(vx, vz)
  const s = d2 > TINY ? 1 / Math.sqrt(d2) : 0
  const f = speed * speed > TINY ? (PUSH_FORWARD * Math.min(speed / PUSH_FULL_SPEED, 1)) / speed : 0
  const wx = vx * f + ox * s,
    wz = vz * f + oz * s,
    w2 = wx * wx + wz * wz
  if (w2 <= TINY) return [v[0], v[1]]
  const e = d2 / (r * r)
  const k = (1 / Math.sqrt(w2)) * (1 - e * e)
  const push: [number, number] = [wx * k, wz * k]
  return push[0] * push[0] + push[1] * push[1] > v[0] * v[0] + v[1] * v[1] ? push : [v[0], v[1]]
}

/** A frame's pass (`pushUpdateMain`): `now` written from `before`, the window at `origin` read from
 *  the one at `was`, under `pushers` (`[x, z, radius, vx, vz]` from `origin`'s corner, metres). */
export function pushUpdate(
  before: Float64Array,
  now: Float64Array,
  origin: readonly [number, number],
  was: readonly [number, number],
  fall: number,
  seconds: number,
  pushers: readonly (readonly number[])[],
  carry = true,
) {
  for (let sy = 0; sy < SIDE; sy++)
    for (let sx = 0; sx < SIDE; sx++) {
      const cx = origin[0] + ((sx - origin[0]) & MASK),
        cz = origin[1] + ((sy - origin[1]) & MASK),
        at = 2 * (sy * SIDE + sx)
      let v: [number, number] = [0, 0]
      if (carry && cx >= was[0] && cz >= was[1] && cx < was[0] + SIDE && cz < was[1] + SIDE) {
        const l = Math.hypot(before[at], before[at + 1]),
          k = l > 0 ? Math.max(l - fall, 0) / l : 0
        v = [before[at] * k, before[at + 1] * k]
      }
      const q = [
        (cx - origin[0] + 0.5) * PUSH_FIELD_TEXEL,
        (cz - origin[1] + 0.5) * PUSH_FIELD_TEXEL,
      ] as const
      for (const [x, z, r, vx, vz] of pushers) v = pushDeposit(v, q, [x, z, r], [vx, vz], seconds)
      if (v[0] * v[0] + v[1] * v[1] < PUSH_FLOOR * PUSH_FLOOR) v = [0, 0]
      now[at] = v[0]
      now[at + 1] = v[1]
    }
}

/** `pushTexels`: the push of `field`, its window at `origin`, at `(x, z)`, world metres. */
export function pushRead(
  field: Float64Array,
  origin: readonly [number, number],
  x: number,
  z: number,
) {
  const gx = x / PUSH_FIELD_TEXEL - origin[0] - 0.5,
    gz = z / PUSH_FIELD_TEXEL - origin[1] - 0.5,
    last = SIDE - 1
  const edge = Math.min(gx, gz, last - gx, last - gz)
  if (!(edge > 0)) return [0, 0]
  const ix = Math.floor(gx),
    iz = Math.floor(gz),
    fx = gx - ix,
    fz = gz - iz
  const load = (dx: number, dz: number, k: number) =>
    field[2 * (((origin[1] + iz + dz) & MASK) * SIDE + ((origin[0] + ix + dx) & MASK)) + k]
  const fade = Math.min(edge / PUSH_FADE_TEXELS, 1)
  return [0, 1].map((k) => {
    const a = load(0, 0, k) + (load(1, 0, k) - load(0, 0, k)) * fx,
      b = load(0, 1, k) + (load(1, 1, k) - load(0, 1, k)) * fx
    return (a + (b - a) * fz) * fade
  })
}

/** The texel cell `(cx, cz)` lies at, row by row, its first number's index. */
export const texelOf = (cx: number, cz: number) => 2 * ((cz & MASK) * SIDE + (cx & MASK))

/** `pushBend`: a blade's bend, in quarter turns, under the push `push`, its variety's wake
 *  `trample` (`bladeTrample`: the seconds it stays laid, those by which it stands, how far it lies). */
export function pushBend(push: readonly number[], trample: readonly number[]): [number, number] {
  const l = Math.hypot(push[0]!, push[1]!)
  if (!(l > 0)) return [0, 0]
  const age = (1 - Math.min(l, 1)) * PUSH_LIFE_SECONDS
  const [e0, e1] = [trample[0]!, trample[1]!]
  const t = Math.min(Math.max((age - e0) / (e1 - e0), 0), 1)
  const k = (trample[2]! * (1 - t * t * (3 - 2 * t))) / l
  return [push[0]! * k, push[1]! * k]
}
