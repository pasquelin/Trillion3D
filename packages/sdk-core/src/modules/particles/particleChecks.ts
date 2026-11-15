// The checks of an emitter's modules (`./particleModules.ts`), each refusal by name: a module the
// GPU could not draw from is refused where the page wrote it, never on the image.
import type { ParticleSpawn } from './emitter.ts'
import type { ParticleColorKey, ParticleKey, ParticleShape } from './particleModules.ts'
import { lengthQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { isImageSize } from '../../../../math/src/scalar/integers.ts'
import { floored, PARTICLE_TOPS } from './particleBounds.ts'

const SHAPES = ['point', 'box', 'sphere', 'cylinder', 'disc', 'mesh']

/** Throws `code: message` unless `ok`. */
function need(ok: boolean, code: string, message: string) {
  if (!ok) throw new Error(`${code}: ${message}`)
}

/** Whether `values`, when given, are `length` finite numbers in any array — an array, a typed
 *  array —, one a number alone, never in an array (a range: one, or two). */
const finite = (values: unknown, length: number) =>
  values === undefined ||
  (length === 1
    ? Number.isFinite(values)
    : typeof values === 'object' &&
      values !== null &&
      (values as ArrayLike<unknown>).length === length &&
      Array.prototype.every.call(values, Number.isFinite))

const AXES = ['x', 'y', 'z', 'w'] as const

/** `v` read into `out`, as many numbers as `out` holds: those of any array of that length, or a
 *  vector's `x, y, z` (and `w`: a `Vector3`, a `Quaternion`); NaN for what it lacks, which the place's
 *  check refuses. Nothing allocated: an emitter following its actor reads it at every image. */
export function readPlace(out: Float64Array, v: unknown) {
  const list = v as ArrayLike<unknown> | null | undefined,
    listed = typeof list?.length === 'number'
  for (let c = 0; c < out.length; c++) {
    const x = listed
      ? list!.length === out.length
        ? list![c]
        : undefined
      : (v as Record<string, unknown> | null | undefined)?.[AXES[c]]
    out[c] = typeof x === 'number' ? x : Number.NaN
  }
  return out
}

const placed = new Float64Array(3),
  turn = new Float64Array(4)
const PLACE =
  'an origin and an acceleration are three finite numbers, an orientation a unit quaternion'

/** The emitter's place, three finite numbers, and its turn, a unit quaternion, each where given —
 *  as `readPlace` reads them —; refused by name. */
export function checkPlace(origin: unknown, orientation: unknown) {
  need(
    (origin === undefined || readPlace(placed, origin).every(Number.isFinite)) &&
      (orientation === undefined ||
        (readPlace(turn, orientation).every(Number.isFinite) &&
          Math.abs(lengthQuaternion(turn) - 1) < 1e-3)),
    'PARTICLE_PLACE',
    PLACE,
  )
}

/** Whether `value`, when given, is a range (`ParticleRange`): a finite number, or two in an array. */
export const finiteRange = (value: unknown) => finite(value, 1) || finite(value, 2)

function checkShape(shape: ParticleShape) {
  const code = 'PARTICLE_SHAPE'
  need(SHAPES.includes(shape.kind), code, `a shape is one of ${SHAPES.join(', ')}`)
  need(finite(shape.offset, 3), code, 'an offset is three finite numbers')
  const sizes = shape.kind === 'box' ? (shape.size ?? []) : []
  need(
    finite(shape.kind === 'box' ? shape.size : undefined, 3),
    code,
    'a box size is three numbers',
  )
  need(
    sizes.every((size) => floored(size, 'shape.size')) &&
      floored('radius' in shape ? shape.radius : undefined, 'shape.radius') &&
      floored('height' in shape ? shape.height : undefined, 'shape.height'),
    code,
    'a radius and a height are positive, a box size 0 or more',
  )
  if (shape.kind === 'disc')
    need(
      floored(shape.innerRadius, 'shape.innerRadius') &&
        (shape.innerRadius ?? 0) <= (shape.radius ?? 1),
      code,
      'a disc’s inner radius is from 0 to its radius',
    )
  if (shape.kind === 'mesh') checkMesh(code, shape.positions, shape.indices)
}

function checkMesh(code: string, positions: ArrayLike<number>, indices?: ArrayLike<number>) {
  const vertices = positions?.length / 3
  need(
    Number.isInteger(vertices) && Array.prototype.every.call(positions, Number.isFinite),
    code,
    'a mesh’s positions are three finite numbers a vertex',
  )
  const corners = indices?.length ?? positions.length / 3
  need(corners >= 3 && corners % 3 === 0, code, 'a mesh has whole triangles, one at least')
  if (indices)
    need(
      Array.prototype.every.call(
        indices,
        (i: number) => Number.isInteger(i) && i >= 0 && i < vertices,
      ),
      code,
      'a mesh’s indices name its vertices',
    )
}

/** A curve: keys at shares of the life from 0 to 1, in order, each with its value or colour. */
function checkCurve(keys: readonly (ParticleKey | ParticleColorKey)[] | undefined) {
  if (keys === undefined) return
  need(
    keys.length > 0 &&
      keys.every(
        (key, i) =>
          floored(key.at, 'curve.at') &&
          key.at <= PARTICLE_TOPS['curve.at'] &&
          (i === 0 || key.at >= keys[i - 1].at) &&
          ('color' in key ? finite(key.color, 4) : Number.isFinite(key.value)),
      ),
    'PARTICLE_CURVE',
    'a curve is one key at least, its shares of the life from 0 to 1 in order, each with a finite value',
  )
}

function checkForces({ drag, wind, curlNoise, attractor, vortex, killVolume }: ParticleSpawn) {
  const code = 'PARTICLE_FORCE'
  need(
    floored(drag, 'drag') &&
      floored(wind?.resistance, 'wind.resistance') &&
      finite(wind?.velocity, 3),
    code,
    'a drag and a resistance are 0 or more, a wind three finite numbers',
  )
  need(
    finite(curlNoise?.strength, 1) &&
      floored(curlNoise?.frequency, 'curlNoise.frequency') &&
      finite(curlNoise?.pan, 3) &&
      (curlNoise?.seed === undefined || Number.isInteger(curlNoise.seed)),
    code,
    'a curl noise has a finite strength, a positive frequency, a finite pan and a whole seed',
  )
  need(
    finite(attractor?.position, 3) &&
      finite(attractor?.strength, 1) &&
      floored(attractor?.radius, 'attractor.radius') &&
      floored(attractor?.falloff, 'attractor.falloff') &&
      floored(attractor?.killRadius, 'attractor.killRadius'),
    code,
    'an attractor has a finite place and strength, a radius, falloff and kill radius of 0 or more',
  )
  const axis = vortex?.axis
  need(
    finite(axis, 3) &&
      (!axis || axis.some(Boolean)) &&
      finite(vortex?.center, 3) &&
      finite(vortex?.speed, 1) &&
      finite(vortex?.pull, 1),
    code,
    'a vortex has a non-zero axis, a finite centre, speed and pull',
  )
  need(
    (killVolume?.kind ?? 'box') in { box: 1, sphere: 1 } &&
      finite(killVolume?.center, 3) &&
      finite(killVolume?.size, 3) &&
      (killVolume?.size ?? [1]).every((x) => floored(x, 'killVolume.size')) &&
      floored(killVolume?.radius, 'killVolume.radius'),
    code,
    'a kill volume is a box of positive size or a sphere of positive radius, its centre finite',
  )
}

/** A culling: a positive distance and radius, a time of 0 or more, a reaction it names. */
function checkCull(cull: ParticleSpawn['cull']) {
  need(
    floored(cull?.distance, 'cull.distance') &&
      floored(cull?.radius, 'cull.radius') &&
      floored(cull?.outsideView, 'cull.outsideView') &&
      [undefined, 'asleepAndClear', 'asleep', 'pause'].includes(cull?.reaction),
    'PARTICLE_CULL',
    'a distance and a radius above 0, a time of 0 or more, a reaction asleepAndClear, asleep or pause',
  )
}

/** A collision: a response it names, a restitution and a radius scale of 0 or more, a friction
 *  from 0 to 1, a finite radius bias and positive depth bounds. */
function checkCollision(collision: ParticleSpawn['collision']) {
  // Read field by field as `checkCull` reads its own: the gzip core compresses the two alike.
  need(
    floored(collision?.restitution, 'collision.restitution') &&
      floored(collision?.friction, 'collision.friction') &&
      (collision?.friction ?? 0) <= PARTICLE_TOPS['collision.friction'] &&
      floored(collision?.radiusScale, 'collision.radiusScale') &&
      finite(collision?.radiusBias, 1) &&
      floored(collision?.depthBounds, 'collision.depthBounds') &&
      [undefined, 'bounce', 'stop', 'kill'].includes(collision?.response),
    'PARTICLE_COLLISION',
    'a response bounce, stop or kill, a restitution and a radius scale of 0 or more, a friction from 0 to 1, positive depth bounds',
  )
}

/** A flipbook: a picture, a grid of whole columns and rows, whole frames within it, a rate of 0 or
 *  more, a finite start frame, a mode it names. A grid and its frames are whole sizes as an image's
 *  are: the frames past the grid's last leave none. */
function checkFlipbook(book: ParticleSpawn['flipbook']) {
  if (!book) return
  const { image, grid = [1, 1], frames = 1 } = book
  need(
    isImageSize(image?.width, image?.height) &&
      isImageSize(grid[0], grid[1]) &&
      isImageSize(frames, grid[0] * grid[1] - frames + 1) &&
      floored(book.rate, 'flipbook.rate') &&
      finiteRange(book.startFrame) &&
      [undefined, 'life', 'rate', 'random'].includes(book.mode),
    'PARTICLE_FLIPBOOK',
    'a picture, a whole grid and frames within it, a rate of 0 or more, a start, a mode life, rate or random',
  )
}

/** Checks every module of `spawn` and the look, its place apart (`checkPlace`); throws the first
 *  refused, by name. */
export function checkModules(spawn: ParticleSpawn) {
  const { acceleration, color, fade } = spawn
  need(finite(acceleration, 3), 'PARTICLE_PLACE', PLACE)
  const colors = (Array.isArray(color?.[0]) ? color : [color]) as readonly unknown[]
  need(
    colors.every((c) => finite(c, 4)) && finite(fade, 4),
    'PARTICLE_COLOR',
    'a colour is four finite numbers, linear RGB and opacity, or two of them',
  )
  need(
    [spawn.rotation, spawn.spin, spawn.normalSpeed].every(finiteRange) &&
      floored(spawn.aspect, 'aspect') &&
      finite(spawn.inheritVelocity, 1) &&
      floored(spawn.stretch, 'stretch') &&
      [undefined, 'camera', 'velocity'].includes(spawn.align) &&
      [undefined, 'none', 'viewDepth', 'viewDistance'].includes(spawn.sort) &&
      finite(spawn.sortPriority, 1) &&
      finite(spawn.sortOrderHint, 1) &&
      finite(spawn.emitterOrder, 1) &&
      [undefined, 'segments', 'age'].includes(spawn.ribbon && spawn.ribbon.uv),
    'PARTICLE_LOOK',
    'a rotation, a spin and a normal speed are finite, an aspect positive, a stretch 0 or more, an alignment camera or velocity, a sort none, viewDepth or viewDistance, a sort priority, a sort order hint and an emitter order finite, a ribbon uv segments or age',
  )
  if (spawn.shape) checkShape(spawn.shape)
  if (spawn.mesh) {
    checkMesh('PARTICLE_MESH', spawn.mesh.positions, spawn.mesh.indices)
    need(
      [undefined, 'tumble', 'velocity'].includes(spawn.mesh.facing),
      'PARTICLE_MESH',
      'a mesh faces as tumble or velocity',
    )
  }
  checkFlipbook(spawn.flipbook)
  for (const curve of [
    spawn.colorOverLife,
    spawn.sizeOverLife,
    spawn.spinOverLife,
    spawn.speedOverLife,
  ])
    checkCurve(curve)
  checkForces(spawn)
  checkCull(spawn.cull)
  checkCollision(spawn.collision)
}
