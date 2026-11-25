/**
 * THE SCENE A ROW OF THE CATALOGUE NEEDS (`RagdollBehaviour.needs`), built about a ragdoll as its
 * staging builds it (`ragdollStage.ts`): boxes of its own — a ledge, a wall, a flight of stairs, a
 * beam, a patch of ice, a platform that sets off, a slope, a step, a trampoline's bed on its
 * spring, a crate on its stand, a thing within reach, a weapon, a bar, a platform to climb onto, a
 * ladder's rungs —, a car on its road before a wall, the world's water or a pool's mud. Each is
 * built in the body's own frame at its place — its right `+x` from its left hip to its right one,
 * its front `-z`, its place at its soles under its root part, on its ground — and sized by its measures
 * (`Ragdoll.measures`: its height, its leg, its soles' front) and the staging's values
 * (`RAGDOLL_STAGING`), so a row's scene is the same about any body; what is about the body itself —
 * a bar over its head, a ladder before it, the water over its soles, a weapon in its hand — is
 * built once it stands there, from where its soles are (`pointOf`) and its hand. Each is drawn with
 * its need's look
 * (`RagdollStageOptions.look`) and casts its shadow, but the water's and the mud's surfaces; what
 * stands for a thing — a ladder's rails, a trampoline's posts, a car's cabin — is drawn as well.
 * What moves — a platform, a car — is driven by the world's frames (`RagdollStageWorld.onFrame`):
 * a platform until its row's showing is over (`within`), when it slows to rest, a car until the
 * scenery is taken away. Lengths in metres in the world.
 */
import type { WaterSpec } from '../../../../sdk-core/src/fluids/buoyancy.ts'
import { joint, type Joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import type { PhysicsOption } from '../../../../sdk-core/src/physics/options.ts'
import type {
  RagdollNeed,
  RagdollWay,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import type { RagdollStagingValues } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import type { RagdollBodyMeasures } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { vehicle, type Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { HALF_PI, TAU } from '../../../../math/src/constants.ts'
import { length2, length3 } from '../../../../math/src/vector/vector.ts'
import { box, plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { bodyWay, frameOf, partCentre, pointOf } from './ragdollPerform.ts'
import type { RagdollStageWorld } from './ragdollTypes.ts'

/** A kind of need, and its need. */
type Kind = RagdollNeed['kind']
type Need<K extends Kind> = Extract<RagdollNeed, { readonly kind: K }>

/** What a scenery is sized by: the body's height, leg and soles' front, metres
 *  (`RagdollBodyMeasures`), and its mass, kilograms. */
export type SceneryBody = Pick<RagdollBodyMeasures, 'height' | 'leg' | 'toe'> & {
  readonly mass: number
}

/** A row's scene as it is built: where it is added — the scene the body's model is in —, the
 *  body's place at its soles and its heading about up, in the world — set in place once read on
 *  the animation the body is put on, before anything is built —, what it is sized by, the world it
 *  is built in; what it built by the need that asked it, the joints and the vehicle it added, the
 *  frame hooks it runs, the water the world had before it laid its own, what starts once the body
 *  is staged; whether it is laid in the world yet — what is built before is laid at once by
 *  `layScenery`, the body put on it first, so that nothing sweeps through it —; how high over its
 *  ground the body stands, the object the row is about, the middle of a platform's edge, its car
 *  and the speed it is driven to; what it is drawn with by need — the page's looks, and the one
 *  material each kind of its things is drawn with —, and how long its row's showing lasts once it
 *  sets off, s; how far the body reaches from its place along its front, ahead and behind, past its
 *  touch gap (`readReach`) — what a wall is kept clear of —, m: none until its place is read. */
export interface Scenery {
  readonly root: Object3D
  readonly at: Vector3
  readonly turn: Quaternion
  readonly body: SceneryBody
  readonly values: RagdollStagingValues
  readonly world: RagdollStageWorld
  readonly look: SceneryLook
  readonly looks: Map<Kind, Material>
  readonly within: number
  readonly nodes: Map<Kind, Object3D[]>
  readonly added: (Joint | Vehicle)[]
  readonly hooks: (() => void)[]
  readonly begins: (() => void)[]
  laid: boolean
  waterWas?: WaterSpec | null
  stand: number
  readonly reach: { ahead: number; behind: number }
  object?: Mesh
  edge?: Vector3
  car?: { readonly vehicle: Vehicle; readonly speed: number }
}

/** What a scenery's things are drawn with, by the need that asks them (`RagdollStageOptions.look`). */
export type SceneryLook = Readonly<Partial<Record<Kind, Material>>>

/** A scenery to build in `root` about the place `at` (world, on its ground) of a body heading as
 *  `turn` about up, sized by `body` and `values`, in `world`, drawn with `look`, its row's showing
 *  lasting `within` seconds once it sets off — for ever by default: nothing built yet. */
export function sceneryAt(
  root: Object3D,
  at: Vector3,
  turn: Quaternion,
  body: SceneryBody,
  values: RagdollStagingValues,
  world: RagdollStageWorld,
  { look = {}, within = Infinity }: { readonly look?: SceneryLook; readonly within?: number } = {},
): Scenery {
  const built = {
    nodes: new Map(),
    added: [],
    hooks: [],
    begins: [],
    laid: false,
    stand: 0,
    reach: { ahead: 0, behind: 0 },
  }
  return { root, at, turn, body, values, world, look, looks: new Map(), within, ...built }
}

/** The height the body stands at over its ground, raised to `height` — the highest of what its
 *  needs stand it on: a drop over a trampoline lets it go over the bed. */
const standAt = (s: Scenery, height: number) => (s.stand = Math.max(s.stand, height))

/** Lays what `s` built so far in the world: its nodes in its scene, its joints and its car in its
 *  physics; what it builds from then on is laid as it is built. */
export function layScenery(s: Scenery) {
  s.laid = true
  for (const list of s.nodes.values()) for (const node of list) s.root.add(node)
  for (const item of s.added) s.world.physics.add(item)
}

/** The box's own right, which a slope's slab turns about — the body's own right —, and the body's
 *  own front. */
const RIGHT = new Vector3(1, 0, 0)
const FRONT = new Vector3(0, 0, -1)

/** The body's own point `x, y, z` — its right, its up from its ground, its back —, metres, in the
 *  world. */
const worldAt = (s: Scenery, x: number, y: number, z: number) =>
  new Vector3(x, y, z).applyQuaternion(s.turn).add(s.at)

/** The way `toward` of the body's own, in the world (`bodyWay`): its front `-z` and its right `+x`
 *  turned with it. */
export const wayOf = (s: Scenery, toward: RagdollWay) =>
  bodyWay(
    { right: RIGHT.clone().applyQuaternion(s.turn), front: FRONT.clone().applyQuaternion(s.turn) },
    toward,
  )

/** The world's point `p`, in the body's own frame. */
const localOf = (s: Scenery, p: Vector3) =>
  p.clone().sub(s.at).applyQuaternion(s.turn.clone().invert())

/** Reads into `s` how far `ragdoll` reaches from its place along its front, ahead and behind
 *  (`Scenery.reach`), as its parts stand — framed on the animation it is put on, its place read
 *  there —: its capsules' farthest points each way, at its root's scale — a part torn off the
 *  body's no more —, and its touch gap past them (`tuning.body.touchGap`: how near a part comes
 *  to what it leans on and still touches it). */
export function readReach(s: Scenery, ragdoll: RagdollHandle) {
  const front = wayOf(s, 'front'),
    from = s.at.dot(front),
    scale = ragdoll._scale
  const gap = ragdoll.tuning.body.touchGap * ragdoll.measures.leg
  let [ahead, behind] = [0, 0]
  ragdoll.asset.parts.forEach((part, k) => {
    if (ragdoll.parts[k].torn) return
    const middle = partCentre(ragdoll, k).dot(front) - from
    const line = new Vector3(0, part.halfHeight * scale, 0)
      .applyQuaternion(new Quaternion().fromArray(part.rotation))
      .applyQuaternion(ragdoll.parts[k].quaternion)
    const out = Math.abs(line.dot(front)) + part.radius * scale + gap
    ahead = Math.max(ahead, middle + out)
    behind = Math.max(behind, out - middle)
  })
  s.reach.ahead = ahead
  s.reach.behind = behind
}

/** `node` kept under the need `kind` that asked it, added to the scene once laid. */
function keep<T extends Object3D>(s: Scenery, kind: Kind, node: T): T {
  if (s.laid) s.root.add(node)
  const list = s.nodes.get(kind)
  if (list) list.push(node)
  else s.nodes.set(kind, [node])
  return node
}

/** The looks of the needs a plain standard material does not draw by default: the water a
 *  translucent blue, the mud a dark brown. */
const LOOKS: Partial<Record<Kind, () => Material>> = {
  water: () =>
    new Material('meshStandard', {
      color: '#1d6f86',
      roughness: 0.06,
      transparent: true,
      opacity: 0.3,
      side: 'double',
    }),
  mud: () => new Material('meshStandard', { color: '#5a4128', roughness: 0.9 }),
}

/** A mesh of `geometry` drawn with `kind`'s look — the page's, else its default, one material for
 *  all of its kind —, casting its shadow: a thing of the scene, drawn alone until it is given a
 *  body. */
function drawn(s: Scenery, kind: Kind, geometry: Geometry) {
  let look = s.looks.get(kind)
  if (!look) {
    look = s.look[kind] ?? LOOKS[kind]?.() ?? new Material('meshStandard')
    s.looks.set(kind, look)
  }
  const mesh = new Mesh(geometry, look)
  mesh.castShadow = true
  return mesh
}

/** A box of `size` — its full extents, metres — centred at the body's own `at`, turned with the
 *  body and `tilt` radians more about its right: static unless `physics` says, or drawn alone
 *  (`null`). */
function boxOf(
  s: Scenery,
  kind: Kind,
  size: readonly number[],
  at: readonly number[],
  physics: PhysicsOption | null = 'static',
  tilt = 0,
) {
  const mesh = drawn(s, kind, box(size[0], size[1], size[2]))
  mesh.position.copy(worldAt(s, at[0], at[1], at[2]))
  mesh.quaternion.copy(s.turn)
  if (tilt) mesh.quaternion.multiply(new Quaternion().setFromAxisAngle(RIGHT, tilt))
  if (physics) mesh.physics = physics
  return keep(s, kind, mesh)
}
const dynamic = (mass: number) => ({ type: 'dynamic' as const, mass })

/** `item` added to the world's physics once laid, taken out with the scenery. */
function add(s: Scenery, item: Joint | Vehicle) {
  if (s.laid) s.world.physics.add(item)
  s.added.push(item)
}
/** `each(seconds)` run after each frame of the world until the scenery is taken away; returns
 *  what stops it sooner. */
function everyFrame(s: Scenery, each: (seconds: number) => void) {
  const stop = s.world.onFrame(({ delta }) => each(delta))
  s.hooks.push(stop)
  return stop
}

/** The world's water set to `spec`, what it had kept to give back; its surface drawn, `wide` by
 *  `deep` across the ground in the body's own frame, its middle `z` along the body's back. */
function layWater(
  s: Scenery,
  kind: 'water' | 'mud',
  spec: WaterSpec,
  [wide, deep, z]: readonly number[],
) {
  if (s.waterWas === undefined) s.waterWas = s.world.physics.water
  s.world.physics.water = spec
  const surface = drawn(s, kind, plane(wide, deep).rotateX(-HALF_PI))
  // A surface casts no shadow: what is under it is lit through it.
  surface.castShadow = false
  surface.position.copy(worldAt(s, 0, spec.level - s.at.y, z))
  surface.quaternion.copy(s.turn)
  keep(s, kind, surface)
}

/**
 * Sets the kinematic `deck` off along its need's way as a page moves one: each frame its node
 * moved the way the frame's seconds carry it — the simulation moving its body after it at its
 * speed (`createKinematicMoves`), what stands on it carried, and the deck drawn where it is —,
 * gathering at `accel` to `speed`, in the body's legs a second; its row's showing over (`within`
 * seconds on), slowing as it gathered, at rest, and moved no more.
 */
function setOff(s: Scenery, deck: Mesh, { toward, accel, speed }: Need<'mover'>) {
  const way = wayOf(s, toward),
    { leg } = s.body
  let [now, ran] = [0, 0]
  const stop = everyFrame(s, (seconds) => {
    ran += seconds
    const gathered = accel * leg * seconds
    now = ran < s.within ? Math.min(speed * leg, now + gathered) : Math.max(0, now - gathered)
    deck.position.addScaledVector(way, now * seconds)
    if (ran >= s.within && now === 0) stop()
  })
}

/**
 * A trampoline's bed under the body's place, a dynamic slab whose top stands `height` heights over
 * the ground, held by a slider along up whose stop is a spring (`joint.slider`'s `spring`), stiff
 * enough that the body's weight presses it `give` legs (k = M·g / give, ringing on the bed alone at
 * √(k / m)), damped so that it gives a body on it back `bounce` of its speed (ζ = −ln e /
 * √(π² + ln² e) with the body on it, √((m + M) / m) as much on the bed alone); its frame drawn,
 * a post under each corner. Returns its top's height, m.
 */
function bedOf(s: Scenery, { height, give, bounce }: Need<'trampoline'>) {
  const { leg, mass: body } = s.body,
    { mass, side, thick, post } = s.values.bed
  const [top, m, w, t] = [height * s.body.height, mass * body, side * leg, thick * leg]
  const bed = boxOf(s, 'trampoline', [w, t, w], [0, top - t / 2, 0], dynamic(m))
  const [p, low] = [post * leg, top - t]
  for (const x of low > 0 ? [-1, 1] : [])
    for (const z of [-1, 1])
      boxOf(s, 'trampoline', [p, low, p], [(x * (w + p)) / 2, low / 2, (z * (w + p)) / 2], null)
  const { x, y, z } = s.world.physics.gravity
  const stiffness = (body * length3(x, y, z)) / (give * leg)
  const ratio = bounce > 0 ? -Math.log(bounce) / length2(Math.PI, Math.log(bounce)) : 1
  const spring = {
    frequency: Math.sqrt(stiffness / m) / TAU,
    damping: Math.min(1, ratio * Math.sqrt((m + body) / m)),
  }
  add(s, joint.slider(bed, null, { axis: [0, 1, 0], limits: { min: 0, max: 0 }, spring }))
  return top
}

/** A slope under the body's place rising `angle` radians toward its front, its low end on the
 *  ground: its top through the place, `span` legs each way, as thick. Returns how high its top
 *  stands at the place, m. */
function slopeOf(s: Scenery, angle: number) {
  const reach = s.values.ground.span * s.body.leg,
    rise = reach * Math.sin(angle)
  // Its top's normal the slab's up turned about its right: half a slab under its top's middle.
  const at = [0, rise - (reach / 2) * Math.cos(angle), (-reach / 2) * Math.sin(angle)]
  boxOf(s, 'slope', [2 * reach, reach, 2 * reach], at, 'static', angle)
  return rise
}

/** The ground of law 14 `need` lays under or before the body — ice, a platform that sets off, a
 *  slope, a step, a trampoline's bed —, and the height it stands at on it; whether it was one. */
function groundOf(s: Scenery, need: RagdollNeed) {
  const { span, ice, deck } = s.values.ground,
    { height, leg, toe } = s.body
  const wide = 2 * span * leg
  if (need.kind === 'ice') {
    const thick = ice * leg
    boxOf(s, 'ice', [wide, thick, wide], [0, thick / 2, 0], {
      type: 'static',
      friction: need.friction,
    })
    standAt(s, thick)
  } else if (need.kind === 'mover') {
    const top = deck * leg
    const floor = boxOf(s, 'mover', [wide, top, wide], [0, top / 2, 0], { type: 'kinematic' })
    s.begins.push(() => setOff(s, floor, need))
    standAt(s, top)
  } else if (need.kind === 'slope') standAt(s, slopeOf(s, need.angle))
  else if (need.kind === 'step') {
    const [top, deep, near] = [need.rise * height, need.run * leg, -(toe + need.ahead * leg)]
    boxOf(s, 'step', [wide, top, deep], [0, top / 2, near - deep / 2])
  } else if (need.kind === 'trampoline') standAt(s, bedOf(s, need))
  else return false
  return true
}

/** A ledge `need` stands the body on — its edge `ahead` legs before its soles' front, its top
 *  `height` heights over the ground —, or a pool's bank — a ledge's look —, its mud the world's
 *  water level with that top, laid once the body is staged and drawn over the pool before it. */
function ledgeOf(s: Scenery, need: Need<'ledge' | 'mud'>) {
  const { height, leg, toe } = s.body,
    { landing, span } = s.values.ground
  const [top, edge, wide] = [need.height * height, -(toe + need.ahead * leg), landing * leg]
  boxOf(s, 'ledge', [wide, top, wide], [0, top / 2, edge + wide / 2])
  standAt(s, top)
  if (need.kind !== 'mud') return
  const { density, yield: stands, suction } = need
  const [level, reach] = [s.at.y + top, span * leg]
  const spec = { waves: [], level, density, yield: stands, suction }
  s.begins.push(() => layWater(s, 'mud', spec, [wide, reach, edge - reach / 2]))
}

/** A flight of `steps` stairs going down before the body from the landing it stands on. */
function stairsOf(s: Scenery, need: Need<'stairs'>) {
  const { height, leg, toe } = s.body
  const [rise, run, wide] = [need.rise * height, need.run * leg, s.values.ground.landing * leg]
  const [top, edge] = [need.steps * rise, -(toe + need.ahead * leg)]
  boxOf(s, 'stairs', [wide, top, wide], [0, top / 2, edge + wide / 2])
  for (let k = 1; k < need.steps; k++)
    boxOf(
      s,
      'stairs',
      [wide, top - k * rise, run],
      [0, (top - k * rise) / 2, edge - (k - 0.5) * run],
    )
  standAt(s, top)
}

/** What a row's scene holds within the body's reach: a thing, a crate before it on its stand, a
 *  beam it stands on, a wall; whether `need` was one. */
function thingOf(s: Scenery, need: RagdollNeed) {
  const { height, leg, toe, mass } = s.body,
    t = s.values.things,
    g = s.values.ground
  if (need.kind === 'object') {
    const side = t.objectSide * leg
    const at = [t.objectRight * height, t.objectUp * height, 0]
    s.object = boxOf(s, 'object', [side, side, side], at, dynamic(t.objectMass * mass))
  } else if (need.kind === 'crate') {
    const [side, high] = [need.size * height, need.high * height]
    const z = -(toe + need.ahead * leg + side / 2)
    if (high > 0) boxOf(s, 'crate', [side, high, side], [0, high / 2, z])
    s.object = boxOf(
      s,
      'crate',
      [side, side, side],
      [0, high + side / 2, z],
      dynamic(need.mass * mass),
    )
  } else if (need.kind === 'beam') {
    const top = need.height * height
    boxOf(s, 'beam', [need.width * leg, top, g.landing * leg], [0, top / 2, 0])
    standAt(s, top)
  } else if (need.kind === 'wall') {
    // Its near face toward the body: ahead of it along its front, or behind it — never nearer its
    // place than the body reaches that way (`Scenery.reach`): no wall is set in the body it is
    // staged for, nor on it.
    const side = Math.sign(need.ahead || 1)
    const clear = side > 0 ? s.reach.ahead : s.reach.behind
    const [top, thick] = [need.height * height, g.wallThick * leg]
    const near = -side * Math.max(side * need.ahead * leg, clear)
    const at = [0, top / 2, near - (side * thick) / 2]
    boxOf(s, 'wall', [g.wallWide * leg, top, thick], at)
  } else return false
  return true
}

/** A box part of a compound from its low and high corners, metres. */
function part(low: readonly number[], high: readonly number[]) {
  const half = low.map((v, k) => (high[k] - v) / 2) as [number, number, number]
  const position = low.map((v, k) => v + half[k]) as [number, number, number]
  return { type: 'box' as const, halfExtents: half, position }
}

/** The car's values (`RAGDOLL_STAGING.car`), metres: each length of the body's legs. */
type Car = Record<keyof RagdollStagingValues['car'], number>

/** `parts`, boxes of a compound, drawn as one body with `kind`'s look — its first the body's own
 *  mesh, carrying the others —: what collides drawn as it is. */
function drawParts(s: Scenery, kind: Kind, parts: readonly ReturnType<typeof part>[]) {
  const [first, ...rest] = parts.map(({ halfExtents: [x, y, z], position: [px, py, pz] }) =>
    drawn(s, kind, box(2 * x, 2 * y, 2 * z).translate(px, py, pz)),
  )
  for (const mesh of rest) first.add(mesh)
  return first
}

/** The car's body about its seat's point, its compound's parts, metres: floor, cushion, seat back,
 *  dashboard, bonnet, sills. */
function cabin(c: Car) {
  const floor = -c.floor,
    back = c.back + c.backThick,
    dash = -c.dash - c.dashThick
  return [
    part([-c.wide, floor - c.floorThick, -c.nose], [c.wide, floor, c.tail]),
    part([-c.sill, floor, -c.edge], [c.sill, -c.cushion, c.back]),
    part([-c.sill, floor, c.back], [c.sill, c.shoulders, back]),
    part([-c.wide, floor, dash], [c.wide, c.dashTop, -c.dash]),
    part([-c.wide, floor, -c.nose], [c.wide, floor + c.bonnet, dash]),
    part([-c.sill - c.sillThick, floor, -c.dash], [-c.sill, c.sillTop, back]),
    part([c.sill, floor, -c.dash], [c.sill + c.sillThick, c.sillTop, back]),
  ]
}

/**
 * A `'vehicle'` need's car (`vehicle.car`) on its long road, the wall across the road `ahead` legs
 * before its front, its seat's point — its body's origin, where the body's pelvis sits — a thigh
 * behind the body's place, a seated pelvis over its floor: the row's object, driven to `speed` legs
 * a second once the body sits in it (`driveCar`). The body stands on its floor before its seat.
 */
function carOf(s: Scenery, need: Need<'vehicle'>) {
  const { leg } = s.body,
    values = s.values.car
  const c = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v * leg])) as Car
  const seat = [0, c.wheel + c.under + c.floorThick + c.floor, c.thigh]
  const front = seat[2] - c.nose
  boxOf(
    s,
    'vehicle',
    [c.roadWide, c.roadThick, c.roadLong],
    [0, -c.roadThick / 2, c.roadBehind - c.roadLong / 2],
  )
  const wall = [0, c.wallHigh / 2, front - need.ahead * leg - c.wallDeep / 2]
  boxOf(s, 'vehicle', [c.roadWide, c.wallHigh, c.wallDeep], wall)
  const parts = cabin(c)
  const body = drawParts(s, 'vehicle', parts)
  body.position.copy(worldAt(s, seat[0], seat[1], seat[2]))
  body.quaternion.copy(s.turn)
  body.physics = { mass: values.mass * s.body.mass, shape: { type: 'compound', parts } }
  const wheels = [-c.frontAxle, c.rearAxle].flatMap((z) =>
    [-c.track, c.track].map((x) => {
      const wheel = new Object3D()
      wheel.position.set(x, c.wheel - seat[1], z)
      body.add(wheel)
      return wheel
    }),
  )
  keep(s, 'vehicle', body)
  const car = vehicle.car(body, { wheels, wheelRadius: c.wheel, wheelWidth: c.wheelWide })
  add(s, car)
  s.car = { vehicle: car, speed: need.speed * leg }
  s.object = body
  standAt(s, seat[1] - c.floor)
}

/** A platform to climb onto before the body, its near face `ahead` legs in front of the body's
 *  place, its top `height` heights over the ground the body stands on — a hanging start's stand,
 *  the ground that start lowers —, down to the world's ground, deep enough to stand on; the
 *  middle of its edge, a shade onto its top, kept: what a hanging start takes hold of. */
function platformOf(s: Scenery, need: Need<'platform'>) {
  const { height, leg } = s.body,
    { landing, platform, onto } = s.values.ground
  const [top, face, deep] = [s.stand + need.height * height, -need.ahead * leg, platform * leg]
  boxOf(s, 'platform', [landing * leg, top, deep], [0, top / 2, face - deep / 2])
  s.edge = worldAt(s, 0, top, face - onto * leg)
}

/**
 * Builds what `need` puts about the body's place before the body is put there: a ground of law 14,
 * a ledge or a pool, a flight of stairs, a thing, a crate, a beam, a wall, a car, a platform to
 * climb — over a hanging start's stand, built first —; the height a drop lets it go at, the body
 * standing at the highest of them. What is built about the body itself once it stands
 * (`buildAbout`) and the floor the world has, nothing; the other bodies and a creature are the
 * staging's (`ragdollStage.ts`).
 */
export function buildNeed(s: Scenery, need: RagdollNeed) {
  if (groundOf(s, need) || thingOf(s, need)) return
  if (need.kind === 'ledge' || need.kind === 'mud') ledgeOf(s, need)
  else if (need.kind === 'stairs') stairsOf(s, need)
  else if (need.kind === 'vehicle') carOf(s, need)
  else if (need.kind === 'platform') platformOf(s, need)
  else if (need.kind === 'drop') standAt(s, need.height * s.body.height)
}

/** The stand a hanging start stands on, the scene's `'floor'`: `hangDrop` heights tall under the
 *  body's place, `standWide` legs across its way, from `standBehind` legs behind its place to its
 *  soles' front — clear of a platform it hangs from —; taken away once both hands grip, the ground
 *  goes that much lower under it, the stand kept among the scene's nodes. */
export function hangStand(s: Scenery) {
  const { height, leg, toe } = s.body,
    { standWide, standBehind } = s.values.ground
  const [top, behind] = [s.values.start.hangDrop * height, standBehind * leg]
  standAt(s, top)
  return boxOf(s, 'floor', [standWide * leg, top, behind + toe], [0, top / 2, (behind - toe) / 2])
}

/** The scene's weapon in `ragdoll`'s right hand as it stands: a box `weaponLong` legs long along
 *  the body's front, `weaponWide` and `weaponHigh` across, `weaponMass` of the body's, its middle
 *  half its length before the hand's capsule's centre, turned with the body — jointed to the hand
 *  as a page holds one at once, before anything moves it, passing through the whole body
 *  (`collide: false`). */
function weaponOf(s: Scenery, ragdoll: RagdollHandle) {
  const { leg, mass } = s.body,
    t = s.values.things,
    hand = ragdoll.part('hand', 1)
  const size = [t.weaponWide * leg, t.weaponHigh * leg, t.weaponLong * leg]
  const grip = localOf(s, partCentre(ragdoll, hand.index)),
    at = [grip.x, grip.y, grip.z - size[2] / 2]
  const weapon = boxOf(s, 'weapon', size, at, dynamic(t.weaponMass * mass))
  add(s, joint.fixed(hand, weapon, { collide: false }))
  s.object = weapon
}

/** The body's own point at its soles. */
export const SOLES = { right: 0, up: 0, front: 0 } as const
/** Where `ragdoll`'s soles stand now — `stand` under its root part —, in the body's own frame. */
const solesOf = (s: Scenery, ragdoll: RagdollHandle) =>
  localOf(s, pointOf(ragdoll, frameOf(ragdoll), ragdoll.measures, SOLES) as Vector3)

/** A bar across the body's way over the point under it: `up` heights over its soles and `front`
 *  heights ahead of them. Returns its middle, in the world. */
function barOf(s: Scenery, soles: Vector3, { up, front }: Need<'bar'>) {
  const { height, leg } = s.body,
    { barLong, barSide } = s.values.ground
  const at = [soles.x, soles.y + up * height, soles.z - front * height]
  return boxOf(s, 'bar', [barLong * leg, barSide * leg, barSide * leg], at).position.clone()
}

/** A ladder of `rungs` static rungs before the body, `width` heights wide across its way, the k-th
 *  one's top k `spacing` heights over its soles, their line `front` heights ahead of them — the
 *  scene's `'ladder'` nodes, lowest first —; its two rails drawn at their ends, from the ground to
 *  a spacing over the top rung, carried by the lowest rung. */
function ladderOf(s: Scenery, soles: Vector3, need: Need<'ladder'>) {
  const { height, leg } = s.body,
    rung = s.values.ground.rung * leg
  const [spacing, wide, line] = [
    need.spacing * height,
    need.width * height,
    soles.z - need.front * height,
  ]
  const rungs = Array.from({ length: need.rungs }, (_, k) =>
    boxOf(s, 'ladder', [wide, rung, rung], [soles.x, soles.y + (k + 1) * spacing - rung / 2, line]),
  )
  // In the lowest rung's frame — the body's, its middle `spacing − rung / 2` over the soles.
  const [tall, low] = [soles.y + (need.rungs + 1) * spacing, soles.y + spacing - rung / 2]
  for (const side of [-1, 1]) {
    const rail = drawn(s, 'ladder', box(rung, tall, rung))
    rail.position.set((side * (wide + rung)) / 2, tall / 2 - low, 0)
    rungs[0]?.add(rail)
  }
}

/** `ragdoll`'s mean density, kg/m³: its parts' masses over their capsules' volume at its root's
 *  scale — what the world's water weighs each part against. */
function densityOf(ragdoll: RagdollHandle) {
  let mass = 0,
    volume = 0
  const scale = ragdoll._scale
  for (const { mass: m, radius, halfHeight } of ragdoll.asset.parts) {
    const [r, h] = [radius * scale, halfHeight * scale]
    mass += m
    volume += Math.PI * r * r * (2 * h + (4 / 3) * r)
  }
  return mass / volume
}

/**
 * Builds what `need` puts about `ragdoll` once it stands in its scene, from where its soles are: a
 * bar over it, a ladder before it; the world's water over its soles — `up` heights deep, `lift`
 * times as dense as the body —, laid once it is staged, its surface drawn `span` legs each way; a
 * weapon in its right hand (`weaponOf`). Returns a bar's middle.
 */
export function buildAbout(s: Scenery, ragdoll: RagdollHandle, need: RagdollNeed) {
  const soles = solesOf(s, ragdoll)
  if (need.kind === 'bar') return barOf(s, soles, need)
  if (need.kind === 'ladder') ladderOf(s, soles, need)
  else if (need.kind === 'weapon') weaponOf(s, ragdoll)
  else if (need.kind === 'water') {
    const { up, lift } = need,
      wide = 2 * s.values.ground.span * s.body.leg
    s.begins.push(() => {
      const level = s.at.y + solesOf(s, ragdoll).y + up * s.body.height
      layWater(s, 'water', { waves: [], level, density: lift * densityOf(ragdoll) }, [
        wide,
        wide,
        0,
      ])
    })
  }
  return undefined
}

/**
 * Where a hanging start's hands take hold, in the world: each under its shoulder — its upper arms
 * apart across the body's right —, on `middle`: its bar's middle, or its platform's edge's.
 */
export function holdsOf(ragdoll: RagdollHandle, middle: Vector3) {
  const { right } = frameOf(ragdoll)
  const across = ragdoll
    .part('upperArm', 1)
    .position.clone()
    .sub(ragdoll.part('upperArm', -1).position)
  const half = right.multiplyScalar(across.dot(right) / 2)
  return [middle.clone().sub(half), middle.clone().add(half)] as const
}

/** Drives the scene's car at full throttle up to its speed and holds it there; struck — its speed
 *  gone under half that once it had it —, brakes: each frame, as a page's driver does, the input
 *  written when it changes. */
export function driveCar(s: Scenery) {
  const { vehicle: car, speed: most } = s.car!
  let reached = false,
    pedal = -1
  everyFrame(s, () => {
    const speed = car.speed
    reached ||= speed >= most
    const now = reached && speed < most / 2 ? 2 : speed < most ? 1 : 0
    if (now !== pedal)
      car.drive({
        throttle: now === 1 ? 1 : 0,
        brake: now === 2 ? 1 : 0,
        steer: 0,
        handbrake: false,
      })
    pedal = now
  })
}

/** Takes the scenery away: what it built, its joints and its car, what it drove each frame; the
 *  world's water given back. */
export function clearScenery(s: Scenery) {
  for (const stop of s.hooks.splice(0)) stop()
  for (const item of s.added.splice(0)) if (s.laid) s.world.physics.remove(item)
  for (const list of s.nodes.values()) for (const node of list) node.removeFromParent()
  s.nodes.clear()
  if (s.waterWas !== undefined) s.world.physics.water = s.waterWas
  s.waterWas = undefined
}
