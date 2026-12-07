import type { ScreenSpaceTracingValues } from '../../../../sdk-core/src/contracts/screenSpaceTracingOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { imagesSinceChange } from '../../frame/render/noiseFrame.ts'
import { imagesToForget } from '../bounce/screen/historyReady.ts'
import { INDIRECT_HISTORY_MOST, REFLECTION_HISTORY_MOST } from './denoise/accumulationWgsl.ts'
import { screenReflectionTemporalRequired } from './settings.ts'
import { SCREEN_REFLECTION_FILTER_MOST } from './temporalWgsl.ts'

/** The screen traces whose temporal history a still view waits for. */
export type ScreenTrace = 'reflections' | 'indirect'

/** The images the screen reflections' history averages less the new one, as the view's settings run it: the denoiser's accumulation
 *  at its roughest lobe where the denoiser accumulates, else the temporal filter where it runs (`screenReflectionTemporalRequired`);
 *  none where neither keeps a history. */
export const screenReflectionHistoryMost = (
  values: ScreenSpaceTracingValues,
  temporalAccumulation: boolean,
) => {
  if (values.screenReflectionDenoiser)
    return values.screenReflectionDenoiserTemporal ? REFLECTION_HISTORY_MOST : 0
  return screenReflectionTemporalRequired(values, temporalAccumulation)
    ? SCREEN_REFLECTION_FILTER_MOST
    : 0
}

/** The same for the screen indirect light: its denoiser's accumulation where the denoiser runs and accumulates; none else. */
export const screenIndirectHistoryMost = (values: ScreenSpaceTracingValues) =>
  values.screenGiDenoiser && values.screenGiDenoiserTemporal ? INDIRECT_HISTORY_MOST : 0

/** What a view's screen trace last left: the reflections' rank of the image it ran in (`ReflectionFrame.image`), and the images its
 *  history then took to forget a change. */
type Stamp = { image: number; forget: number }
const stamps = new WeakMap<object, Record<ScreenTrace, Stamp>>()

/** Notes that the view's screen trace `trace` runs in the image its reflections staged last, its history averaging `most` images more
 *  than the new one (none where it keeps none). Read by `screenTracesSettling`. */
export function stampScreenHistory(
  rt: Pick<WebgpuPagesRuntime, 'gpu'>,
  trace: ScreenTrace,
  most: number,
) {
  const key = viewKey(rt.gpu)
  let mine = stamps.get(key)
  if (!mine) {
    mine = { reflections: { image: -1, forget: 0 }, indirect: { image: -1, forget: 0 } }
    stamps.set(key, mine)
  }
  mine[trace].image = rt.gpu.reflection?.frame.image ?? -1
  mine[trace].forget = imagesToForget(most)
}

/** @internal The images the view's screen trace `trace` takes to forget a change: those its history took when it last ran
 *  (`stampScreenHistory`), where it ran in the image the view's reflections staged last; none else. Read by `screenTracesSettling`,
 *  and by name by `frame/restGridHorizons.fixture.ts`. */
export function screenTraceImagesToForget(
  gpu: Pick<WebgpuPagesRuntime['gpu'], 'reflection' | 'viewKey'>,
  trace: ScreenTrace,
) {
  const reflection = gpu.reflection
  const mine = reflection && stamps.get(viewKey(gpu))?.[trace]
  return mine && mine.image === reflection.frame.image ? mine.forget : 0
}

/** Whether the view's screen trace `trace` still follows its last change: fewer images have passed since it (`imagesSinceChange`)
 *  than its history takes to forget it (`screenTraceImagesToForget`). A history keeps what the motion left until then: a view held
 *  sooner keeps it for ever, which a world opened on the view does not show. Read by the unsettled mask without allocation. */
export const screenTracesSettling = (
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'run'>,
  trace: ScreenTrace,
) => imagesSinceChange(rt.run) < screenTraceImagesToForget(rt.gpu, trace)
