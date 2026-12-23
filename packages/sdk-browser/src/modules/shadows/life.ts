// What the shadows' code does over a session's life beside its frames: the maps' programs made for a
// session that wants them after its first image (the code's ask, `askShadowPrograms`), so its
// shadows swap in once, and all the session holds of the shadows given back at the module's stop
// (`releaseShadows`), whatever the settings keep while it runs.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { foldsProfiles } from '../../gpu/core/objectShadowRead.ts'
import { log } from '../../diagnostic/events/log.ts'
import { retryAfter, trackOutcome } from '../../lighting/deferred/compileLedger.ts'
import { releaseShadowCasters } from '../../lighting/shadows/casters/release.ts'
import { releaseTranslucentCasters } from '../../lighting/shadows/perObject/translucentCasters.ts'
import { dropBendTarget } from '../../lighting/contactShadow/bendTarget.ts'
import { disposePagedShadowVisualizeView } from '../../lighting/shadows/pagedShadow/debug/visualizeHeld.ts'
import { releaseEnginePagedShadow } from '../../lighting/shadows/pagedShadow/frame/pagedShadowRelease.ts'
import { forgetSetMove } from '../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import {
  landShadows,
  shadowsLanded,
  shadowsAsked,
  unlandShadows,
} from '../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { releaseObjectShadowDepths } from '../../blend/objectShadow/objectShadowDraw.ts'
import { releaseObjectShadowRead } from '../../blend/objectShadow/objectShadowSelf.ts'
import { releaseBodyShadows } from './bodyShadows/host.ts'
import { releaseFieldShadow } from './classic/fieldShadow/fieldShadowKit.ts'
import { releaseFirstPersonSelfShadow } from './firstPerson/selfShadow.ts'
import { releaseObjectShadows } from './perObject/objectShadowFrame.ts'
import { releaseRayTracedLocal } from './rayTraced/rayTracedLocal.ts'
import { wantedPagedShadowPipelines } from './pagedShadow/frame/pagedShadowPipelines.ts'

/** The name the maps' programs asked after a session's first image are tracked under. */
const PROGRAMS_LABEL = 'shadows maps programs'

/** What a landing of those programs that threw is said as. */
const PROGRAMS_FAILED = 'shadow-programs-landing-failed'

/** Milliseconds after which the maps' programs still not all answered are said. */
export const PROGRAMS_LATE_MS = 10_000

/** What is said then. */
const PROGRAMS_LATE =
  'shadows: the device has not answered for every program of the shadow maps; no light casts a shadow until it does. Seconds waited:'

/** The sessions, by their lights' state, whose maps' programs the code's ask is making, each with
 *  the token of its ask: a stop forgets it, so a landing after the stop lands nothing. */
const asking = new WeakMap<object, { late(): void }>()

/** Whether the preparation of the session of `lights` decided the shadow raster's page group
 *  (`prepareDirectLights`): made, or refused with its reason. */
const pageGroupDecided = (lights: WebgpuPagesRuntime['lights']) =>
  !!lights.pageLayout || lights.shadowReason !== null

/**
 * The code's ask at each frame's entry (`PassSlotCode.ask`): the maps' programs of the session `rt`
 * whose view may draw a shadow (`shadowsAsked`) and that holds none it draws with
 * (`shadowsLanded`), once its preparation decided the page group the maps draw through
 * (`pageGroupDecided`): a page group refused makes no map, and the session lands with none, as its
 * preparation lands it. A preparation whose view may draw a shadow makes them, waits for them and
 * lands them (`prepareShadowPipelines`): the session holds them then. Otherwise — the module turned
 * on, while the session loads or after its first image, a quality raised from 0, the code refused at
 * the preparation — they are asked off the frame
 * (`wantedPagedShadowPipelines`), the session drawing the image of `shadowQuality: 0` meanwhile
 * (`shadowsOn`), no frame held, each compile tracked as a program swapped in — a refused one no
 * landing in the ledger —; the round's end — each
 * made or refused, a refused one asked again where it is first used, as at the preparation — swaps
 * the shadows in and draws the view again, told once. Before the session's first image — the module
 * turned on while it loads — the round's compiles are programs that image waits for, as the
 * preparation's are: the first image is drawn with the shadows, and every one after it. Where
 * every one is compiled already, or none can be listed, the session lands at once: the frame that
 * asked draws its shadows, nothing told. Nothing asked while one is under way. A round that
 * the device has not answered after `PROGRAMS_LATE_MS` is said once on the console.
 */
export function askShadowPrograms(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { lights } = rt
  if (shadowsLanded(lights) || asking.has(lights) || !shadowsAsked(rt)) return
  if (!pageGroupDecided(lights)) return
  let compiles: ReturnType<typeof wantedPagedShadowPipelines> = []
  try {
    compiles = wantedPagedShadowPipelines(rt, device)
  } catch {
    // A device without compute pipelines makes none, as at the preparation: they land at once, the
    // frames asking them where they are first used.
  }
  // Every one compiled already — by another session of the device, or before the module's stop — or
  // none to make: landed at once, the image of this frame drawn with the shadows.
  if (compiles.length === 0) return landShadows(lights)
  const token = {
    late() {
      if (asking.get(lights) === token && !shadowsLanded(lights))
        log.warn(PROGRAMS_LATE, PROGRAMS_LATE_MS / 1000)
    },
  }
  asking.set(lights, token)
  // Held by the token alone, which leaves with the ask: no session is kept for it.
  retryAfter(token.late, PROGRAMS_LATE_MS, () => {})
  // Each compile itself on the ledger, as asked now, the round's end apart (`trackOutcome`): a
  // refused one is no landing, and owes a page's read no image.
  trackOutcome(
    device,
    compiles,
    'whileLoading',
    PROGRAMS_LABEL,
    () => {
      if (asking.get(lights) !== token) return
      asking.delete(lights)
      // Landed meanwhile by the preparation, which made them too: landed and told once.
      if (shadowsLanded(lights)) return
      landShadows(lights)
      rt.run.gate.resourcesChanged(CAUSE.programLanded)
    },
    (error: unknown) => rt.diag.diagnosticFailure(PROGRAMS_FAILED, error),
  )
}

/** What a view of the session — its share of the GPU group `gpu` — holds of the shadows given back,
 *  retired where an image may still name it: the ray-traced local, first-person, field and
 *  per-object shadows', and the per-object depth pass's buffers. A view parked or disposed
 *  (`PassSlotCode.releaseView`). */
export function releaseShadowsView(gpu: { viewKey?: object }) {
  releaseRayTracedLocal(gpu)
  releaseFirstPersonSelfShadow(gpu)
  releaseFieldShadow(gpu)
  releaseObjectShadows(gpu)
  releaseObjectShadowDepths(gpu)
}

/**
 * The shadows module's stop (`PassSlotCode.release`): all the session `rt` holds of the shadows
 * given back, whatever `shadowDynamicDeallocationMode` keeps while the module runs — each view's
 * share (`releaseShadowsView`) with its per-object depth pass's buffers, the light profiles' table
 * the blends read kept where it folds them, as the per-object shadows off keep it; the maps with
 * their pool, tables, mask and readbacks — a pool refused forgotten —, the casters' words, diff and
 * feed, each retired with the image that may still name it — the denoise's scratch, tile lists and uniform ring with the maps' set —, the translucent casters' nodes let go; the contact
 * shadows' march, the body shadows' view, layers and factors, the maps' debug view —; and
 * the maps' programs forgotten, an ask under way with them and a move of the maps' set
 * (`setMoveHeld`), so the module's next start asks them again (`askShadowPrograms`). Whether it held
 * any: the image after is then drawn again.
 */
export function releaseShadows(rt: WebgpuPagesRuntime) {
  const { lights, gpu } = rt
  const device = gpu.device
  const held = shadowsLanded(lights) || asking.has(lights) || !!lights.pagedShadow
  asking.delete(lights)
  forgetSetMove(lights)
  unlandShadows(lights)
  const keepProfiles = foldsProfiles(rt.vis.blendPipelines?.objectShadowRead)
  releaseEveryView(rt, (share) => {
    releaseShadowsView(share)
    releaseObjectShadowRead(share, keepProfiles)
    return false
  })
  releaseEnginePagedShadow(rt)
  // A pool the device refused is asked again at the next start, as a session's first would be.
  lights.pagedShadowRefusal = undefined
  // Each buffer retired with its bytes where there is a device; destroyed at once where there is none.
  releaseShadowCasters(lights, device ? (buffer) => retire(device, buffer) : undefined)
  releaseTranslucentCasters(rt)
  if (device) {
    dropBendTarget(rt, device)
    releaseBodyShadows(rt, device)
  }
  disposePagedShadowVisualizeView(rt)
  return held
}
