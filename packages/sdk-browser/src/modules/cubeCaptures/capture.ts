import { clamp, clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { cubeCaptureSide } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import type { ResolvedCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import type { SceneCaptureHost } from '../sky/engine.ts'
import { CUBE_FACES } from '../sky/read/engine.ts'
import {
  holdCubeCaptureRead,
  cubeCaptureStandInCubes,
} from '../../lighting/cubeCapture/captureRead.ts'
import { tellRunEnd, type CubeCaptureHearers } from './captureRun.ts'
import {
  MAX_CUBE_CAPTURES,
  CAPTURE_HEADER_WORDS,
  CAPTURE_RECORD_WORDS,
} from '../../lighting/cubeCapture/layout.ts'
import { packCubeCaptures, cubeCaptureSorted } from './records.ts'
import { lookAtCaptures, markReached, nextToDraw, recaptureAll } from './schedule.ts'
import { createCaptureTargets, type CaptureTargets } from './targets.ts'
import {
  captureState,
  isCompiled,
  isRefused,
  type CaptureRun,
  type CaptureState,
} from './captureState.ts'
import { capture, redoFace } from './captureDraw.ts'
import type { Touched } from './reach.ts'

export type { CaptureRun } from './captureState.ts'

/**
 * THE CUBE CAPTURES OF A SCENE, made and kept: each captured from its point by drawing the scene aside through the six faces of a
 * cube (`captureHdrViews`, the sky light's own way of capturing a scene), the faces copied with the alpha the sky light's distance threshold gives
 * them and the distance each texel saw (`copyCaptureFaceMain`, the distances in a cube array of their own, `targets.ts`), the mips made and the cube filtered by roughness with the sky light's programs, into the layer of the capture
 * in one cube array; with the diffuse light on, its four smallest mips then hold the capture's diffuse light, summed into harmonics and
 * evaluated, or convolved exhaustively. The records of the captures that are made are written, in the order they are composited, for the lighting
 * to read (`read`). Captures are made between two frames, one at a time, as the sky light's scene is: `due` looks at the scene's captures once
 * a frame, `run` draws the first that is due (`captureDraw.ts`), `recapture` asks every one again, and `touched` asks again, a face per
 * image, the ones a change of the scene reached.
 */

/** The set the lighting reads: the cube arrays `cubes` (the colours and the distances), the samplers and the records. */
const holdRead = ({ device, sampler, block }: CaptureState, cubes: CaptureTargets['read']) =>
  holdCubeCaptureRead(device, {
    ...cubes,
    distanceSampler: sampler.point,
    sampler: sampler.mipped,
    block,
  })

/** How many captures a cube array of the device holds: six layers a capture. */
const capacity = (device: GPUDevice) =>
  clampLowWins(Math.floor(device.limits.maxTextureArrayLayers / CUBE_FACES), 1, MAX_CUBE_CAPTURES)

/** The cube array made for the settings' side and the captures' number, or made again when either changed. */
function targetsFor(s: CaptureState, side: number, count: number) {
  const room = clamp(count, 1, capacity(s.device))
  const { targets } = s
  if (targets && targets.side === side && targets.capacity >= room) return targets
  // Retired, not destroyed: an image still being encoded may read the old cube array.
  targets?.release((held) => retire(s.device, held))
  for (const h of s.held.values()) {
    h.key = ''
    h.done = false
    h.stale = false
  }
  s.version++
  const made = createCaptureTargets(s.device, s.own, side, Math.max(room, targets?.capacity ?? 0))
  s.targets = made
  holdRead(s, made.read)
  return made
}

/** Writes the records of the captures that are made, in their compositing order, once their set or their numbers changed. */
function writeRecords(s: CaptureState, run: CaptureRun) {
  const { held } = s
  // A cube asked again stays read, its diffuse light too, until the one that replaces it is made.
  const diffuseOn =
    run.settings.cubeCaptureDiffuse &&
    run.captures.every((c) => !held.get(c.id)?.done || held.get(c.id)!.diffuse)
  const key = `${run.revision}|${s.version}|${diffuseOn}`
  if (key === s.written) return
  s.written = key
  const made = cubeCaptureSorted(run.captures.filter((c) => held.get(c.id)?.done))
  const layers = new Map([...held].map(([id, h]) => [id, h.layer]))
  packCubeCaptures(s.words, made, layers, (s.targets?.mips ?? 1) - 1, diffuseOn)
  s.device.queue.writeBuffer(
    s.block,
    0,
    s.words.buffer,
    0,
    (CAPTURE_HEADER_WORDS + made.length * CAPTURE_RECORD_WORDS) * 4,
  )
}

/** How many captures are made and read. */
const madeCount = (s: CaptureState) => [...s.held.values()].filter((h) => h.done).length

/** Looks at the scene's captures, once a frame: the cube array made for them, the layers given, and the records written for the ones
 *  made. True when a capture is due now. */
function lookAtScene(s: CaptureState, next: CaptureRun) {
  const { held } = s
  s.latest = next
  if (!next.settings.cubeCaptures || next.captures.length === 0) {
    if (held.size) {
      held.clear()
      s.version++
    }
    writeRecords(s, next)
    return false
  }
  // Nothing moved since the last look — the run told is the one told then (`CaptureRun`), and no capture was made or lost —: the same
  // captures are due.
  if (next !== s.looked || s.version !== s.lookedVersion) {
    s.looked = next
    const t = targetsFor(s, cubeCaptureSide(next.settings), next.captures.length)
    s.dueCount = lookAtCaptures(
      held,
      next.captures,
      next.settings,
      t.capacity,
      next.skyDistance,
    ).length
    // The version this look leaves, the cube array made again by it (`targetsFor`) included.
    s.lookedVersion = s.version
    writeRecords(s, next)
  }
  dropEndedRedo(s)
  return !s.running && (s.dueCount > 0 || redoDue(s)) && s.own.all.every(isCompiled)
}

/** A redo whose capture is gone, or whose cube array was made again, holds nothing more. */
function dropEndedRedo(s: CaptureState) {
  if (s.redo && (redoing(s) === undefined || s.redo.targets !== s.targets)) s.redo = undefined
}

/** The capture being redone, while it is the one held under its name (`nextToDraw`'s `redoing`). */
const redoing = ({ redo, held }: CaptureState) =>
  redo && held.get(redo.id) === redo.at ? redo.id : undefined

/** Whether a capture is redone, or one made was reached by a change of the scene (`markReached`): a face is due. */
function redoDue(s: CaptureState) {
  if (redoing(s) !== undefined) return true
  for (const h of s.held.values()) if (h.stale && h.done) return true
  return false
}

/** What the run draws next of `run`'s captures (`nextToDraw`). */
const nextOf = (s: CaptureState, run: CaptureRun) =>
  nextToDraw(s.held, run.captures, run.settings, run.skyDistance, redoing(s), s.lastWhole)

/** Draws the capture due next (`nextOf`), aside — whole, or a face of one a change of the scene reached —, and makes its cube once
 *  whole, then tells how it ended (`tellRunEnd`); awaited after the frame is submitted. */
async function runFirstDue(s: CaptureState, host: SceneCaptureHost) {
  if (!s.latest || s.running) return
  const next = s.latest
  const pick = nextOf(s, next)
  if (!pick || !s.targets) return
  s.running = true
  try {
    s.lastWhole = pick.whole
    const end = await (pick.whole ? capture : redoFace)(s, host, pick.capture, next)
    if (s.disposed) return
    // The records follow the captures as they are now, not as they were when this one started.
    const now = s.latest ?? next
    writeRecords(s, now)
    // Between two images, which nothing else may draw again: a still view is told.
    tellRunEnd(end, !!nextOf(s, now), s.told)
  } finally {
    s.running = false
  }
}

/** A texture or buffer the captures hold, destroyed by whoever lets them go. */
type Held = GPUTexture | GPUBuffer

/** Lets the captures go: the lighting reads none from now on, each texture and buffer of their cube array, records and depth
 *  stand-in given to `destroy` — at once, or retired where an image still being encoded may name it. */
function disposeCaptures(s: CaptureState, destroy: (held: Held) => void) {
  s.disposed = true
  holdCubeCaptureRead(s.device, undefined)
  s.targets?.release(destroy)
  s.targets = undefined
  s.redo = undefined
  s.held.clear()
  for (const buffer of s.seenReads.buffers.values()) destroy(buffer)
  s.seenReads.buffers.clear()
  destroy(s.noDepth)
  destroy(s.block)
}

/** `rested` told once the device refused `pipeline` for good, a refusal that may pass followed to its retry: no capture is made from
 *  then on, and a still view, which no refusal wakes (`followCompile`), draws no image whose look would say so (`whole`). */
function followRefusal(s: CaptureState, pipeline: CaptureState['own']['all'][number]) {
  pipeline.prepare().catch(() => {
    if (s.disposed) return
    if (isRefused(pipeline)) s.told.rested()
    else followRefusal(s, pipeline)
  })
}

/** The captures, `told` hearing a refusal, their programs landing, a capture made and a capture
 *  due after a run that made none (`CubeCaptureHearers`). */
export function createCubeCaptures(device: GPUDevice, told: CubeCaptureHearers) {
  const s = captureState(device, told)
  for (const pipeline of s.own.all) followRefusal(s, pipeline)
  holdRead(s, cubeCaptureStandInCubes(device))
  return {
    /** How many captures are made and read. */
    get made() {
      return madeCount(s)
    },
    /** Looks at the scene's captures, once a frame (`lookAtScene`). True when a capture is due now. */
    due: (next: CaptureRun) => lookAtScene(s, next),
    /** Draws the first capture that is due (`runFirstDue`); awaited after the frame is submitted. */
    run: (host: SceneCaptureHost) => runFirstDue(s, host),
    /** Asks every capture again at the next look. */
    recapture: () => (recaptureAll(s.held), s.version++),
    /** Whether none is due whole after the last look (`lookAtScene`): each was made as last asked, or refused, or their programs are for good. */
    get whole() {
      return s.dueCount === 0 || s.own.all.some(isRefused)
    },
    /** What a change of the scene touched (`Touched`): each of `captures` it reaches is drawn again, a face per image. */
    touched: (t: Touched, captures: readonly ResolvedCubeCapture[]) =>
      markReached(s.held, captures, t, ++s.look),
    /** Lets the captures go (`disposeCaptures`), what they hold given to `destroy`: the retire list, where an image still
     *  being encoded may name it. */
    dispose: (destroy: (held: Held) => void) => disposeCaptures(s, destroy),
  }
}

/** What `createCubeCaptures` made. */
export type CubeCaptures = ReturnType<typeof createCubeCaptures>
