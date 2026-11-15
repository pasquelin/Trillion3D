// The digest of the word layouts the page and the physics module share: `layout.ts`, the soft,
// vehicle and ragdoll layouts, the ragdolls' tuning table, the gravity presets and the shape
// densities, which
// `scripts/build/generate-shared-rules.ts` prints into the module's `layout.h`, this digest with
// them. The module is a committed build: one built from an older layout reads the page's words at
// other places — a query of 19 words read as 16 wrote past its buffer, and the worker trapped for
// good (#1286) —, so the page refuses a module whose own digest (`jolt_layout_digest`) is not this
// one, by name, before it runs a step (`../../../sdk-browser/src/physics/joltModule.ts`).
import { fnv1a } from '../../../math/src/scalar/textHash.ts'
import * as layout from './layout.ts'
import { GRAVITY_PRESETS, SHAPE_DENSITY } from './options.ts'
import * as ragdoll from './ragdoll/ragdollLayout.ts'
import { RAGDOLL_REFERENCE_BODY, RAGDOLL_TUNING } from './ragdoll/ragdollTuning.ts'
import * as soft from './soft/softLayout.ts'
import * as vehicle from './vehicle/vehicleLayout.ts'

/** The layouts' digest: every value they export, each module's exports in their sorted order,
 *  hashed by FNV-1a (`fnv1a`). A pure declaration: a bundle that reads none drops it, and the
 *  layouts' namespaces with it. */
export const PHYSICS_LAYOUT_DIGEST = /* @__PURE__ */ (() =>
  fnv1a(
    JSON.stringify([
      layout,
      soft,
      vehicle,
      ragdoll,
      GRAVITY_PRESETS,
      SHAPE_DENSITY,
      RAGDOLL_TUNING,
      RAGDOLL_REFERENCE_BODY,
    ]),
  ))()

/** Whether a module's answer to `jolt_layout_digest` is the layout `digest` (the page's by default):
 *  the module's `uint32_t` comes back as a signed 32-bit number, negative past 2³¹, read here as
 *  the unsigned word it is. */
export const sameLayout = (answered: number, digest: number = PHYSICS_LAYOUT_DIGEST) =>
  answered >>> 0 === digest
