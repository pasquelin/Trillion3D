import { createStepHooks } from '../step/stepHooks.ts'
import type { SessionParts } from './sessionParts.ts'

/** A session's parts as a frame reads them (`createSessionFrame`), its clock at `drawn`, nothing
 *  else to stream, draw, flush or push, and `parts` over them. No page hook held: the frame sends
 *  its steps at once and the page reads the newest tick. */
export function frameParts(drawn: { step: number; owed: number }, parts: object) {
  return {
    clock: { drawn, frame: () => 0, advanced: 0, paused: false, asked: 0 },
    link: { at: () => 0, flush() {}, advance() {} },
    touched: { id: 0, eye: null },
    stats: { mainMs: 0 },
    view: () => 100,
    tiles: { update() {} },
    ragdolls: null,
    pushes: { write() {} },
    fields: { write() {} },
    character: { flush() {} },
    vehicles: { flush() {} },
    bodies: {
      ...{ left: [], slots: { meshes: [] }, gpu: { debris: null } },
      kinematic: { settle() {}, stepped() {} },
    },
    ...{ hooks: createStepHooks(), reads: { follow() {}, reach() {} } },
    ...parts,
  } as unknown as SessionParts
}
