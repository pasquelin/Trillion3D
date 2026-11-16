import { clamp, clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import {
  reflectionCaptureSide,
  type ReflectionCaptureSettings,
} from '../../../../sdk-core/src/contracts/reflectionCaptureOptions.ts'
import type { ResolvedReflectionCapture } from '../../../../sdk-core/src/scene/reflectionCapture/contracts.ts'
import type { ViewOverrides } from '../../frame/backend/state/viewOverrides.ts'
import type { SceneCaptureHost } from '../sky/engine.ts'
import {
  createFilterStage,
  faceViewCamera,
  filter,
  mipChain,
  writeBlock,
  type FilterStage,
} from '../sky/skyLight/engine.ts'
import { BLOCK_STRIDE, CUBE_FACES } from '../sky/read/engine.ts'
import { encodeCaptureDiffuse } from './captureDiffuse.ts'
import {
  holdReflectionCaptureRead,
  reflectionCaptureStandInCube,
} from '../../lighting/reflectionCapture/captureRead.ts'
import { retryable } from '../../frame/io/captureSlot.ts'
import { tellRunEnd, type ReflectionCaptureHearers, type RunEnd } from './captureRun.ts'
import { CAPTURE_COPY_LAYOUT } from './captureWgsl.ts'
import {
  MAX_REFLECTION_CAPTURES,
  CAPTURE_BLOCK_WORDS,
  CAPTURE_DIFFUSE_RESULT_MIPS,
  CAPTURE_HEADER_WORDS,
  CAPTURE_RECORD_WORDS,
} from '../../lighting/reflectionCapture/layout.ts'
import { createReflectionCapturePipelines } from './pipelines.ts'
import { packReflectionCaptures, reflectionCaptureSorted } from './records.ts'
import {
  captureEye,
  captureKey,
  firstDue,
  lookAtCaptures,
  recaptureAll,
  type CaptureHeld,
} from './schedule.ts'
import { createCaptureTargets, type CaptureTargets } from './targets.ts'

/**
 * THE REFLECTION CAPTURES OF A SCENE, made and kept: each captured from its point by drawing the scene aside through the six faces of a
 * cube (`captureHdrViews`, the sky light's own way of capturing a scene), the faces copied with the alpha the sky light's distance threshold gives
 * them (`copyCaptureFaceMain`), the mips made and the cube filtered by roughness with the sky light's programs, into the layer of the capture
 * in one cube array; with the diffuse light on, its four smallest mips then hold the capture's diffuse light, summed into harmonics and
 * evaluated, or convolved exhaustively. The records of the captures that are made are written, in the order they are composited, for the lighting
 * to read (`read`). Captures are made between two frames, one at a time, as the sky light's scene is: `due` looks at the scene's captures once
 * a frame, `run` draws the first that is due, `recapture` asks every one again.
 */

/** The overrides of the views a capture draws: lit by the scene's lights and the sky light, every surface rough, no traced reflection, no
 *  particle nor light shaft; the light functions where the setting says. */
const captureOverrides = (settings: ReflectionCaptureSettings): ViewOverrides => ({
  skyLighting: true,
  lighting: true,
  reflections: false,
  roughness: { min: 1, range: 0 },
  particles: false,
  lightShafts: false,
  lightFunctions: settings.reflectionCaptureLightFunctions,
  post: false,
  staticSceneOnly: false,
  lodScale: 1,
  reflectionCapture: true,
})

/** What `run` is told besides the host: the scene's captures, the settings, and the distance in metres past which the capture holds the sky
 *  (the sky light's threshold) where a sky light that is not static shines, else none. */
export interface CaptureRun {
  /** The store's revision: the records are written again when it moves. */
  readonly revision: number
  readonly captures: readonly ResolvedReflectionCapture[]
  readonly settings: ReflectionCaptureSettings
  readonly skyDistance?: number
}

/** Whether a pipeline is compiled: a module's predicate, a look at the captures making none. */
const isCompiled = (pipeline: { readonly ready: boolean }) => pipeline.ready

/** What the captures hold: their programs and the filter stage of the sky light's, the captures by id, the records' buffer and their
 *  words, the face copy's words, the depth bound where a face has none, the cube array, and where the runs and the looks stand. */
interface CaptureState {
  readonly device: GPUDevice
  readonly told: ReflectionCaptureHearers
  readonly own: ReturnType<typeof createReflectionCapturePipelines>
  readonly stage: FilterStage
  readonly held: Map<string, CaptureHeld>
  readonly sampler: ReturnType<typeof postSamplers>
  readonly block: GPUBuffer
  readonly words: Float32Array
  readonly copyWords: Float32Array
  readonly copyUints: Uint32Array
  readonly noDepth: GPUTexture
  /** The view of `noDepth` a face with no depth binds, made with it. */
  readonly noDepthView: GPUTextureView
  targets: CaptureTargets | undefined
  running: boolean
  /** Set by `dispose`: a capture still drawing leaves the buffers it freed alone. */
  disposed: boolean
  /** What the records were last written for: the store's revision and `version`, which moves when a capture is made or lost. */
  written: string
  version: number
  /** The run of the last look at the captures, the `version` it saw, and how many it found due. */
  looked: CaptureRun | undefined
  lookedVersion: number
  dueCount: number
  latest: CaptureRun | undefined
}

/** The captures' state as they start: their programs, buffers and textures made, no cube array, nothing looked at. */
function captureState(device: GPUDevice, told: ReflectionCaptureHearers): CaptureState {
  const own = createReflectionCapturePipelines(device, told.failed, told.landed)
  const stage: FilterStage = createFilterStage(device, own.cube.pipelines)
  const held = new Map<string, CaptureHeld>()
  const sampler = postSamplers(device)
  const block = device.createBuffer({
    label: 'Trillion3D reflection capture records',
    size: CAPTURE_BLOCK_WORDS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const words = new Float32Array(CAPTURE_BLOCK_WORDS)
  const copyWords = new Float32Array(CAPTURE_COPY_LAYOUT.words)
  const copyUints = new Uint32Array(copyWords.buffer)
  const noDepth = device.createTexture({
    label: 'Trillion3D reflection capture no depth',
    size: { width: 1, height: 1 },
    format: 'depth32float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  return {
    device,
    told,
    own,
    stage,
    held,
    sampler,
    block,
    words,
    copyWords,
    copyUints,
    noDepth,
    noDepthView: noDepth.createView(),
    targets: undefined,
    running: false,
    disposed: false,
    written: '',
    version: 0,
    looked: undefined,
    lookedVersion: 0,
    dueCount: 0,
    latest: undefined,
  }
}

/** The set the lighting reads: the cube array `cube`, the sampler and the records. */
const holdRead = ({ device, sampler, block }: CaptureState, cube: GPUTextureView) =>
  holdReflectionCaptureRead(device, { cube, sampler: sampler.mipped, block })

/** How many captures a cube array of the device holds: six layers a capture. */
const capacity = (device: GPUDevice) =>
  clampLowWins(
    Math.floor(device.limits.maxTextureArrayLayers / CUBE_FACES),
    1,
    MAX_REFLECTION_CAPTURES,
  )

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
  }
  s.version++
  const made = createCaptureTargets(s.device, s.own, side, Math.max(room, targets?.capacity ?? 0))
  s.targets = made
  holdRead(s, made.cubes)
  return made
}

/** Writes the records of the captures that are made, in their compositing order, once their set or their numbers changed. */
function writeRecords(s: CaptureState, run: CaptureRun) {
  const { held } = s
  const diffuseOn =
    run.settings.reflectionCaptureDiffuse &&
    run.captures.every(
      (c) =>
        !held.get(c.id)?.done ||
        held.get(c.id)!.key === captureKey(c, run.settings, run.skyDistance),
    )
  const key = `${run.revision}|${s.version}|${diffuseOn}`
  if (key === s.written) return
  s.written = key
  const made = reflectionCaptureSorted(run.captures.filter((c) => held.get(c.id)?.done))
  const layers = new Map([...held].map(([id, h]) => [id, h.layer]))
  packReflectionCaptures(s.words, made, layers, (s.targets?.mips ?? 1) - 1, diffuseOn)
  s.device.queue.writeBuffer(
    s.block,
    0,
    s.words.buffer,
    0,
    (CAPTURE_HEADER_WORDS + made.length * CAPTURE_RECORD_WORDS) * 4,
  )
}

/** The face copy's parameters for face `face` of `t`, written into its block: the depth's fade to the sky, the near plane, the texel
 *  size and the part of the lit image drawn; the block's offset. */
function writeCopyBlock(
  s: CaptureState,
  t: CaptureTargets,
  depth: GPUTextureView | undefined,
  drawn: readonly number[],
  allocated: readonly number[],
  face: number,
  run: CaptureRun,
) {
  const { copyWords, copyUints } = s
  const { flags, depth: depthAt, image } = CAPTURE_COPY_LAYOUT.at
  const fade = run.skyDistance !== undefined && depth !== undefined
  copyUints[flags] = fade ? 1 : 0
  copyUints[flags + 1] = 0
  copyUints[flags + 2] = 0
  copyUints[flags + 3] = 0
  copyWords[depthAt] = run.settings.reflectionCaptureNearPlane
  copyWords[depthAt + 1] = run.skyDistance ?? 0
  copyWords[depthAt + 2] = 1 / t.side
  copyWords[depthAt + 3] = 0
  copyWords[image] = drawn[0] / allocated[0]
  copyWords[image + 1] = drawn[1] / allocated[1]
  copyWords[image + 2] = 1
  copyWords[image + 3] = 1
  const offset = face * BLOCK_STRIDE
  writeBlock(s.device, t.blocks.copy, offset, copyWords)
  return offset
}

/** The face copy: a face of the captured cube written from the lit image, its alpha from the depth. */
function copyFace(
  s: CaptureState,
  encoder: GPUCommandEncoder,
  t: CaptureTargets,
  lit: GPUTextureView,
  depth: GPUTextureView | undefined,
  drawn: readonly number[],
  allocated: readonly number[],
  face: number,
  run: CaptureRun,
) {
  const { device, own } = s
  const offset = writeCopyBlock(s, t, depth, drawn, allocated, face, run)
  drawFullscreenTriangle(
    encoder,
    {
      label: 'Trillion3D reflection capture copy',
      colorAttachments: [
        {
          view: t.faceTargets[face],
          loadOp: 'clear',
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          storeOp: 'store',
        },
      ],
    },
    own.copy.get(),
    [
      device.createBindGroup({
        layout: own.layouts.scene,
        entries: [
          { binding: 0, resource: lit },
          { binding: 1, resource: s.sampler.clamped },
          { binding: 2, resource: depth ?? s.noDepthView },
        ],
      }),
      device.createBindGroup({
        layout: own.layouts.copy,
        entries: [
          {
            binding: 0,
            resource: { buffer: t.blocks.copy, size: CAPTURE_COPY_LAYOUT.words * 4 },
          },
        ],
      }),
    ],
    undefined,
    undefined,
    [offset],
  )
}

/** The mips, the filter and the diffuse light of the captured cube into capture layer `layer`, in one submit. */
function finish(s: CaptureState, t: CaptureTargets, layer: number, run: CaptureRun) {
  const { device, stage } = s
  const encoder = device.createCommandEncoder({ label: 'Trillion3D reflection capture' })
  stage.slot = 0
  stage.steps.begin(encoder)
  mipChain(stage, t)
  filter(stage, t, layer, 0, t.mips - 1, 0, CUBE_FACES)
  stage.steps.end()
  if (run.settings.reflectionCaptureDiffuse && t.resultMips.length === CAPTURE_DIFFUSE_RESULT_MIPS)
    encodeCaptureDiffuse(s.own, encoder, t, layer, run.settings.reflectionCaptureDiffuseReference)
  device.queue.submit([encoder.finish()])
}

/** Draws the capture `c` aside and makes its cube; how it ended (`RunEnd`). */
async function capture(
  s: CaptureState,
  host: SceneCaptureHost,
  c: ResolvedReflectionCapture,
  run: CaptureRun,
): Promise<RunEnd> {
  const side = reflectionCaptureSide(run.settings)
  const t = s.targets!
  const at = s.held.get(c.id)!
  const eye = captureEye(c)
  const near = run.settings.reflectionCaptureNearPlane
  const key = captureKey(c, run.settings, run.skyDistance)
  try {
    await host.captureHdrViews({
      size: side * run.settings.reflectionCaptureSupersample,
      cameras: Array.from({ length: CUBE_FACES }, (_, face) => faceViewCamera(face, eye, near)),
      overrides: captureOverrides(run.settings),
      copy: (encoder, lit, drawn, allocated, face, depth) => {
        if (!s.disposed) copyFace(s, encoder, t, lit, depth, drawn, allocated, face, run)
      },
    })
    // The cube array was made again while the faces were drawn: this capture's layer is another's now.
    if (s.disposed || s.targets !== t || s.held.get(c.id) !== at) return 'moved'
    finish(s, t, at.layer, run)
    at.key = key
    at.done = true
    s.version++
    return 'made'
  } catch (error) {
    if (retryable(error)) return 'waits'
    at.key = key
    s.version++
    s.told.failed(error)
    return 'moved'
  }
}

/** How many captures are made and read. */
const madeCount = (s: CaptureState) => [...s.held.values()].filter((h) => h.done).length

/** Looks at the scene's captures, once a frame: the cube array made for them, the layers given, and the records written for the ones
 *  made. True when a capture is due now. */
function lookAtScene(s: CaptureState, next: CaptureRun) {
  const { held } = s
  s.latest = next
  if (!next.settings.reflectionCaptures || next.captures.length === 0) {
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
    const t = targetsFor(s, reflectionCaptureSide(next.settings), next.captures.length)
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
  return !s.running && s.dueCount > 0 && s.own.all.every(isCompiled)
}

/** Draws the first capture that is due, aside, and makes its cube, then tells how it ended (`tellRunEnd`); awaited after the frame
 *  is submitted. */
async function runFirstDue(s: CaptureState, host: SceneCaptureHost) {
  if (!s.latest || s.running) return
  const next = s.latest
  const first = firstDue(s.held, next.captures, next.settings, next.skyDistance)
  if (!first || !s.targets) return
  s.running = true
  try {
    const end = await capture(s, host, first, next)
    if (s.disposed) return
    // The records follow the captures as they are now, not as they were when this one started.
    const now = s.latest ?? next
    writeRecords(s, now)
    // Between two images, which nothing else may draw again: a still view is told.
    tellRunEnd(end, !!firstDue(s.held, now.captures, now.settings, now.skyDistance), s.told)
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
  holdReflectionCaptureRead(s.device, undefined)
  s.targets?.release(destroy)
  s.targets = undefined
  s.held.clear()
  destroy(s.noDepth)
  destroy(s.block)
}

/** The captures, `told` hearing a refusal, their programs landing, a capture made and a capture
 *  due after a run that made none (`ReflectionCaptureHearers`). */
export function createReflectionCaptures(device: GPUDevice, told: ReflectionCaptureHearers) {
  const s = captureState(device, told)
  holdRead(s, reflectionCaptureStandInCube(device))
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
    /** Lets the captures go (`disposeCaptures`), what they hold given to `destroy`: the retire list, where an image still
     *  being encoded may name it. */
    dispose: (destroy: (held: Held) => void) => disposeCaptures(s, destroy),
  }
}

/** What `createReflectionCaptures` made. */
export type ReflectionCaptures = ReturnType<typeof createReflectionCaptures>
