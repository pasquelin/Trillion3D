import {
  LIGHT_KIND,
  LIGHT_KIND_SPAN,
  LIGHT_UNDRAWN_SHIFT,
  SCENE_LIGHT_FLOATS,
  SCENE_LIGHT_HEADER_FLOATS,
} from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { LIGHT_FIELD, NO_CONE } from '../../../../../sdk-core/src/scene/light/fields.ts'

/** The entries the list of an image's light changes holds (`lightChangesWgsl.ts`): past them every point is marked. */
export const LIGHT_CHANGES = 64
/** The regions of the lights that changed the host hands the list's build: past them every point is marked. */
export const CHANGED_REGIONS = 32
/** The boxes the movers left the list keeps, one a cluster of the movers' list: as many as the bits of its mask of the clusters held. */
export const LEFT_BOXES = 32
/** The words of the list (its head, then three `vec4f` an entry, then two `vec4f` a box a mover left) and of the regions the host hands (its
 *  head, then two `vec4f` a region). */
export const LIGHT_CHANGE_WORDS = 4 + LIGHT_CHANGES * 12 + LEFT_BOXES * 8
export const CHANGED_REGION_WORDS = 4 + CHANGED_REGIONS * 8

/** The words of a light's record the light it gives a surface depends on: its first six `vec4f` (place and range, colour and strength,
 *  direction and cone, kind word and inner cone, shape, capsule) but its shadow slot and the share the fog scatters, the kind word without
 *  the bit the view sets where it leaves it out (the view's, not the light's: two views would set it in turn). */
const COMPARED = 24
const LEFT = new Set<number>([LIGHT_FIELD.shadowSlice, LIGHT_FIELD.fogScattering])
const UNDRAWN = 2 ** LIGHT_UNDRAWN_SHIFT

/** What a view keeps of the lights its last image was lit with: the light store's epoch then, the lights' count and their records; and
 *  the words of the uniform of the regions it hands this image (`words`). */
export interface KeptLights {
  epoch: number
  count: number
  records: Uint32Array
  readonly words: Float32Array<ArrayBuffer>
}

/** A view's keeping of the lights, none kept yet: its first image finds every light changed. */
export const keptLights = (): KeptLights => ({
  epoch: NaN,
  count: 0,
  records: new Uint32Array(0),
  words: new Float32Array(CHANGED_REGION_WORDS),
})

/** Whether the light at `at` of `now` gives a surface the light the one at `from` of `before` gave (`COMPARED`, bit for bit). */
function sameLight(now: Uint32Array, at: number, before: Uint32Array, from: number) {
  for (let w = 0; w < COMPARED; w++) {
    if (LEFT.has(w)) continue
    const mask = w === LIGHT_FIELD.kind ? ~UNDRAWN : -1
    if (((now[at + w]! ^ before[from + w]!) & mask) !== 0) return false
  }
  return true
}

/** The regions written so far and whether every point is marked. */
type Regions = { count: number; every: boolean }

/** The reach of the light at `base` of `bits` written as the list's region `regions.count` of `out`: its point and its range negated, its
 *  direction and the cosine of its cone's edge (a spot's; none, `NO_CONE`, for any other); a sun reaches every point; a light of no range
 *  none. */
function addRegion(out: Float32Array, bits: Uint32Array, base: number, regions: Regions) {
  const rank = bits[base + LIGHT_FIELD.kind]! % LIGHT_KIND_SPAN
  if (rank === LIGHT_KIND.directional) return void (regions.every = true)
  const floats = new Float32Array(bits.buffer, bits.byteOffset + base * 4, COMPARED)
  if (!(floats[LIGHT_FIELD.range]! > 0)) return
  if (regions.count >= CHANGED_REGIONS) return void (regions.every = true)
  const at = 4 + regions.count++ * 8
  out.set(floats.subarray(0, 3), at)
  out[at + 3] = -floats[LIGHT_FIELD.range]!
  out.set(floats.subarray(LIGHT_FIELD.direction, LIGHT_FIELD.direction + 3), at + 4)
  out[at + 7] = rank === LIGHT_KIND.spot ? floats[LIGHT_FIELD.cosCone]! : NO_CONE
}

/**
 * THE LIGHTS THAT CHANGED SINCE THE LAST IMAGE OF A VIEW (#1598), the host's half of the list of the image's light changes
 * (`lightChangesWgsl.ts`): the store's records (`packed`, `count` lights, at the store's `epoch`) against those `kept`, light by light —
 * moved, turned, recoloured, its strength, cone or shape changed, switched on or off (a light past one of the counts) —, each changed
 * one's reach now and before written into the uniform's words (`kept.words`: the head, the regions' count and whether every point is
 * marked — a sun, or past `CHANGED_REGIONS` —, then the regions), and the records kept for the next image. Where the store's epoch is the
 * one kept, nothing changed: no region, no light read. Returns the words to write: the head alone, or the head and its regions.
 */
export function changedLights(
  kept: KeptLights,
  packed: Float32Array,
  count: number,
  epoch: number,
) {
  const out = kept.words
  const head = new Uint32Array(out.buffer, out.byteOffset, 4)
  const regions: Regions = { count: 0, every: false }
  if (epoch !== kept.epoch) {
    const now = new Uint32Array(packed.buffer, packed.byteOffset, packed.length)
    for (let i = 0; i < Math.max(count, kept.count); i++) {
      const at = SCENE_LIGHT_HEADER_FLOATS + i * SCENE_LIGHT_FLOATS,
        from = i * SCENE_LIGHT_FLOATS
      const present = i < count,
        was = i < kept.count
      if (present && was && sameLight(now, at, kept.records, from)) continue
      if (present) addRegion(out, now, at, regions)
      if (was) addRegion(out, kept.records, from, regions)
    }
    if (kept.records.length < count * SCENE_LIGHT_FLOATS)
      kept.records = new Uint32Array(count * SCENE_LIGHT_FLOATS)
    kept.records.set(
      now.subarray(
        SCENE_LIGHT_HEADER_FLOATS,
        SCENE_LIGHT_HEADER_FLOATS + count * SCENE_LIGHT_FLOATS,
      ),
    )
    kept.count = count
    kept.epoch = epoch
  }
  head[0] = regions.count
  head[1] = regions.every ? 1 : 0
  return 4 + regions.count * 8
}
