import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import {
  cubeCaptureSide,
  type CubeCaptureSettings,
} from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import type { ResolvedCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import type { ViewOverrides } from '../../frame/backend/state/viewOverrides.ts'
import type { SceneCaptureHost } from '../sky/engine.ts'
import { faceViewCamera, filter, mipChain, writeBlock } from '../sky/skyLight/engine.ts'
import { BLOCK_STRIDE, CUBE_FACES } from '../sky/read/engine.ts'
import { encodeCaptureDiffuse } from './captureDiffuse.ts'
import { retryable } from '../../frame/io/captureSlot.ts'
import type { RunEnd } from './captureRun.ts'
import { CAPTURE_COPY_LAYOUT } from './captureWgsl.ts'
import { putVec4 } from '../../gpu/core/fieldLayout.ts'
import { CAPTURE_DIFFUSE_RESULT_MIPS } from '../../lighting/cubeCapture/layout.ts'
import {
  beginDrawing,
  captureEye,
  cubeMade,
  drawingRefused,
  captureKey,
  settleDrawn,
  sightLanded,
  type Begun,
  type CaptureHeld,
} from './schedule.ts'
import { encodeSeenRead, landSeen } from './seenRead.ts'
import { readbackFlying } from '../../gpu/core/readbackLandings.ts'
import type { CaptureTargets } from './targets.ts'
import { copyDistances } from './distances.ts'
import type { CaptureRun, CaptureState } from './captureState.ts'

/**
 * HOW A CUBE CAPTURE IS DRAWN (`capture.ts` runs it): its faces drawn aside (`captureHdrViews`, the sky light's own way of capturing a
 * scene), each copied into the scratch cube with the alpha the sky light's distance threshold gives it and the distance each texel saw
 * (`copyFace`), then, once the six are there, the mips, the filter, the distances and the diffuse light written into the capture's layer
 * of the cube arrays the lighting reads (`finish`). A capture due by its key is drawn whole, its six faces in one run (`capture`); one a
 * change of the scene reached, a face a run (`redoFace`): its layer is read as it was until the sixth.
 */

/** The overrides of the views a capture draws: lit by the scene's lights and the sky light, every surface rough, no traced reflection, no
 *  particle nor light shaft; the light patterns where the setting says. */
const captureOverrides = (settings: CubeCaptureSettings): ViewOverrides => ({
  skyLighting: true,
  lighting: true,
  reflections: false,
  roughness: { min: 1, range: 0 },
  particles: false,
  lightShafts: false,
  lightPatterns: settings.cubeCaptureLightPatterns,
  post: false,
  staticSceneOnly: false,
  lodScale: 1,
  cubeCapture: true,
})

/** The face copy's parameters for face `face` of `t`, written into its block: the depth's fade to the sky and whether the face has a
 *  depth, the near plane, the texel size and the part of the lit image drawn; the block's offset. */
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
  putVec4(copyUints, flags, fade ? 1 : 0, depth ? 1 : 0, 0, 0)
  const near = run.settings.cubeCaptureNearPlane
  putVec4(copyWords, depthAt, near, run.skyDistance ?? 0, 1 / t.side, 0)
  putVec4(copyWords, image, drawn[0] / allocated[0], drawn[1] / allocated[1], 1, 1)
  const offset = face * BLOCK_STRIDE
  writeBlock(s.device, t.blocks.copy, offset, copyWords)
  return offset
}

/** The face copy: a face of the captured cube written from the lit image, its alpha from the depth, and the face of its distances. */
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
    { label: 'Trillion3D cube capture copy', colorAttachments: t.copyTargets[face] },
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
      t.groups.copy,
    ],
    undefined,
    undefined,
    [offset],
  )
}

/** Whether the cubes `run` makes in `t` hold the capture's diffuse light. */
const holdsDiffuse = (t: CaptureTargets, run: CaptureRun) =>
  run.settings.cubeCaptureDiffuse && t.resultMips.length === CAPTURE_DIFFUSE_RESULT_MIPS

/** The mips, the filter and the diffuse light of the captured cube into capture layer `layer`, and its distances, in one submit, with
 *  the read-back of what it saw (`encodeSeenRead`). */
function finish(s: CaptureState, t: CaptureTargets, layer: number, run: CaptureRun) {
  const { device, stage } = s
  const encoder = device.createCommandEncoder({ label: 'Trillion3D cube capture' })
  stage.slot = 0
  stage.steps.begin(encoder)
  mipChain(stage, t)
  filter(stage, t, layer, 0, t.mips - 1, 0, CUBE_FACES)
  stage.steps.end()
  copyDistances(encoder, t.distance, t.side, layer)
  if (holdsDiffuse(t, run))
    encodeCaptureDiffuse(s.own, encoder, t, layer, run.settings.cubeCaptureDiffuseReference)
  const read = encodeSeenRead(device, s.own, encoder, t, s.seenReads, layer)
  device.queue.submit([encoder.finish()])
  return read
}

/** The capture `c`, held as `at`, made from the faces in the scratch cube of `t`, its drawing begun
 *  as `begun`: its cube written, it is no longer stale unless a change reached it since
 *  (`settleDrawn`), and what it saw read back (`landSeen`). */
function made(
  s: CaptureState,
  t: CaptureTargets,
  c: ResolvedCubeCapture,
  at: CaptureHeld,
  begun: Begun,
  run: CaptureRun,
) {
  const read = finish(s, t, at.layer, run)
  cubeMade(at, begun)
  at.diffuse = holdsDiffuse(t, run)
  const landed = (seen: Parameters<typeof sightLanded>[1]) =>
    sightLanded(at, seen, s.look, c, s.latest?.captures ?? [c], begun.drawing)
  // Counted on the session till it lands: a reference capture's frames wait for it (`readbacksLanded`).
  if (read)
    readbackFlying(
      s.device,
      landSeen(
        read,
        at.layer,
        s.seenReads,
        at,
        captureEye(c),
        () => !s.disposed && s.held.get(c.id) === at,
        landed,
      ),
    )
  else {
    // Its layer's read-back still in flight, of the cube before: none for this one, its reach standing in.
    at.seenAsked++
    landed(undefined)
  }
  s.version++
  return 'made' as const
}

/** The faces `cameras` look at drawn aside at the run's supersampled side, the camera of rank `k`
 *  copied into the face `first + k` of the scratch cube of `t`, none once the state is disposed. */
function drawnAside(
  s: CaptureState,
  host: SceneCaptureHost,
  run: CaptureRun,
  t: CaptureTargets,
  cameras: ReturnType<typeof faceViewCamera>[],
  first: number,
) {
  return host.captureHdrViews({
    size: cubeCaptureSide(run.settings) * run.settings.cubeCaptureSupersample,
    cameras,
    overrides: captureOverrides(run.settings),
    copy: (encoder, lit, drawn, allocated, k, depth) => {
      if (!s.disposed) copyFace(s, encoder, t, lit, depth, drawn, allocated, first + k, run)
    },
  })
}

/** Draws the capture `c` aside and makes its cube; how it ended (`RunEnd`). */
export async function capture(
  s: CaptureState,
  host: SceneCaptureHost,
  c: ResolvedCubeCapture,
  run: CaptureRun,
): Promise<RunEnd> {
  const t = s.targets!
  const at = s.held.get(c.id)!
  const eye = captureEye(c)
  const near = run.settings.cubeCaptureNearPlane
  const key = captureKey(c, run.settings, run.skyDistance)
  // The scene is drawn as it stands now, over the scratch cube: a capture redone stops, and a change
  // from here on asks this one again (`settleDrawn`).
  s.redo = undefined
  const begun = beginDrawing(at, s.look)
  const { asks } = at
  // The key it is made with, none where the host asked it again meanwhile: it is due once more.
  const drawnKey = () => (at.asks === asks ? key : '')
  try {
    const cameras = Array.from({ length: CUBE_FACES }, (_, face) => faceViewCamera(face, eye, near))
    await drawnAside(s, host, run, t, cameras, 0)
    // The cube array was made again while the faces were drawn: this capture's layer is another's now.
    if (s.disposed || s.targets !== t || s.held.get(c.id) !== at) return 'moved'
    // Seen from another point, or with other faces: what it saw before says nothing of it.
    if (at.key !== key) at.seen = undefined
    at.key = drawnKey()
    at.done = true
    return made(s, t, c, at, begun, run)
  } catch (error) {
    if (retryable(error)) return 'waits'
    at.key = drawnKey()
    settleDrawn(at, begun.look)
    drawingRefused(at, s.look, c, s.latest?.captures ?? [c], begun.drawing)
    s.version++
    s.told.failed(error)
    return 'moved'
  }
}

/** The redo of `c` under way, or a new one from its first face, begun at this look: a change from
 *  here on asks it again once this one is whole (`settleDrawn`). */
function redoOf(s: CaptureState, c: ResolvedCubeCapture) {
  const at = s.held.get(c.id)!
  const t = s.targets!
  const { redo } = s
  if (redo && redo.at === at && redo.targets === t) return redo
  return (s.redo = { id: c.id, at, targets: t, face: 0, begun: beginDrawing(at, s.look) })
}

/** Draws the next face of the capture `c` a change of the scene reached, aside, into the scratch cube;
 *  the sixth makes its cube, the lighting reading the one before till then. How it ended: `drawn`
 *  before the sixth (`RunEnd`). */
export async function redoFace(
  s: CaptureState,
  host: SceneCaptureHost,
  c: ResolvedCubeCapture,
  run: CaptureRun,
): Promise<RunEnd> {
  const redo = redoOf(s, c)
  const { at, targets: t, face } = redo
  const near = run.settings.cubeCaptureNearPlane
  try {
    await drawnAside(s, host, run, t, [faceViewCamera(face, captureEye(c), near)], face)
    // The cube array made again, the capture gone or drawn whole meanwhile: the faces drawn are no longer this redo's.
    if (s.disposed || s.redo !== redo || s.targets !== t || s.held.get(c.id) !== at) return 'moved'
    if (++redo.face < CUBE_FACES) return 'drawn'
    s.redo = undefined
    return made(s, t, c, at, redo.begun, run)
  } catch (error) {
    if (retryable(error)) return 'waits'
    // Refused for good: asked again only by a change since it began.
    s.redo = undefined
    settleDrawn(at, redo.begun.look)
    drawingRefused(at, s.look, c, s.latest?.captures ?? [c], redo.begun.drawing)
    s.told.failed(error)
    return 'moved'
  }
}
