// The layers' motion pass run on the stand-in device (`drawBlendPass`, `drawLayerMotion`,
// `layerMotionPass`): a scene of blend items whose plan is built as prepare builds it, the program's
// pipelines stood in for — the colour's by cull, the motion's given (`blendPass.fixture.ts`) —, a
// temporal pass with a history, and the velocity stage's verdict on each image.
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { surfaceOf } from '../geometry/pages/surface.ts'
import { drawBlendPass } from './draw.ts'
import { blendPassRuntime, plannedBlend } from './blendPass.fixture.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commandArgs } from '../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { writtenBytes } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { createTaaFrameState } from '../post/taa/frameState.ts'
import {
  createLayerMotionTarget,
  heldLayerMotion,
  layerMotionThisImage,
} from './layerMotionHeld.ts'
import { BLEND_LAYER_MOTION_PASS, TRANSPARENTS_PASS } from '../diagnostic/time/stage/passLabels.ts'
import type { DrawViews } from './expand/expansionViews.ts'
import type { RankedPipelines } from './stagePipelines.ts'

/** The pipeline the stood-in motion stage draws every rank with. */
const MOVED = 'moved' as unknown as GPURenderPipeline
/** The motion's pipelines, ready: every rank's `MOVED`. */
const READY: RankedPipelines = { at: () => MOVED }

/** A blend item seen from its front, at `x` along the world's x axis. */
export const layerAt = (x: number) => {
  const matrix = new Matrix4()
  matrix.makeTranslation(x, 0, -5)
  return { surface: surfaceOf(G.basicSurface({ side: G.FRONT_SIDE })), matrix }
}

/** The views of the draw: the colour's every layer, the responsiveness's none (no layer marks one). */
export const COLOUR_ONLY: DrawViews = { colour: 0, responsive: -1 }

const identity = () => Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

/** A view of `items` whose motion pipelines `movedOn` makes on the device, its images drawn one by one
 *  (`image`). */
export function layerMotionScene(
  items: ReturnType<typeof layerAt>[],
  movedOn: (device: GPUDevice) => RankedPipelines = () => READY,
) {
  installGpuGlobals()
  const kit = fakeDevice()
  const moved = movedOn(kit.device)
  const blendState = plannedBlend(kit.device, items)
  // The cut's poses now and as the last drawn frame drew them, which the pass's vertex stage reads.
  const poses = kit.device
    .createTexture({
      label: 'Trillion3D DAG worlds',
      size: [8, 1, 1],
      format: 'rgba32uint',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView({ dimension: '2d-array' })
  const temporal = Object.assign(createTaaFrameState(), { hasHistory: true, seen: 0 })
  temporal.before = { viewProjection: identity(), eye: new Float64Array(3), image: 0 }
  const velocity = { measured: true, still: false }
  const rt = blendPassRuntime(kit.device, blendState, {
    setup: { viewport: [8, 8] },
    capture: { capturing: true },
    pipelines: { moved },
    gpu: {
      // The targets allocated larger than this image draws at, the layers' motion target among them
      // (`buildTargets`).
      allocatedSize: [16, 16],
      layerMotion: createLayerMotionTarget(kit.device, 16, 16),
      targetBytes: 0,
      temporalLevel: 'high',
      temporal: { frame: temporal },
      velocity,
    },
    view: { scale: { bounds: { min: 1, max: 1 } } },
    run: {
      frame: 0,
      gate: { cam: { viewProjection: identity(), eye: [0, 0, 0] } },
      gpuSelection: { worlds: poses, previous: poses },
    },
  })

  /** The writes of the view's layers' motion uniform since the write `from`, their bytes. */
  const viewWrites = (from: number) =>
    kit.writes
      .slice(from)
      .filter(
        ({ buffer }) => (buffer as { label?: string }).label === 'Trillion3D layers motion view',
      )
      .map((write) => writtenBytes(write).byteLength)
  /** The words a buffer of the view's layers' motion holds: none before it is made. */
  const held = (buffer: GPUBuffer | undefined) =>
    buffer && new Float32Array((buffer as unknown as { data: Uint8Array }).data.slice().buffer)

  return {
    rt,
    kit,
    items,
    /** Draws the next image's layers with `views`, the velocity stage finding it `still` or not, the
     *  draw the temporal pass reads where `motion` (`encodeBlend.ts`: one such draw an image): the
     *  drawIndirect offsets of each pass begun, the view's uniform as the device holds it, the bytes
     *  of its writes this image, and whether the temporal pass follows the layers' motion. The
     *  temporal pass then keeps the image as the history's. */
    image(views: DrawViews = COLOUR_ONLY, still = false, motion = true) {
      rt.run.frame++
      velocity.still = still
      const passes = kit.passes.length,
        writes = kit.writes.length
      drawBlendPass(rt, kit.device, kit.device.createCommandEncoder(), undefined, views, motion)
      const drawn = kit.passes.slice(passes)
      const offsets = (label: string) =>
        drawn
          .filter((pass) => pass.label === label)
          .map(({ commands }) => commandArgs(commands, 'drawIndirect').map(([, offset]) => offset))
      const result = {
        motionPasses: offsets(BLEND_LAYER_MOTION_PASS),
        colourPasses: offsets(TRANSPARENTS_PASS),
        view: held(heldLayerMotion.get(rt.gpu)?.view),
        written: viewWrites(writes),
        followed: layerMotionThisImage(rt) !== undefined,
      }
      temporal.seen = rt.run.frame
      return result
    },
  }
}
