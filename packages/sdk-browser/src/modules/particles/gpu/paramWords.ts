// A pool's `Params` words (`stepLayout.ts`): its emitter's modules, each defaulted as its declaration
// says (`../../../../../sdk-core/src/modules/particles/particleModules.ts`). Written when the page changes them
// (`ParticlePool.revision`), never per image.
import type { ResolvedSpawn } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { rangeOf } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import type {
  ParticleColor,
  ParticleShape,
} from '../../../../../sdk-core/src/modules/particles/particleModules.ts'
import { PARAMS } from './stepLayout.ts'
import { length3 } from '../../../../../math/src/vector/vector.ts'

const at = PARAMS.at
const ZERO = [0, 0, 0] as const

/** The four words of `shape`'s sizes (`spawnWgsl.ts`), `triangles` a mesh's count. */
function shapeWords(shape: ParticleShape | undefined, triangles: number): number[] {
  switch (shape?.kind) {
    case 'box':
      return [...(shape.size ?? [1, 1, 1]), shape.surface ? 1 : 0]
    case 'sphere':
      return [shape.radius ?? 1, shape.surface ? 1 : 0, 0, 0]
    case 'cylinder':
      return [shape.radius ?? 1, shape.height ?? 1, shape.surface ? 1 : 0, 0]
    case 'disc':
      return [shape.radius ?? 1, shape.innerRadius ?? 0, 0, 0]
    case 'mesh':
      return [triangles, 0, 0, 0]
    default:
      return [0, 0, 0, 0]
  }
}

/** The cone's frame about `direction`: two unit tangents and the unit axis, the first tangent the
 *  world axis least along it crossed with it. */
function coneFrame(direction: readonly number[]) {
  const length = length3(direction[0], direction[1], direction[2])
  const [ax, ay, az] = direction.map((x) => x / length)
  const [hx, hy, hz] = Math.abs(ax) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  let [ux, uy, uz] = [ay * hz - az * hy, az * hx - ax * hz, ax * hy - ay * hx]
  const norm = length3(ux, uy, uz)
  ;[ux, uy, uz] = [ux / norm, uy / norm, uz / norm]
  return [
    [ux, uy, uz],
    [ay * uz - az * uy, az * ux - ax * uz, ax * uy - ay * ux],
    [ax, ay, az],
  ]
}

/** `vector` made unit. */
const unit = (vector: readonly number[]) => {
  const length = length3(vector[0], vector[1], vector[2])
  return vector.map((x) => x / length)
}

/** Writes the look and the motion a newborn is drawn from. */
function writeBirth(out: Float32Array, spawn: ResolvedSpawn, triangles: number) {
  out.set(shapeWords(spawn.shape, triangles), at.shape)
  out.set(spawn.shape?.offset ?? ZERO, at.offset)
  out[at.aspect] = spawn.aspect ?? 1
  const [u, v, axis] = coneFrame(spawn.direction ?? [0, 1, 0])
  out.set(u, at.coneU)
  out.set(v, at.coneV)
  out.set(axis, at.coneAxis)
  out[at.cosSpread] = Math.cos(spawn.spread ?? 0)
  out.set(rangeOf(spawn.lifetime ?? 1), at.lifetime)
  out.set(rangeOf(spawn.speed ?? 1), at.speed)
  out.set(rangeOf(spawn.size ?? 0.1), at.size)
  out.set(rangeOf(spawn.normalSpeed ?? 0), at.normalSpeed)
  out.set(rangeOf(spawn.rotation ?? 0), at.rotation)
  out.set(rangeOf(spawn.spin ?? 0), at.spin)
  const color = spawn.color ?? [1, 0.8, 0.5, 1]
  const [a, b] = (Array.isArray(color[0]) ? color : [color, color]) as readonly ParticleColor[]
  out.set(a, at.colorA)
  out.set(b, at.colorB)
}

/** Writes the drag's, the wind's and the curl noise's words. */
function writeFields(out: Float32Array, { drag, wind, curlNoise: curl }: ResolvedSpawn) {
  out[at.drag] = drag ?? 0
  out[at.resistance] = wind ? (wind.resistance ?? 1) : 0
  out[at.curlStrength] = curl?.strength ?? 1
  out[at.curlFrequency] = curl?.frequency ?? 1
  new Uint32Array(out.buffer)[at.curlSeed] = (curl?.seed ?? 0) >>> 0
}

/** Writes the attractor's and the vortex's words. */
function writePulls(out: Float32Array, { attractor, vortex }: ResolvedSpawn) {
  out.set(attractor?.position ?? ZERO, at.attractor)
  out[at.attraction] = attractor?.strength ?? 1
  out[at.attractorRadius] = attractor?.radius ?? 0
  out[at.attractorFalloff] = attractor?.falloff ?? 0
  out[at.killRadius] = attractor?.killRadius ?? 0
  out.set(vortex?.center ?? ZERO, at.vortexCenter)
  out[at.vortexSpeed] = vortex?.speed ?? 1
  out.set(unit(vortex?.axis ?? [0, 1, 0]), at.vortexAxis)
  out[at.vortexPull] = vortex?.pull ?? 0
}

/** Writes the kill volume's words: a box's half size, or a sphere's radius. */
function writeKill(out: Float32Array, { killVolume: kill }: ResolvedSpawn) {
  out.set(kill?.center ?? ZERO, at.killCenter)
  out[at.killInvert] = kill?.invert ? 1 : 0
  const sphere = kill?.kind === 'sphere'
  out.set(
    sphere ? [kill.radius ?? 1, 0, 0] : (kill?.size ?? [1, 1, 1]).map((x) => x / 2),
    at.killExtent,
  )
  out[at.killSphere] = sphere ? 1 : 0
}

/** Writes the collision's words as Unreal's GPU particles take its response: a bounce its
 *  restitution and one less its friction, a stop and a kill neither, a kill its death. */
function writeCollision(out: Float32Array, { collision }: ResolvedSpawn) {
  const bounce = (collision?.response ?? 'bounce') === 'bounce'
  out[at.collide] = bounce ? (collision?.restitution ?? 0.5) : 0
  out[at.collide + 1] = bounce ? 1 - (collision?.friction ?? 0) : 0
  out[at.collide + 2] = collision?.radiusScale ?? 1
  out[at.collide + 3] = collision?.radiusBias ?? 0
  out[at.collideBounds] = collision?.depthBounds ?? 5
  out[at.collideKill] = collision?.response === 'kill' ? 1 : 0
}

/** Writes `spawn`'s words into `out` (`PARAMS.words`), `triangles` its mesh shape's triangles. */
export function writeParams(out: Float32Array<ArrayBuffer>, spawn: ResolvedSpawn, triangles = 0) {
  writeBirth(out, spawn, triangles)
  writeFields(out, spawn)
  writePulls(out, spawn)
  writeKill(out, spawn)
  writeCollision(out, spawn)
  return out
}
