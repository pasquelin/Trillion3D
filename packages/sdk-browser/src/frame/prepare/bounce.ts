import { bounceRigOwed } from './lit.ts'
import { BOUNCE_SETTINGS } from '../../../../sdk-core/src/bounce/contracts.ts'
import { bounceCode, bounceCodeRefused } from '../../modules/bounce/engine.ts'
import { bounceRuns } from '../../modules/bounce/world/engine.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { viewProbeSettingsOf } from '../../lighting/bounce/screen/settingsOf.ts'
import { lightingPhase } from '../../lighting/surfaceAtlas/lighting/phase.ts'
import { restartDiffuseGrid } from '../../lighting/bounce/diffuseGridHold.ts'
import { grantCapability } from '../io/drops.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { NO_PLACEMENT_BOXES } from '../../geometry/dag/placement/placementBoxes.ts'

/** What the capability declares while bouncing light is not rigged on this device. */
export const BOUNCE_CAPABILITY = 'global illumination and surface atlas'
/** Named approximations of the bounce, published in the diagnostic (P5). */
const BOUNCE_APPROXIMATIONS = [
  'the world is lit by the view probes, which trace the world field and read the probe cache for what lies past it: the cache holds a map of the light by direction in each world probe, so a detail smaller than a probe cell reaches a pixel only through the view probes and their near occlusion',
  'a frame traces a fixed budget of probe maps (`probesPerFrame`, in the cost of a whole map each: a quarter for a probe past the downsample distance) whatever the time the pass takes: a slow device lowers the count, nothing lowers it for it',
  'a point no level holds a probe for reads no probe cache: the sky light, where one shines, is all it gets',
  'a probe is given to a cell only once the view probes of the last image stood in it, and traced a few images after: a view that turns finds the cells it turns to unanswered for an instant',
  'the pool holds a fixed count of probes: past it a cell asked for goes unanswered until a probe is given back',
  'a probe is traced again at every image the budget has room for, and the series closes, the frame holding, once every probe has been traced since the lights last changed',
  "the sky reaches the probe cache through the sky light's cube alone: a scene with no sky light has none to give",
  "a pixel reads its indirect light from the view probes, one a tile of pixels; where they cast none (level off, no lit image yet), it reads the sky light's irradiance",
  'a lamp, a sky light or a surface that gives light rigs the probes, and they stay when the last goes: a world lit by its emissive surfaces alone bounces their light',
  'a capture of the scene that lights it has no global illumination in a world with no lamp; in a world with a lamp it still reads the probes, and its eye moves them',
  'a view probe ray the last lit image does not answer, and the scene trace does not, reads the probe cache, traced over the frames at the budget of the level, so what is far is as the maps hold it, a few images late; and a surface that moved gives its pixel no history that image',
  "a probe's map is traced from the diagonal of its cell out, so what lies within it is the screen's and the scene trace's to give, never the map's",
]

/** Why there is no bounce while the host has switched it off: the one reason a toggle lifts. */
const BOUNCE_OFF = 'the bounce is switched off; create the explorer with bounce: true'
const CODE_REFUSED = "bounce unavailable: the bounce's code could not be loaded"

/**
 * Turns bouncing light on or off during the session (the host's word, `asked`). Off, the pool stops being traced and read,
 * and is kept; on again, it is rigged at the next image that carries a lamp, a sky light or an emissive surface (`ensureBounce`) or
 * read again as it stands — no program, table or pool is rebuilt either way. The bounce module's stop is what gives the pool back
 * (`releaseBounce`). On after the first image with no probes standing, the session wakes for their rig (`wakeForRig`): its word reads
 * off from now, never a bounce with nothing to bounce by.
 */
export function setWebgpuBounce(rt: WebgpuPagesRuntime, on: boolean) {
  const { bounce } = rt
  if (bounce.asked === on) return
  bounce.asked = on
  if (on && bounce.reason === BOUNCE_OFF) bounce.reason = null
  if (on) wakeForRig(rt)
  rt.run.gate.resourcesChanged(CAUSE.bounceSwitched)
}

/**
 * A rig owed after the session's first image (`run.frame`, `bounceRigOwed`) with none in place — no probes, none being made —
 * wakes the session for it (`WebgpuBounceState.waking`): its images are the module off's until the probes and what its gather reads
 * stand (`wakeBounce`), never one bounced before them. Whatever made the bounce wanted: the host's word with the code loaded
 * (`setWebgpuBounce`), a view that draws light after one that drew none, a lamp, a sky light or a surface that gives light come
 * after the first image (`askBounce`, at each frame's entry); the module's start wakes it through its stop (`releaseBounce`). The
 * first image is drawn as it always was, its probes asked by the preparation.
 */
function wakeForRig(rt: WebgpuPagesRuntime, owed = bounceRigOwed(rt)) {
  if (rt.run.frame > 0 && !rt.bounce.pending && owed) rt.bounce.waking = true
}

/** The bounce's refusal forgotten at its module's stop (`releaseBounce`): a rig the device refused, or one whose inputs were
 *  missing, is tried again once the module starts; the host's word off stays said. */
export function forgetBounceRefusal(bounce: WebgpuPagesRuntime['bounce']) {
  if (bounce.reason !== BOUNCE_OFF) bounce.reason = null
}

/** Why the bounce cannot be rigged yet, or null: the host switched it off, the lamps are not in their buffer, the deferred lighting is not made. */
function missingInput(rt: WebgpuPagesRuntime) {
  if (!rt.bounce.asked) return BOUNCE_OFF
  if (!rt.lights.buffer) return 'the declared-light buffer is unavailable'
  if (!rt.gpu.deferred) return 'the deferred lighting is unavailable'
  return null
}

/**
 * Rigs bouncing light at the first image that carries a declared lamp, a sky light that lights the world or a surface that gives light (`bounceHasLight`), and records why when it cannot
 * (`missingInput`). Nothing is made before: a scene with none of them bounces nothing (`BOUNCE_APPROXIMATIONS`). Everything is optional: a device that refuses the pass or a host that does not want it keep a correct image and a declared missing capability.
 */
export function ensureBounce(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { bounce } = rt
  if (bounce.probes || bounce.pending || bounce.reason) return
  const missing = missingInput(rt)
  // A raw view rigs no probe, as its row asks nothing (`drawsLit`, `askSlotPrograms`), and records
  // no input it lacks — a lit view may find it —; the host's word off is said whatever the view.
  if (!drawsLit(rt.run.diagnostic) && missing !== BOUNCE_OFF) return
  if (!missing) return rig(rt, device)
  bounce.reason = missing
  publish(rt)
}

/** The boxes of the placements the running cut holds, read at each sync: a cut a growth or a
 *  compaction made in its stead is the one followed (`adoptCut`). None between two cuts. */
const runningBoxes = (rt: WebgpuPagesRuntime) =>
  rt.run.gpuSelection?.placementBoxes() ?? NO_PLACEMENT_BOXES

/** The probes' pool, allocated over the extent of the placements, its levels following the eye; the
 *  rays march the world field. Made by the bounce's code (`bounceCode`): none while it is
 *  absent — its arrival asks the rig again at the next frame's entry (`askBounce`, its ask). The probes follow the placements of the cut that runs,
 *  read through the runtime (`runningBoxes`): no closure names the cut they were rigged over —
 *  every closure made here shares one scope, so one that named it kept it, and with it each of its
 *  tables, destroyed when a cut replaced it, for the session's life, while the probes followed its
 *  boxes, which no move reached any more. */
function rig(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { bounce, lights } = rt
  // The placements' extent is the cut's: rigged at the first image that has one.
  const selection = rt.run.gpuSelection
  const code = bounceCode(rt)
  if (!code) return codeRefused(rt)
  if (!selection) return
  selection.placementBoxes()
  const rigging = code
    .createGpuBounceProbes(
      device,
      selection.placementExtent(),
      { boxes: () => runningBoxes(rt) },
      () => lights.buffer!,
      () => viewProbeSettingsOf(rt),
      { phase: () => lightingPhase(rt), ordered: !!rt.context.reference },
    )
    .then((probes) => {
      // Made for a device that is gone, or for a bounce its module's stop gave back meanwhile (`releaseBounce`): kept by none.
      if (rt.gpu.device !== device || bounce.pending !== rigging) {
        probes.dispose()
        forget()
        return
      }
      bounce.probes = probes
      grantCapability(rt.capabilities, BOUNCE_CAPABILITY)
      rt.run.gate.resourcesChanged(CAUSE.viewProbes)
      publish(rt)
    })
    .catch((error: unknown) => {
      if (rt.gpu.device !== device || bounce.pending !== rigging) return forget()
      bounce.reason = `bounce unavailable: ${String(error)}`
      rt.diag.diagnosticFailure('bounce-unavailable', error)
      publish(rt)
    })
  /** The rigging made for a device that is gone leaves no trace: the next entry rigs again on the device it finds. */
  const forget = () => {
    if (bounce.pending === rigging) bounce.pending = undefined
  }
  // The images go on while it is made: the bounce shows once the probes land, which is a resource change, and the view is held after (`unsettled`: `bounceProbes`).
  bounce.pending = rigging
}

/** The probes' rig met no code: where its family's round was refused (`bounceCodeRefused`) while the module runs, that is told once,
 *  as the rig's own refusal (`bounce-unavailable`), and kept as the reason until a later round's code arrives, whose ask forgets it and
 *  rigs (`askBounce`); while the code is on its way, or the module is off — no code is read then, whatever its family's round did —,
 *  nothing. */
function codeRefused(rt: WebgpuPagesRuntime) {
  if (rt.bounce.reason || !bounceRuns(rt.context) || !bounceCodeRefused()) return
  rt.bounce.reason = CODE_REFUSED
  rt.diag.diagnosticFailure('bounce-unavailable', CODE_REFUSED)
  publish(rt)
}

/**
 * At a frame's entry, the bounce rigged as soon as its inputs exist: a lamp in the light buffer on the GPU, a sky light or a surface that gives light (`bounceHasLight`), the deferred lighting, the cut. Asked before the image that carries
 * what rigs it is encoded, so that no image is drawn while the probes are made. It records no refusal: what is missing now arrives with a later image.
 * Asked by the bounce's code alone, once it arrived: a refusal of an earlier round of that code (`codeRefused`) no longer stands, and is
 * forgotten first, so the probes are rigged by the code that came; after the first image, the session wakes for the rig it owes
 * (`wakeForRig`), before the image is encoded.
 */
export function askBounce(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { bounce } = rt
  if (bounce.reason === CODE_REFUSED) bounce.reason = null
  // Read once: the wake below moves none of what it reads.
  const owed = bounceRigOwed(rt)
  wakeForRig(rt, owed)
  if (owed && !bounce.pending && !missingInput(rt)) rig(rt, device)
}

/**
 * A bounce module started after the session's preparation read it off, or after its stop gave back what the bounce held, or a
 * code that had not arrived as the preparation ended, or a rig owed after the first image (`WebgpuBounceState.waking`), woken once its code holds what its images
 * bounce by — the probes rigged, or none owed (`bounceRigOwed`): a rig refused (`reason`, which owes none: `bounceHasLight`), no lamp, sky
 * light nor surface that gives light, a view that draws none, the host's word off —, and what the image's
 * gather reads answered (`kernelsAnswered`: the view probes' kernels, the diffuse grid's probes, the reservoirs' kernels, asked by
 * its ask, `askViewProbes`, `askGatherAhead`). The images before drew the module
 * off's, no frame held; the waking is told once, as a resource change, so a view at rest draws again, bounced. Asked by the bounce's
 * code at each frame's entry, after the rig and the kernels it asks (`askBounce`): nothing where the session is not waking.
 */
export function wakeBounce(rt: WebgpuPagesRuntime, kernelsAnswered: boolean) {
  const { bounce } = rt
  if (!bounce.waking || !kernelsAnswered || !bounceRuns(rt.context)) return
  if (bounceRigOwed(rt)) return
  bounce.waking = false
  if (bounce.asked) rt.run.gate.resourcesChanged(CAUSE.bounceSwitched)
}

/** What the bounce actually obtained: placements, grid, budget. Never an estimate. */
function publish(rt: WebgpuPagesRuntime) {
  const { bounce, diag } = rt,
    probes = bounce.probes
  diag.engineDiagnostic('bounce-lighting', 'Bouncing light rigged', {
    version: 2,
    settings: { ...BOUNCE_SETTINGS },
    placements: probes?.placements() ?? null,
    cascadeLevels: probes?.cascades.levels.length ?? null,
    cascadeSize: probes?.cascades.size ?? null,
    cascadeSpacings: probes?.cascades.levels.map((level) => level.spacing) ?? null,
    // The pool, and what it holds now: probes alive, the marks the pool had no probe left for.
    probes: probes?.cascades.probes ?? null,
    liveProbes: probes?.stats.live ?? null,
    refusedMarks: probes?.stats.refused ?? null,
    tableBytes: probes?.bytes ?? null,
    // The probes a frame traces, those never traced first, and the last duration of the pass.
    probesPerFrame: viewProbeSettingsOf(rt).cache.budget,
    passMs: probes ? bounce.passMs : null,
    unavailable: bounce.reason,
    approximations: BOUNCE_APPROXIMATIONS,
  })
}

/** Probes follow the placements: the first image after one moved or arrived restarts the series
 *  (`modules/bounce/probes/probeSync.ts`). One look at the scene's revision when nothing was written. */
export function syncBouncePlacements(rt: WebgpuPagesRuntime) {
  const { probes } = rt.bounce
  if (!probes) return
  const epoch = rt.run.gate.revisions.scene
  if (rt.bounce.sceneEpoch === epoch) return
  rt.bounce.sceneEpoch = epoch
  // The volume's own cache reads no placements of its own: it follows the moves the world's probes saw.
  if (probes.sync()) {
    bounceCode(rt)?.restartTranslucencyCache(rt.bounce)
    restartDiffuseGrid(rt.bounce)
  }
}
