// The digest of the word layouts the page and the physics module share: `layout.ts`, the soft and
// vehicle layouts, the gravity presets and the shape densities, which
// `scripts/build/generate-shared-rules.ts` prints into the module's `layout.h`, this digest with
// them. The module is a committed build: one built from an older layout reads the page's words at
// other places — a query of 19 words read as 16 wrote past its buffer, and the worker trapped for
// good (#1286) —, so the page refuses a module whose own digest (`jolt_layout_digest`) is not this
// one, by name, before it runs a step (`../../../sdk-browser/src/physics/joltModule.ts`).
import * as layout from './layout.ts'
import { GRAVITY_PRESETS, SHAPE_DENSITY } from './options.ts'
import * as soft from './soft/softLayout.ts'
import * as vehicle from './vehicle/vehicleLayout.ts'

/** FNV-1a of `text`'s UTF-16 code units, unsigned 32 bits. */
function fnv1a(text: string) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return hash >>> 0
}

/** The layouts' digest: every value they export, each module's exports in their sorted order. */
export const PHYSICS_LAYOUT_DIGEST = fnv1a(
  JSON.stringify([layout, soft, vehicle, GRAVITY_PRESETS, SHAPE_DENSITY]),
)
