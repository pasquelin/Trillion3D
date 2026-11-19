/**
 * The ragdoll a compiled model carries in its scene tables (`ragdoll`, fitted to its skin by
 * `packages/asset-compiler-rust/src/compiler/tables/ragdoll.rs`): read once when the tables are,
 * shaped into the contract (`RagdollAsset`), checked by the runtime's own rule
 * (`assertRagdollAsset`) and frozen — O(parts). Its bones are checked against the skeleton when a
 * ragdoll is made of it, by rank. Tables written before it (version 10 and older) carry none, and a
 * model with no skin `null`: both read `null`. The tables carry what the compiler writes of the
 * contract (`ragdoll/write.rs`), all of it read: every field of a part, its bone's name where it
 * has one, its joint's swing cone's middle where it is not 0 — never a joint's soft limit
 * (`RagdollJoint.soft`) nor a body's tuning (`RagdollAsset.tuning`), which a page or the editor
 * gives.
 */
import { EngineError } from '../../contracts/cache.ts'
import {
  assertRagdollAsset,
  type RagdollAsset,
  type RagdollJoint,
  type RagdollPart,
} from '../../physics/ragdoll/engine.ts'

/** The refusal of a ragdoll that is not the contract's, `what` naming why. */
function refuse(what: string): never {
  throw new EngineError('INVALID_SCENE_TABLES', `scene tables' ragdoll: ${what}`, {})
}

/** `value` as `n` numbers, frozen; the checker reads whether they are finite. */
function numbers(value: unknown, n: number, what: string): readonly number[] {
  if (!Array.isArray(value) || value.length !== n || !value.every((v) => typeof v === 'number'))
    refuse(`${what} is not ${n} numbers`)
  return Object.freeze([...(value as number[])])
}

/** `value` as three numbers: a point or a direction. */
const vector = (value: unknown, what: string) => numbers(value, 3, what)

/** A part's joint to its parent part, shaped. */
function joint(value: unknown, what: string): RagdollJoint {
  const j = (value ?? {}) as Record<string, number>
  return Object.freeze({
    position: vector(j.position, `${what}.position`),
    twistAxis: vector(j.twistAxis, `${what}.twistAxis`),
    planeAxis: vector(j.planeAxis, `${what}.planeAxis`),
    normalHalfCone: j.normalHalfCone,
    planeHalfCone: j.planeHalfCone,
    twistMin: j.twistMin,
    twistMax: j.twistMax,
    // A cone about the rest pose is written with no middle, which the contract reads as 0; the
    // checker bounds a middle written.
    ...(j.planeCentre !== undefined && { planeCentre: j.planeCentre }),
    ...(j.normalCentre !== undefined && { normalCentre: j.normalCentre }),
  })
}

/** Part `at` of a ragdoll, shaped. */
function part(value: unknown, at: number): RagdollPart {
  const p = (value ?? {}) as Record<string, unknown>
  const what = `parts[${at}]`
  return Object.freeze({
    bone: p.bone as number,
    // A bone its source leaves unnamed is bound by its rank alone.
    ...(p.boneName !== undefined && { boneName: p.boneName as string }),
    parent: p.parent as number,
    role: p.role as string,
    side: p.side as number,
    center: vector(p.center, `${what}.center`),
    rotation: numbers(p.rotation, 4, `${what}.rotation`),
    radius: p.radius as number,
    halfHeight: p.halfHeight as number,
    mass: p.mass as number,
    joint: joint(p.joint, `${what}.joint`),
  })
}

/** The ragdoll the tables carry, shaped, checked and frozen; `null` for none.
 *  @throws EngineError `INVALID_SCENE_TABLES` naming what is not the contract's. */
export function readTableRagdoll(value: unknown): RagdollAsset | null {
  if (value === null || value === undefined) return null
  const parts = (value as { parts?: unknown }).parts
  if (!Array.isArray(parts)) refuse('parts is not a list of parts')
  const asset = Object.freeze({ parts: Object.freeze((parts as unknown[]).map(part)) })
  try {
    // A bone is a node rank; whether the skeleton has it is the ragdoll's making's to check.
    assertRagdollAsset(asset, () => true)
  } catch (error) {
    refuse((error as Error).message)
  }
  return asset
}
