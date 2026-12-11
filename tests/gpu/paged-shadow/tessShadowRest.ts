// What a world of the tessellated sheet's shadow proof (`tessShadowPage.ts`) rests on, read at its held image, so that two worlds of one
// history that rest on two images print where they part (`tessShadowApart.ts` sets them side by side): why each of its images was drawn
// or held (`world.diagnostic.why`), folded into runs of alike images numbered from the noise's final image; the noise's clock
// (`frame/render/noiseFrame.ts`); the counters of what the image reads that counts images — the surface atlas's light and its clocks, the
// view probes' history, the horizon occlusion's, the bounce's epochs —; the pre-exposure; the shadow pages; and the programs: those the
// session's device was asked, whether any compiled while an image was drawn, at the held image and when it was read, and whether the wait a
// proof makes for them (`compiledFrame`, on the device the session is handed) sees them. Read through the engine's runtime
// (`keepWorldRuntime`) and the ledger of compiles; nothing is written.
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { FrameMetrics } from '../../../packages/sdk-core/src/contracts/metrics.ts'
import type {
  WhyCountsByName,
  WhyImage,
} from '../../../packages/sdk-browser/src/diagnostic/why/types.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { preExposureOf } from '../../../packages/sdk-browser/src/post/exposure/pre.ts'
import { occlusions } from '../../../packages/sdk-browser/src/modules/ambientOcclusion/kit.fixture.ts'
import {
  lastProgramAsked,
  pipelinesCompiling,
  pipelinesSettled,
  programsAsked,
} from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import {
  shadowsLanded,
  shadowsOn,
  shadowsWanted,
} from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { castsIntoMaps } from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/frame/pagedShadowCasters.ts'
import { castingLights } from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/frame/pagedShadowCastingLights.ts'

type World = ReturnType<typeof createWorld>

const runtime = keepWorldRuntime()

/** The runtime of the world opened last (`keepWorldRuntime`): the one the page draws now. */
function runtimeNow() {
  const rt = runtime()
  if (!rt) throw new Error('no engine runtime was kept')
  return rt
}

/** Whether a compile is in flight on the session's own device, its handle (`rt.gpu.device`), where the engine tracks them. */
export const compiling = () => pipelinesSettled(runtimeNow().gpu.device) !== undefined

/** The compiles the session's device was asked so far, and the last one's label. */
export const programs = () => {
  const device = runtimeNow().gpu.device
  return { asked: programsAsked(device), last: lastProgramAsked(device) }
}
type Programs = ReturnType<typeof programs>

/** Whether every compile in flight on the session now has landed when asked (`landed()`): never, where none is in flight now. */
export function landingWatch() {
  const pending = pipelinesSettled(runtimeNow().gpu.device)
  let landed = false
  void pending?.then(() => (landed = true))
  return () => landed
}

/** Images alike in a row, of the main view: the first's and the last's session numbers, how many, and what they share (`alike`). */
type Run = { from: number; to: number; n: number; what: string }

/** An image as its run reads it: its verdict, the reason it was drawn by, the work unsettled, the causes since its view's kept image, and
 *  the answer it was held on. */
const alike = ({ verdict, because, reasons, causes, answer }: WhyImage) =>
  `${verdict} ${because ?? '-'} {${reasons.join(' ')}} [${causes.join(' ')}]${answer ? ` @${answer}` : ''}`

/** Adds the counts of `from` into `into`, name by name. */
function addCounts(into: WhyCountsByName, from: WhyCountsByName | undefined) {
  if (!from) return
  for (const kind of ['verdicts', 'reasons', 'terms', 'causes'] as const)
    for (const [name, count] of Object.entries(from[kind]))
      into[kind][name] = (into[kind][name] ?? 0) + count
}

/**
 * A reader of why `world`'s images were drawn or held, opened before its scene is staged: `drain` folds the images recorded since its
 * last call into runs of alike images of the main view and adds the main view's counts, and `drawn` counts the frames the page drew to
 * hold the view while a compile was in flight on the session. The record details its last 512 images, so it is drained after each frame
 * the page draws; `dropped` counts those it lost meanwhile (the images `awaitPages` draws past them).
 */
export async function whyRuns(world: World) {
  const handle = await world.diagnostic.why.open()
  const runs: Run[] = []
  const counts: WhyCountsByName = { verdicts: {}, reasons: {}, terms: {}, causes: {} }
  let dropped = 0,
    framesCompiling = 0
  const drain = () => {
    const span = handle.read()
    if (!span?.frames) return
    dropped += span.frames.to - span.frames.from + 1 - span.images.length
    addCounts(counts, span.counts.main)
    for (const image of span.images) {
      if (image.role !== 'main') continue
      const what = alike(image),
        last = runs.at(-1)
      if (last?.what === what) {
        last.to = image.frame
        last.n++
      } else runs.push({ from: image.frame, to: image.frame, n: 1, what })
    }
  }
  return {
    runs,
    counts,
    dropped: () => dropped,
    framesCompiling: () => framesCompiling,
    drain,
    /** A frame the page drew to hold the view: drained, and counted where a compile was in flight on the session as it was drawn. */
    drawn(wasCompiling: boolean) {
      if (wasCompiling) framesCompiling++
      drain()
    },
    close: () => handle.close(),
  }
}
type WhyRuns = Awaited<ReturnType<typeof whyRuns>>

/** The shadow pages the held image's metrics count (`shadowPagedMap*`), its times left out. */
function shadowPages(metrics: FrameMetrics) {
  const pages: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(metrics))
    if (key.startsWith('shadowPagedMap') && !key.endsWith('Ms'))
      pages[key.slice('shadowPagedMap'.length)] = value
  return pages
}

/** The surface atlas's light (`SurfaceLightingState`), its update and feedback clocks, and what its last update did. */
function surfaceLight({ surfaceAtlas: cache }: WebgpuPagesRuntime) {
  const light = cache?.lighting,
    done = cache?.metrics
  return {
    light: light && {
      begunAt: light.begunAt ?? null,
      begunFeedback: light.begunFeedback ?? null,
      settle: light.settle,
      epoch: light.epoch,
      historyLost: light.historyLost,
      directHeld: light.directHeld,
      stochasticRead: light.stochasticRead,
      stochasticHistory: light.stochasticHistory,
    },
    cacheClocks: cache && {
      updates: cache.cache.frame,
      feedback: cache.cache.feedbackFrame,
      viewAt: cache.viewAt,
      imprintsOwedAt: cache.imprintsOwedAt,
    },
    cacheDone: done && {
      captured: done.captured,
      copied: done.copied,
      refreshed: done.refreshed,
      waiting: done.waiting,
      pagesUsed: done.pagesUsed,
      imprints: done.imprints,
    },
  }
}

/** The histories the image reads beside the surface atlas's: the view probes', the horizon occlusion's, the bounce's epochs, and the
 *  pre-exposure. */
function histories(rt: WebgpuPagesRuntime) {
  const probes = rt.gpu.viewProbes,
    occlusion = occlusions.get(rt.gpu),
    { bounce } = rt
  const { now, previous, shown, exposure } = preExposureOf(rt)
  return {
    probes: probes && {
      frame: probes.frame,
      begun: probes.begun,
      history: probes.history,
      turn: probes.turn,
    },
    occlusion: occlusion && {
      images: occlusion.history.images,
      denoised: occlusion.denoised,
      method: occlusion.settings.method,
    },
    bounce: {
      wanted: bounce.wanted,
      rigged: !!bounce.probes,
      probesUpdated: bounce.probesUpdated,
      lightEpoch: bounce.lightEpoch,
      skyEpoch: bounce.skyEpoch,
      sceneEpoch: bounce.sceneEpoch,
    },
    exposure: { now, previous, shown, exposure },
  }
}

/** What the programs were at the held image: asked when the session opened (`opened`), once its pages were in (`paged`) and now; how many
 *  frames the page drew while one compiled; whether one compiles now, on the session's device and as the proof's wait sees it on the device
 *  the session is handed (`seenByProofWait`); and what the image's metrics say of those asked late and the images held on an answer. */
function programsAtRest(
  held: FrameMetrics,
  why: WhyRuns,
  asked: { opened: Programs; paged: Programs },
  handed: GPUDevice | undefined,
) {
  const device = runtimeNow().gpu.device
  return {
    ...asked,
    held: programs(),
    framesCompiling: why.framesCompiling(),
    compilingAtHold: compiling(),
    heldCompilingAtHold: pipelinesCompiling(device),
    seenByProofWait: pipelinesSettled(handed) !== undefined,
    late: held.programsAskedLate ?? null,
    lastLate: held.lastProgramAskedLate ?? null,
    heldEmpty: held.imagesHeldEmpty ?? null,
    byAnswer: held.heldEmptyByAnswer ?? null,
  }
}

/** Why a world holds a paged shadow set or none, each gate the frame's plan passes in its order
 *  (`planPagedShadowFrame`): the module's word and the quality (`shadowsWanted`), the maps' programs
 *  landed (`shadowsLanded`), the gate they make (`shadowsOn`), the page group the preparation
 *  decided, the shadowed lights the store counts, a root that casts (`castsIntoMaps`), the lights
 *  the plan takes (`castingLights`); then the reason its lights read none, the set, its refusal. */
function shadowSetOf(rt: WebgpuPagesRuntime) {
  const { lights } = rt
  return {
    wanted: shadowsWanted(rt),
    landed: shadowsLanded(lights),
    on: shadowsOn(rt),
    pageGroup: !!lights.pageLayout,
    suns: lights.store.shadowedSuns,
    locals: lights.store.shadowedLocals,
    unlit: lights.store.unlit,
    roots: rt.layout.selectionRoots.length,
    casts: castsIntoMaps(rt),
    casting: castingLights(rt),
    reason: lights.shadowReason,
    made: !!lights.pagedShadow,
    refusal: lights.pagedShadowRefusal ?? null,
  }
}

/**
 * What the world opened last rests on at its held image, `held` that image's metrics: the image's numbers, the noise's clock (the final
 * image `anchor`, the last change `changedAt`, so `anchor - changedAt - 1` images drawn at the noise's phases 1, 2, … before it), the
 * histories, the shadow pages, the programs (`programsAtRest`, `handed` the device the session is handed), and why each image was drawn,
 * in runs numbered from the final image (negative before it).
 */
export function restOf(
  held: FrameMetrics,
  why: WhyRuns,
  asked: { opened: Programs; paged: Programs },
  handed: GPUDevice | undefined,
) {
  const rt = runtimeNow()
  why.drain()
  const noise = { ...rt.run.gate.hold.noise },
    at = noise.anchor
  return {
    image: {
      frame: rt.run.frame,
      metricsFrame: held.frame ?? null,
      image: held.image ?? null,
      verdict: held.frameVerdict ?? null,
    },
    noise,
    ...surfaceLight(rt),
    ...histories(rt),
    shadows: shadowPages(held),
    // Why a world may hold no paged shadow set: the reason its lights read none, its set, its refusal.
    shadowSet: shadowSetOf(rt),
    programs: programsAtRest(held, why, asked, handed),
    why: {
      dropped: why.dropped(),
      counts: why.counts,
      runs: why.runs.map(({ from, to, n, what }) => `${from - at}..${to - at} x${n} ${what}`),
    },
  }
}

/** What a world rests on (`restOf`), and what became of it after: the frames drawn on for the tessellation's losses before its image was
 *  read (`lossFrames`, 0 when the held image is the one read), the image read's number, and the programs then. */
export type Rest = ReturnType<typeof restOf> & {
  read: {
    lossFrames: number
    frame: number | null
    compiling: boolean
    landedSinceHold: boolean
    programs: Programs
  }
}
