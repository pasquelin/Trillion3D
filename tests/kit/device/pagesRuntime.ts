// The engine's runtime read from outside, for a proof that must see what a frame left in it — the
// cut's tables, the roots in their order — beside the world it opened. The session builds its engine
// from a factory (`MeasuredWorldOptions.engine`) and keeps the runtime inside it; this factory makes
// the page raster's runtime itself, keeps it, and hands it to the page raster's own factory
// (`webgpuPagesEngine(context, runtime)`), which takes a runtime to use in place of making one.
import type { EngineFactory } from '../../../packages/sdk-browser/src/session/engine/factory.ts'
import {
  createWebgpuPagesRuntime,
  type WebgpuPagesRuntime,
} from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { webgpuPagesEngine } from '../../../packages/sdk-browser/src/frame/backend/pages.ts'
import { createWhyRecord } from '../../../packages/sdk-browser/src/diagnostic/why/record.ts'
import { openWhy } from '../../../packages/sdk-browser/src/diagnostic/why/window.ts'

/** The page raster as an engine factory, and the runtime of the engine it built last. */
export function runtimeKeepingEngine() {
  let kept: WebgpuPagesRuntime | undefined
  const factory: EngineFactory = (context) =>
    webgpuPagesEngine(context, (kept = createWebgpuPagesRuntime(context)))
  return { factory, runtime: () => kept }
}

/** A record of why each image was drawn or held, for the world a proof opens with it
 *  (`MeasuredWorldOptions.why`), read from now on (`world.diagnostic.why`): `whyNotHeld` names
 *  what kept a view that never held drawing — the last image since the last ask (its verdict, the
 *  reason it was drawn by, the work unsettled, the term, the causes), the main view's convergence
 *  and its counts —, for a proof whose view never held. */
export function whyRecorder() {
  const why = createWhyRecord()
  const reader = openWhy(why)
  const whyNotHeld = () => {
    const window = reader.read()
    return (
      window && {
        last: window.images.at(-1),
        progress: window.progress,
        counts: window.counts.main,
      }
    )
  }
  return { why, whyNotHeld }
}
