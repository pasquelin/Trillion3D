import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { RAGDOLL_EVENTS } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import type { Clip } from '../../../../sdk-core/src/world/animation/engine.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { gap, ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf as partCentre, lowestOf, tipOf } from './ragdollBehaviour.fixture.ts'
import { partMasses } from './ragdollMeasures.ts'
import type { Ragdoll, RagdollReflexes } from './ragdollTypes.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** Every reflex off: a ragdoll driven as plainly as before them. */
export const NO_REFLEXES: RagdollReflexes = {
  balance: 0,
  brace: 0,
  protectHead: 0,
  writhe: 0,
  getUp: 0,
  stagger: 0,
  teeter: 0,
  overWall: 0,
  windmill: 0,
}

type World = Awaited<ReturnType<typeof ragdollWorld>>

/** Each part's mass as the module runs it: the runtime's own (`ragdollMeasures.ts`). */
export { partMasses }

/** `ragdoll`'s centre of mass now: its parts' capsule centres, weighed by `masses` — by default
 *  their masses as the module runs them (`partMasses`), its velocity times its mass then the
 *  body's momentum. */
export function massCentre(
  ragdoll: Ragdoll,
  masses: readonly number[] = partMasses(ragdoll.asset),
) {
  const sum = new Vector3()
  let mass = 0
  masses.forEach((m, k) => {
    sum.addScaledVector(partCentre(ragdoll, k), m)
    mass += m
  })
  return sum.multiplyScalar(1 / mass)
}

/** Runs `frames` frames of `world`; returns the frame each part of `ragdoll` first came within
 *  `touch` metres of the ground (Infinity: never), and its lowest height at the frame the part of
 *  rank `at` first did. */
export function contactsOver(world: World, ragdoll: Ragdoll, frames: number, at = 0, touch = 0.01) {
  const first = ragdoll.parts.map(() => Infinity)
  let heights: number[] = []
  for (let f = 0; f < frames; f++) {
    world.run(1)
    ragdoll.parts.forEach((_, k) => {
      if (first[k] === Infinity && lowestOf(ragdoll, k) <= touch) first[k] = f
    })
    if (first[at] === f) heights = ragdoll.parts.map((_, k) => lowestOf(ragdoll, k))
  }
  return { first, heights }
}

/** Shoves `ragdoll`'s trunk along `way` by `impulse` N·s, shared by its pelvis, spine and chest. */
export function shove(ragdoll: Ragdoll, way: readonly [number, number, number], impulse: number) {
  const share = impulse / 3
  for (const role of ['pelvis', 'spine', 'chest'] as const)
    ragdoll.hit(ragdoll.part(role).position, {
      x: way[0] * share,
      y: way[1] * share,
      z: way[2] * share,
    })
}
/** The shove on the standing humanoid's trunk that fells it at once, and the one that makes it step
 *  once and stay up (`ragdollBalance.test.ts`), N·s. */
export const FELLS = 180
export const STEPS_ONCE = 40

/** The most casts one path through the scene takes at a step: its chords (`ragdollBrace.cpp`
 *  PREDICT_CHORDS). */
export const CHORDS = 2

/** Every event `ragdoll` tells, in order, as they come. */
export function heard(ragdoll: Ragdoll) {
  const told: string[] = []
  for (const event of RAGDOLL_EVENTS) ragdoll.on(event, () => told.push(event))
  return told
}

/** The humanoid placed in `world` (a new one by default) with its model at `at`, its asset turned
 *  by `asset` and its `reflexes` set, two frames animated, then active `frames` frames: standing
 *  on its feet; and every event it told from its make on (`heard`). */
export async function standing(
  stage: {
    world?: World
    at?: readonly number[]
    asset?: (asset: RagdollAsset) => RagdollAsset
    reflexes?: Partial<RagdollReflexes>
    frames?: number
  } = {},
) {
  const { at = [0, 0, 0], asset, reflexes, frames = 30 } = stage
  const world = stage.world ?? (await ragdollWorld())
  const { ragdoll, model } = world.place(at[0], at[2])
  if (at[1]) model.position.y = at[1]
  if (asset) ragdoll.setAsset(asset(ragdoll.asset))
  if (reflexes) ragdoll.reflexes = reflexes
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.mode = 'active'
  world.run(frames)
  return { world, ragdoll, model, told }
}

/** Asserts that the humanoid placed in `world`, animated two frames then active, stands as it was
 *  animated, every part within 2 cm; that a punch at its left elbow — 20 N·s on a forearm of a
 *  few kilograms as the page makes it (`partMasses`) — moves the forearm and turns its bone with
 *  it; and
 *  that it comes back to its animated pose. Returns the forearm and the part the punch struck. */
export function holdsAndRecovers(world: World, placed: { ragdoll: Ragdoll; model: LoadedModel }) {
  const { ragdoll, model } = placed
  world.run(2)
  const animated = ragdoll.parts.map(({ position }) => [...position.elements])
  const stray = () =>
    maxOf(ragdoll.parts.map(({ position }, k) => gap(position.elements, animated[k])))
  ragdoll.mode = 'active'
  world.run(120)
  const held = stray()
  assert.ok(held < 0.02, `it stands as animated, every part within 2 cm (${held.toFixed(4)} m)`)
  const arm = ragdoll.part('lowerArm', -1)
  const struck = ragdoll.hit(arm.position, { x: 0, y: 0, z: -20 })
  world.run(3)
  const knocked = gap(arm.position.elements, animated[arm.index])
  assert.ok(knocked > 0.04, `the hit moved the arm (${knocked.toFixed(3)} m)`)
  assert.ok(model.bone(arm.bone)!.quaternion.y !== 0, 'its bone turned with it')
  world.run(120)
  const back = stray()
  assert.ok(back < 0.02, `it is back in its animated pose (${back.toFixed(4)} m)`)
  return { arm, struck }
}

/** Runs `run` (`reader`) until its body is at rest (`RAGDOLL_STATUS.rested`), 10 s at most;
 *  whether it came. */
export function untilRested(run: { has(bit: number): boolean; run(frames: number): void }) {
  for (let f = 0; f < 600 && !run.has(RAGDOLL_STATUS.rested); f++) run.run(1)
  return run.has(RAGDOLL_STATUS.rested)
}

/** Where each forearm's far end — the humanoid's hand — stands now, left then right. */
export const handsOf = (ragdoll: Ragdoll) =>
  ragdoll.parts.filter(({ role }) => role === 'lowerArm').map(({ index }) => tipOf(ragdoll, index))

/** The shoulders' and elbows' cones, radians: the humanoid's 45° ones widened toward a person's
 *  reach, so no limit stops a hand on its way to its head. */
const WIDE = 2.6
/** `asset` with its shoulders' and elbows' cones `WIDE`. */
export const wideArms = (asset: RagdollAsset): RagdollAsset => ({
  parts: asset.parts.map((part) =>
    part.role === 'upperArm' || part.role === 'lowerArm'
      ? { ...part, joint: { ...part.joint, normalHalfCone: WIDE, planeHalfCone: WIDE } }
      : part,
  ),
})

/** A blow of `impulse` N·s on `ragdoll`'s face from its front, 0.1 m before its head's centre along
 *  its back (`+z`) — by default a light one, 2 N·s, which turns its head, not its arms, and raises
 *  its guard for some 0.8 s —; the part it struck. */
export function faceBlow(ragdoll: Ragdoll, impulse = 2) {
  const face = partCentre(ragdoll, ragdoll.part('head').index).add(new Vector3(0, 0, -0.1))
  return ragdoll.hit(face, { x: 0, y: 0, z: impulse })
}

/** A clip of `seconds` that holds node `name` turned `turn` — or turns it on to `end` by its end. */
export function holdClip(
  name: string,
  turn: readonly number[],
  seconds: number,
  end: readonly number[] = turn,
): Clip {
  const values = new Float32Array([...turn, ...end])
  const track = { name: `${name}.quaternion`, kind: 'quaternion' as const }
  return {
    name,
    duration: seconds,
    tracks: [{ ...track, times: new Float32Array([0, seconds]), values }],
  }
}

/** The left hand's turn each get-up clip of `getUpClipsOf` holds, told apart by it: the hands move
 *  no part. */
const FACE_UP = [Math.SQRT1_2, 0, 0, Math.SQRT1_2]
export const FACE_DOWN = [0, Math.SQRT1_2, 0, Math.SQRT1_2]
/** Get-up clips of `seconds`, one a side (`Ragdoll.getUpClips`): what a get-up rises by — with
 *  none, its own muscles raise it (`act('rise')`). */
export const getUpClipsOf = (seconds: number) => ({
  faceUp: holdClip('handL', FACE_UP, seconds),
  faceDown: holdClip('handL', FACE_DOWN, seconds),
})

/** The FNV-1a seed: the `hash` a first `foldPoses` folds into. */
export const FNV_SEED = 2166136261

/** The FNV-1a digest of every part's frame of `ragdolls`, by their float bits, folded into `hash`. */
export function foldPoses(ragdolls: readonly Ragdoll[], hash: number) {
  const floats = new Float32Array(7),
    words = new Uint32Array(floats.buffer)
  for (const { parts } of ragdolls)
    for (const { position, quaternion } of parts) {
      floats.set(position.elements, 0)
      floats.set(quaternion.elements, 3)
      for (const word of words) hash = Math.imul(hash ^ word, 16777619) >>> 0
    }
  return hash
}

/** The digest, in hexadecimal, of the scene `a` and `b` (both of no reflex) live: they settle, turn
 *  active, `b` held at half, both hit, then `b` let go limp, 200 frames folded by `foldPoses`. */
export function plainActiveDigest(world: World, a: Ragdoll, b: Ragdoll) {
  world.run(2)
  a.mode = b.mode = 'active'
  b.hold = 0.5
  world.run(30)
  a.hit(a.part('lowerArm', -1).position, { x: 0, y: 0, z: -20 })
  b.hit(b.part('chest').position, { x: 30, y: 0, z: 0 })
  let hash = FNV_SEED
  for (let f = 0; f < 200; f++) {
    world.run(1)
    if (f === 100) b.fall()
    hash = foldPoses([a, b], hash)
  }
  return hash.toString(16)
}

/** `ragdoll` made active stands 2 s with no hit: it loses no balance and its pelvis stays where it
 *  stood. */
export function assertStandsActive(world: World, ragdoll: Ragdoll) {
  const standing = ragdoll.parts[0].position.y
  ragdoll.mode = 'active'
  const told = heard(ragdoll)
  world.run(120)
  assert.ok(!told.includes('lostBalance') && !ragdoll.fallen, `it stands (${told})`)
  const pelvis = ragdoll.parts[0].position.y
  assert.ok(pelvis > standing - 0.1, `its pelvis where it stood (${pelvis.toFixed(3)} m)`)
}

/** How far aside the animation is carried while the body stands (`+x`), metres, over how many
 *  frames (`carryAside`). */
export const ASIDE = 0.3
export const CARRIED = 15

/** `model`'s animation carried `ASIDE` along `+x` over `CARRIED` frames of `world`, evenly. */
export const carryAside = (world: Awaited<ReturnType<typeof ragdollWorld>>, model: LoadedModel) =>
  world.run(CARRIED, (f) => void (model.position.x = (ASIDE * (f + 1)) / CARRIED))
