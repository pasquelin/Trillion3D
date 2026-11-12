/**
 * A row's scenery (`ragdollScenery.ts`) built with no module: a body's measures and mass, its
 * place and its heading — its front turned a quarter turn about up, toward −x —, and a world that
 * keeps what is added to its physics, its frame hooks and its water. Lengths in metres.
 */
import assert from 'node:assert/strict'
import type { WaterSpec } from '../../../../sdk-core/src/fluids/buoyancy.ts'
import { GRAVITY_PRESETS } from '../../../../sdk-core/src/physics/options.ts'
import { stagingValues } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { sceneryAt, type SceneryLook } from './ragdollScenery.ts'

/** A body: its height, leg and soles' front, metres, and its mass, kg. */
export const BODY = { height: 1.8, leg: 0.9, toe: 0.05, mass: 70 }
/** Its place, and its heading: its front turned a quarter turn about up, toward −x. */
export const AT = new Vector3(2, 0.5, 3)
export const TURN = new Quaternion().setFromAxisAngle({ x: 0, y: 1, z: 0 }, Math.PI / 2)

/** A world that keeps what is added to its physics and its frame hooks, and its water. */
export function stubWorld() {
  const added: unknown[] = [],
    removed: unknown[] = [],
    hooks = new Set<(frame: { readonly delta: number }) => void>()
  const physics = {
    add: (item: unknown) => void added.push(item),
    remove: (item: unknown) => void removed.push(item),
    gravity: { x: 0, y: -GRAVITY_PRESETS.earth, z: 0 },
    water: null as WaterSpec | null,
  }
  const onFrame = (hook: (frame: { readonly delta: number }) => void) => {
    hooks.add(hook)
    return () => void hooks.delete(hook)
  }
  /** Runs a frame of `delta` seconds: each hook. */
  const frame = (delta: number) => {
    for (const hook of [...hooks]) hook({ delta })
  }
  return { added, removed, hooks, physics, onFrame, frame, invalidate() {} }
}

/** A scenery about `AT` in a stub world, drawn with `look`, its row's showing lasting `within`
 *  seconds. */
export function sceneryOf(world = stubWorld(), within = Infinity, look: SceneryLook = {}) {
  const root = new Group()
  return {
    root,
    world,
    s: sceneryAt(root, AT, TURN, BODY, stagingValues(), world, { within, look }),
  }
}

/** Whether `a` stands at `b`, within a nanometre. */
export const near = (a: Vector3, b: Vector3, what: string) =>
  assert.ok(a.distanceTo(b) < 1e-9, `${what}: ${a.toArray()} for ${b.toArray()}`)
