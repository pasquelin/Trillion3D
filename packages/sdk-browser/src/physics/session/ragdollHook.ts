import type { TickRecords } from '../protocol.ts'
import type { SessionParts } from './sessionParts.ts'

/** The ragdolls of a physics session (`../ragdoll/ragdollSession.ts`), as its frame drives them. */
export interface SessionRagdolls {
  /** The scene or a ragdoll changed: each live ragdoll in the scene made, each other let go of. */
  reconcile(): void
  /**
   * The frame's ragdolls: the level of detail, the animated targets reached over the frame's
   * `steps`, each one's drive, its bones drawn at `t` of the step (`along`) and its recovery moved
   * on by `seconds` of the simulation, `eye` and `reach` the view's place and range. Whether one is
   * still on its way, `waiting` while the page waits for the worker's next state.
   */
  frame(
    t: number,
    waiting: boolean,
    steps: number,
    seconds: number,
    eye: ArrayLike<number>,
    reach: number,
  ): boolean
  /** A tick's ragdoll states, after `steps` fixed steps, the tick having `heard` the page's first
   *  waking messages (`PhysicsResults.heard`): what a ragdoll asked in a later one it does not
   *  answer. Whether one moved. */
  receive(records: TickRecords | null, steps: number, heard: number): boolean
  /** The worker refused or lost the bodies of these engine ids: a ragdoll of theirs is made again.
   */
  refused(ids: readonly number[]): void
  /** Every ragdoll let go of, its bones given back to the animation (the physics stops). */
  clear(): void
  /** The ragdolls made in the module, each with its parts' engine ids by rank and the scale it was
   *  made at (`_scale`): what a session opened in this one's place carries their state by
   *  (`sessionCarry.ts`). */
  made(): readonly {
    readonly ragdoll: { readonly _scale: number }
    readonly engines: readonly number[]
  }[]
}

/**
 * Where a session finds its ragdolls: the ragdoll family, once it loaded
 * (`../ragdoll/ragdollCode.ts`), sets how they are made. Until a page asks for a ragdoll it stays
 * `null`: a session makes none, and its frames run nothing for them.
 */
export const ragdollSessions: { make: ((c: SessionParts) => SessionRagdolls) | null } = {
  make: null,
}
