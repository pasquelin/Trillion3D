/**
 * A CLASSIC SUN'S CASCADES WITHOUT `shadowCascadeCaching` keep no page across a change of what they
 * show: they are drawn whole again on each frame anything they show moved, and kept as drawn on a
 * frame nothing did, so a still view at rest draws them no more. What they show is the view's
 * cascades (its eye, its turn, its projection, its target and its size), the sun's resolution bias
 * (the screen's and its own moves'), its far shadow's edge, its own light's record, the lights added
 * and removed, the settings, the casters and the texture atlases' texels a masked caster's cutout
 * reads — the tiles served and every host picture copied in, a page's canvas or video included
 * (`PagedShadowMapSettings.moves`); its direction and its own shadow settings are its cache key
 * (`PagedShadowLightCache.updateClipmap`). A change of another light moves none of them. Each sun's entry
 * holds the inputs it was last drawn whole under.
 */
import { sameRange } from '../../../../../math/src/matrix/matrixElements.ts'
import type {
  PagedShadowMapSettings,
  PagedShadowMovedLights,
  PagedShadowMapMoves,
} from '../../../lighting/shadows/pagedShadow/mapSettings.ts'

/** Where the inputs are held: the view and the projection, 16 words each, the eye and the view's
 *  target, 3 each, then the camera's kind, the view's size, its floor width, the sun's resolution
 *  bias, its far shadow's edge, its light's revision, the lights added and removed, the settings'
 *  revision and the writes of the texture atlases' texels, one word each. */
const VIEW_AT = 0,
  PROJECTION_AT = 16,
  EYE_AT = 32,
  TARGET_AT = 35,
  WORDS_AT = 38,
  WORDS = 48

/** The camera as the cascades read it (`PagedShadowCameraInput`). */
interface CascadeCamera {
  readonly view: ArrayLike<number>
  readonly projection: ArrayLike<number>
  readonly eye: ArrayLike<number>
  readonly perspective: boolean
  readonly viewTarget?: ArrayLike<number>
}

/** The view's size as the cascades read it (`PagedShadowViewport`). */
interface CascadeViewport {
  readonly width: number
  readonly height: number
  readonly minScreenWidth?: number
}

/** This frame's inputs, rewritten by each call. */
const now = new Float64Array(WORDS)
/** The inputs each sun's cache entry was last drawn whole under. */
const drawnUnder = new WeakMap<object, Float64Array>()

/** The revision of the light `id` in the store `lights`: -1 where it holds none. */
function revisionOf(lights: PagedShadowMovedLights, id: string) {
  const slot = lights.slotOf(id)
  return slot < 0 ? -1 : lights.revision[slot]
}

/** This frame's inputs of the sun `lightId` into `now`. */
function readInputs(
  lightId: string,
  camera: CascadeCamera,
  viewport: CascadeViewport,
  edge: number,
  levelBias: number,
  moves: PagedShadowMapMoves,
) {
  for (let k = 0; k < 16; k++) {
    now[VIEW_AT + k] = camera.view[k]
    now[PROJECTION_AT + k] = camera.projection[k]
  }
  for (let k = 0; k < 3; k++) {
    now[EYE_AT + k] = camera.eye[k]
    now[TARGET_AT + k] = camera.viewTarget?.[k] ?? 0
  }
  now[WORDS_AT] = camera.perspective ? 1 : 0
  now[WORDS_AT + 1] = viewport.width
  now[WORDS_AT + 2] = viewport.height
  now[WORDS_AT + 3] = viewport.minScreenWidth ?? 0
  now[WORDS_AT + 4] = levelBias
  now[WORDS_AT + 5] = edge
  now[WORDS_AT + 6] = revisionOf(moves.lights, lightId)
  now[WORDS_AT + 7] = moves.lights.membersEpoch
  now[WORDS_AT + 8] = moves.settings
  now[WORDS_AT + 9] = moves.texels
}

/**
 * Whether the classic sun of the cache entry `entry` is drawn whole this frame: a caster changed, or
 * an input differs from those it was last drawn whole under — the `camera`, the `viewport`, its far
 * shadow's `edge`, its resolution bias `levelBias`, its light's revision, the lights added and
 * removed, the shadow settings' revision or the writes of the atlases' texels —, or no plan says what moved
 * (`maps.moves` absent). Nothing is allocated but an entry's record, once.
 */
export function classicSunMoved(
  entry: { readonly lightId: string },
  camera: CascadeCamera,
  viewport: CascadeViewport,
  edge: number,
  levelBias: number,
  maps: PagedShadowMapSettings,
) {
  const { moves } = maps
  if (!moves) return true
  readInputs(entry.lightId, camera, viewport, edge, levelBias, moves)
  let held = drawnUnder.get(entry)
  if (!held) drawnUnder.set(entry, (held = new Float64Array(WORDS).fill(Number.NaN)))
  if (!moves.casters && sameRange(held, now, WORDS)) return false
  held.set(now)
  return true
}
