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
import { families } from '../../../packages/sdk-browser/src/session/host/families.ts'
import { openWhy } from '../../../packages/sdk-browser/src/diagnostic/why/window.ts'

/** The page raster as an engine factory, each runtime it makes handed to `made` first. */
function pageRaster(made: (runtime: WebgpuPagesRuntime) => void): EngineFactory {
  return (context) => {
    const runtime = createWebgpuPagesRuntime(context)
    made(runtime)
    return webgpuPagesEngine(context, runtime)
  }
}

/** The page raster as an engine factory, and the runtime of the engine it built last. */
export function runtimeKeepingEngine() {
  let kept: WebgpuPagesRuntime | undefined
  return { factory: pageRaster((runtime) => (kept = runtime)), runtime: () => kept }
}

/** Every runtime the renderer family's page raster makes from now on — a world `createWorld`
 *  opens builds its engine from it — handed to `made`, or the one a wrapper laid over it hands
 *  it, so keepers laid one over another see the runtime the engine draws with. Its release, which
 *  puts back the family's `get` it found: wrappers released in the order they were laid, the last
 *  first. */
function onWorldRuntimes(made: (runtime: WebgpuPagesRuntime) => void) {
  const family = families.webgpu
  const found = family.get
  const familyGet = found.bind(family)
  family.get = () => {
    const code = familyGet()
    return (
      code && {
        ...code,
        webgpuPagesEngine: ((context: never, runtime?: WebgpuPagesRuntime) => {
          const drawn = runtime ?? createWebgpuPagesRuntime(context)
          made(drawn)
          return code.webgpuPagesEngine(context, drawn)
        }) as typeof code.webgpuPagesEngine,
      }
    )
  }
  return () => void (family.get = found)
}

/** The runtime of the world the page opened last by `createWorld` (`onWorldRuntimes`), and its
 *  `release`, which puts the family back as it found it: a keeper never released keeps its last
 *  world's runtime, disposed, for good, and a second run in one process lays a second wrapper over
 *  it. */
export function keepWorldRuntime() {
  let kept: WebgpuPagesRuntime | undefined
  const release = onWorldRuntimes((runtime) => (kept = runtime))
  return Object.assign(() => kept, { release })
}

/** Every runtime made from now on, held weakly: by a world `createWorld` opens (`onWorldRuntimes`)
 *  and by `factory`, the page raster as an engine factory. `held()` counts those not collected
 *  yet — a disposed world's is let go, nothing of the engine naming it any more. */
export function watchRuntimes() {
  const made: WeakRef<WebgpuPagesRuntime>[] = []
  const watch = (runtime: WebgpuPagesRuntime) => void made.push(new WeakRef(runtime))
  onWorldRuntimes(watch)
  return {
    factory: pageRaster(watch),
    held: () => made.filter((runtime) => runtime.deref()).length,
  }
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
