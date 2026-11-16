import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { STREAMING_RULES } from '../../../../../../sdk-core/src/contracts/streamingOptions.ts'
import { levelAt } from '../../../terrain/engine.ts'

/** What the shadows' level of detail reads of the engine: the streaming quality scale the residency
 *  holds (`../../../../geometry/residency/poolPressure.ts`). */
type ShadowLodRuntime = {
  readonly services: { readonly residency: { readonly qualityScale: number } }
  /** The image's number, when the runtime has one: the scale is worked out once for it. */
  readonly run?: { readonly frame?: number }
}

/** The streaming quality scale falls by 3% an update under pool pressure (`createPoolPressure`), so it can move every image: the shadows
 *  follow it by steps of half an octave (from 1 down to its floor of a tenth, eight steps), not by each move. */
const QUALITY_STEPS_PER_OCTAVE = 2
/** The lowest the quality scale falls to (`streamingQualityMinScale`, a tenth at the least). */
const QUALITY_FLOOR = STREAMING_RULES.streamingQualityMinScale.range[0]

/**
 * Where each step of the quality scale begins, as `levelAt` reads a level's error against a distance, the scale's inverse: step `k`,
 * `k` half octaves under 1, from an inverse of two to the `(k − ½) / 2` on — the nearest step, as a rounding takes it —, step 0 from
 * none; down to the scale's floor.
 */
const STEP_EDGES = Float64Array.from(
  { length: Math.round(-Math.log2(QUALITY_FLOOR) * QUALITY_STEPS_PER_OCTAVE) + 1 },
  (_, step) => (step ? 2 ** ((step - 0.5) / QUALITY_STEPS_PER_OCTAVE) : 0),
)

/** The settings the shadows' level of detail reads: those the maps are planned with
 *  (`planMapSettings`: a set held for a move keeps its own). */
type ShadowLodSettings = Pick<ShadowValues, 'shadowGeometryLodBias'>

/** What each runtime's shadows were last worked out at: the image (`run.frame`), the step of the quality scale held and the scale. */
const held = new WeakMap<object, { frame: number | undefined; step: number; scale: number }>()

/**
 * The scale of the shadow maps' level of detail: two to the minus `shadowGeometryLodBias` of `shadows`, the settings
 * the maps are planned with (`planMapSettings`) — a set held for a move draws and caches its pages at its own — (held by the setting to
 * `SHADOW_GEOMETRY_LOD_BIAS_LIMIT` stops, so that the scale and the tolerance over it stay finite, normal f32 values), times the
 * streaming quality scale taken to its nearest step (`QUALITY_STEPS_PER_OCTAVE`) — coarser shadows where residency is under pressure, as
 * the main view. A step held is left for a coarser one only once the quality scale's inverse has passed that step's edge by a tenth
 * more, for a finer one as soon as that one is the nearest — the margin a terrain level is left for a coarser one by (`levelAt`) —: a
 * scale hovering at an edge keeps its step, never coarser than the nearest; the first reading takes the nearest. The one source of it,
 * and a value the cache follows (`followCacheContent`): pages drawn and pages kept are at the same scale. The cut's tolerance for the
 * casters' clusters is the image's divided by it (`shadowSelectionPixelError`) and the patches' edge factors are multiplied by it
 * (`pagedShadowMapTessellation`). Worked out once for an image (its number, `run.frame`) however many of those ask it.
 */
export function shadowLodScale(rt: ShadowLodRuntime, shadows: ShadowLodSettings) {
  const frame = rt.run?.frame
  const last = held.get(rt)
  if (last && frame !== undefined && last.frame === frame) return last.scale
  const step = levelAt(STEP_EDGES, 1 / rt.services.residency.qualityScale, 1, last?.step ?? -1)
  const scale = 2 ** -shadows.shadowGeometryLodBias * 2 ** (-step / QUALITY_STEPS_PER_OCTAVE)
  if (!last) held.set(rt, { frame, step, scale })
  else {
    last.frame = frame
    last.step = step
    last.scale = scale
  }
  return scale
}

/** The pixels an edge of a casters' cluster may span: the image's tolerance over `shadowLodScale`. */
export const shadowSelectionPixelError = (
  rt: ShadowLodRuntime & { readonly run: { readonly gate: { readonly pixelError: number } } },
  shadows: ShadowLodSettings,
) => rt.run.gate.pixelError / shadowLodScale(rt, shadows)
