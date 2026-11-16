import { viewProbeSettingsOf } from './settingsOf.ts'
import { castsProbes } from '../../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import {
  readViewProbeSetting,
  type ViewProbeSettings,
} from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { SCREEN_SPACE_TRACING_RULES } from '../../../../../sdk-core/src/contracts/screenSpaceTracingOptions.ts'
import {
  resolveSettings,
  resolveSettingsStamped,
} from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { bounceHasLight, wantsContractLighting } from '../../../frame/prepare/lit.ts'
import { bounceAsked } from '../../../frame/backend/state/bounce.ts'
import { drawsLit } from '../../../visibility/shader/shadeMode.ts'

/** Whether the level draws anything: a level that casts probes does. */
const levelDraws = (rt: WebgpuPagesRuntime) =>
  castsProbes(readViewProbeSetting(rt, 'viewProbes'))

/** The screen-space tracing's settings, read by the stamped reader into this one object. */
const tracing = resolveSettings(SCREEN_SPACE_TRACING_RULES, {})

/** What gathers the pixels' indirect light: the view probes (the default), the diffuse grid or the reservoirs (`finalGatherMethod`) or the screen's own indirect light (`globalIlluminationMethod`). */
export type IndirectSource = 'probes' | 'field' | 'reservoirs' | 'screen'

/**
 * The one reading of what gathers the opaque pixels' indirect light this image: the screen's own light where the global illumination method says so and its level is above 0 (it replaces
 * the probe cache's whole gather, as the reference's global illumination method does), else the diffuse grid where the final gather method says so and the level casts, else the reservoirs where it says so,
 * the level casts and the rays are cast through the scene's triangles (`castsThroughTriangles`: the reference's resampled gather exists only with hardware ray tracing, and falls back to the view probes without), else the view probes. The
 * rules of the other three read it, so that one source alone writes the lighting's words (`writeIndirectWords`).
 */
export function indirectSourceOf(rt: WebgpuPagesRuntime): IndirectSource {
  resolveSettingsStamped(SCREEN_SPACE_TRACING_RULES, rt.context, tracing)
  if (tracing.globalIlluminationMethod === 'screen' && tracing.screenGiLevel > 0) return 'screen'
  if (!castsProbes(readViewProbeSetting(rt, 'viewProbes'))) return 'probes'
  const method = readViewProbeSetting(rt, 'finalGatherMethod')
  if (method === 'diffuseGrid') return 'field'
  return method === 'reservoirs' && contextCastsThroughTriangles(rt)
    ? 'reservoirs'
    : 'probes'
}

/** Whether the bounce lights this image's pixels by its word `on`, the rest of `bounceLitImage`'s rule read. */
const litBy = (rt: WebgpuPagesRuntime, on: boolean) =>
  on &&
  bounceHasLight(rt) &&
  wantsContractLighting(rt) &&
  drawsLit(rt.run.diagnostic) &&
  levelDraws(rt)

/**
 * Whether the bounce lights this image's pixels, by whatever gathers them (`indirectSourceOf`): the bounce asked, the world holding what it lights with (`bounceHasLight`), a view of the lit image (not a raw
 * diagnostic one), and a level that draws (`levelDraws`). The rule of what does not depend on the final gather: the vectors the velocity stage draws and the translucent light volume are made by it, as the reference's
 * are whichever method gathers the opaque surfaces' light.
 */
export const bounceLitImage = (rt: WebgpuPagesRuntime) => litBy(rt, rt.bounce.wanted)

/**
 * Whether the bounce will light this image's pixels once the session no longer wakes for its code (`WebgpuBounceState.waking`): the rule of
 * `bounceLitImage` with the bounce as the host and the module ask it (`bounceAsked`), its code's readiness aside. What the code asks of the
 * device while the session wakes, so the image that wakes it draws what it reads (`askViewProbes`).
 */
export const bounceLitOwed = (rt: WebgpuPagesRuntime) => litBy(rt, bounceAsked(rt))

/**
 * Whether the bounce lights this image's pixels (`bounceLitImage`), or will once the session wakes for its code (`bounceLitOwed`, while
 * `WebgpuBounceState.waking`): the rule of what is made ahead of the image that bounces — the view probes' kernels (`askViewProbes`)
 * and the scene trace the reservoirs' rays are cast through (`reservoirsTraced`).
 */
export const bounceLitAhead = (rt: WebgpuPagesRuntime) =>
  rt.bounce.waking ? bounceLitOwed(rt) : bounceLitImage(rt)

/**
 * Whether the view probes' pass runs this image: the bounce lights the image (`bounceLitImage`) and its pixels are gathered by the probes (`indirectSourceOf`). The one reading of that rule: the probes' own pass asks its
 * kernels by it and gives its resources back where it is false.
 */
export const viewProbesCast = (rt: WebgpuPagesRuntime) =>
  bounceLitImage(rt) && indirectSourceOf(rt) === 'probes'

/**
 * Whether the bounce lights this image while the view probes are switched off (`viewProbes` `'off'`): the indirect light is then black, never the sky light's
 * irradiance (black diffuse and rough specular, handed to a diffuse global illumination that has taken the place of the
 * sky light's). A view with no bounce keeps the sky light, as one with no global illumination does.
 */
export const viewProbesCut = (rt: WebgpuPagesRuntime) =>
  rt.bounce.wanted &&
  wantsContractLighting(rt) &&
  drawsLit(rt.run.diagnostic) &&
  indirectSourceOf(rt) === 'probes' &&
  readViewProbeSetting(rt, 'viewProbes') === 'off'

/** Whether the probes of a level that casts them cast the rays the screen left through the scene's triangles: the scene traces and
 *  `viewProbeHardwareRayTracing` on. The one reading of the rule, from the settings of an image or from the runtime's. */
export const castsThroughTriangles = (
  values: Pick<
    ViewProbeSettings['values'],
    'viewProbeSceneTraces' | 'viewProbeHardwareRayTracing'
  >,
) => values.viewProbeSceneTraces && values.viewProbeHardwareRayTracing

/** The two settings `castsThroughTriangles` reads, as the context holds them: one record, rewritten
 *  at each ask — every lit image asks it —, read before the next. */
const triangleSettings = { viewProbeSceneTraces: false, viewProbeHardwareRayTracing: false }

/** `castsThroughTriangles` of the settings of `rt`'s context, nothing made. */
function contextCastsThroughTriangles(rt: WebgpuPagesRuntime) {
  triangleSettings.viewProbeSceneTraces = readViewProbeSetting(rt, 'viewProbeSceneTraces')
  triangleSettings.viewProbeHardwareRayTracing = readViewProbeSetting(
    rt,
    'viewProbeHardwareRayTracing',
  )
  return castsThroughTriangles(triangleSettings)
}

/**
 * Whether the view probes of this image may cast the rays the screen left through the scene's triangles (`castsThroughTriangles`): the
 * image casts probes. The scene trace is the surface atlas lighting's, which keeps it for them
 * (`sceneRaysOf`) as it does for the probe cache (`../wanted.ts`).
 */
export const viewProbesTraced = (rt: WebgpuPagesRuntime) =>
  viewProbesCast(rt) &&
  castsProbes(readViewProbeSetting(rt, 'viewProbes')) &&
  contextCastsThroughTriangles(rt)

/**
 * Whether the near occlusion of this image's view probes is cast through the scene's triangles (`viewProbeNearOcclusionHardwareRayTracing`): the image
 * casts probes and the setting is on. The lighting keeps the scene trace for it (`sceneRaysOf`) as it does for the probes' rays (`viewProbesTraced`).
 */
export const occlusionTraced = (rt: WebgpuPagesRuntime) =>
  viewProbesCast(rt) && viewProbeSettingsOf(rt).occlusionTriangles

/**
 * Whether the reservoirs gather this image's pixels (`indirectSourceOf`) and the bounce lights the image, or will once the session wakes for its code (`bounceLitAhead`): the rays of their reservoirs are cast
 * through the scene's triangles, so the lighting keeps the scene trace (`sceneRaysOf`) for them as it does for the view probes (`viewProbesTraced`) — ahead of the image that wakes the session too, so
 * that image finds it made and gathers, as its kernels are asked ahead of it (`askGatherAhead`).
 */
export const reservoirsTraced = (rt: WebgpuPagesRuntime) =>
  bounceLitAhead(rt) && indirectSourceOf(rt) === 'reservoirs'
