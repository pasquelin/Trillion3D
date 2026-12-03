import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { NEVER_SEEN } from '../../frame/backend/state/previousCamera.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { createProgramGroups } from '../../gpu/bind/programGroups.ts'
import { loadOnlyUsage } from '../../gpu/core/loadOnlyTarget.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { REFLECTION_CENSUS_BYTES, createReflectionCensus } from './census.ts'
import { createFrontLayer, frontLayerBytes } from './frontLayer.ts'
import { createLitImage, litImageBytes } from './litImage.ts'
import {
  REFLECTION_DEPTH_FORMAT,
  createKernelTexture,
  depthBytes,
  gridBytes,
  resolvedBytes,
} from './grids.ts'
import { createReflectionTrace } from './traceState.ts'
import { createReflectionViewWriter, type ReflectionFrame } from './viewWrite.ts'
import { createReflectionSettingsReader } from './settings.ts'
import { LazyComputePass } from '../../gpu/core/lazyComputePass.ts'
import { REFLECTION_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { REFLECTION_VIEW_BYTES } from '../rays/view/viewLayout.ts'
import { REFLECTION_TARGET, REFLECTION_TARGET_LAYERS } from './weight.ts'
import { retire, retireDisposable } from '../../gpu/core/frameRetire.ts'
import { standInTexture } from '../../gpu/core/standIns.ts'
import { VECTOR_FORMAT } from '../../post/taa/velocityWgsl.ts'
import { closureSideBytes, createClosureSides, layersOf } from './closureSides.ts'

/** Bytes a view's reflection holds at `width × height` (`createScreenReflection`): its target, its
 *  lit image — the other of the HDR targets that take turns (`litImageBytes`) —, its grids
 *  (`gridBytes`), the opaque surface's resolved pixels (`resolvedBytes`), the depth it keeps of its last image (`depthBytes`), its uniform and the
 *  transparents' front layer (`frontLayerBytes`, which `blends` sizes) and its census (`census.ts`); the
 *  depth it marches is the Hi-Z's, the front layer's covering depth folded in. For a record of `closures` closures a pixel it holds, for each closure past the first, two more layers
 *  of the target and the closure's own flags, grids and resolved pixels (`closureSideBytes`). */
export function reflectionBytes(
  width: number,
  height: number,
  blends: boolean,
  statistics = false,
  closures = 1,
) {
  const past = Math.max(1, closures) - 1
  return (
    REFLECTION_TARGET.bytes(width, height, true) * (1 + past) +
    past * closureSideBytes(width, height) +
    litImageBytes(width, height) +
    frontLayerBytes(width, height, blends) +
    gridBytes(width, height, true) +
    resolvedBytes(width, height) +
    depthBytes(width, height) +
    REFLECTION_VIEW_BYTES +
    (statistics ? REFLECTION_CENSUS_BYTES : 0)
  )
}

/** The view uniform and the depth the view keeps of its last image. */
function createReflectionTargets(device: GPUDevice, width: number, height: number) {
  const uniform = device.createBuffer({
    label: 'Trillion3D reflection view',
    size: REFLECTION_VIEW_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  // The depth the march walked in the last image the trace kept (`reflectionKeptDepth`, `past.ts`): the opaque one, a covering pane folded over it where the image folds the transparents.
  const depth = createKernelTexture(
    device,
    'Trillion3D reflection depth',
    [width, height],
    REFLECTION_DEPTH_FORMAT,
  )
  return { uniform, depth }
}

/** The reflection target of a record of `closures` closures a pixel, two layers for each (`layersOf`), and the traced reflections of the closures past the first
 *  (`closureSides.ts`); none of them for a record of one closure. */
function createLayeredTarget(device: GPUDevice, width: number, height: number, closures: number) {
  // `COPY_SRC` and `COPY_DST` serve the proof tools, which reread the target and set it first, and the closures' sides (`ClosureSide.copyFirst`),
  // which copy the first closure's two layers into theirs each image until a trace wrote their own (none while no surface has the closure).
  // `RENDER_ATTACHMENT`: the planar reflections are blended over its first layer.
  const target = device.createTexture({
    label: 'Trillion3D reflection',
    size: [width, height, layersOf(REFLECTION_TARGET_LAYERS, closures)],
    format: HDR_FORMAT,
    usage:
      loadOnlyUsage() |
      GPUTextureUsage.COPY_SRC |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.RENDER_ATTACHMENT,
  })
  return {
    closures,
    target,
    targetView: target.createView(),
    past: createClosureSides(device, width, height, closures, target, REFLECTION_TARGET_LAYERS),
  }
}

/** What each image of a reflection writes in place, and the groups it keeps: the reflection group
 *  over the depth it was bound with (`GpuHiz.depth`), the lit image and the lighting's view — two
 *  kept, the two HDR targets taking turns (`reflectionGroup`) —, what the image tells its view, and
 *  the Hi-Z full build's pass. */
function reflectionImageState() {
  return {
    group: { identity: createWebgpuBindIdentity(2), slots: [] as (GPUBindGroup | undefined)[] },
    /** The forward programs' group (`forwardReflectionGroup`). */
    forward: createProgramGroups(),
    /** The view probes' scene stages' group (`reflectionSceneGroup`). */
    scene: createProgramGroups(),
    /** The hit shading's first pass's group (`reflectionHitGroup`). */
    hit: createProgramGroups(),
    frame: {
      viewProjection: viewProj,
      eye: [0, 0, 0],
      size: [0, 0],
      depthDrawn: false,
    } as ReflectionFrame,
    /** The Hi-Z full build's pass (the transparents' fold), timed alone, opened lazily. */
    depthPass: new LazyComputePass(REFLECTION_PASS),
  }
}

/** What the reflections keep of the images they staged: the depth image, the lit image's frame, the cut revision, the turn and the count. */
function reflectionImageCounters(depthView: GPUTextureView) {
  return {
    /** The opaque depth of the image the trace last ran on, written after it (`past.ts`), and that image's rank
     *  (`ReflectionFrame.image`; `NEVER_SEEN` for none): the depth of the lit image held, where the two are the same image. */
    depthView,
    depthImage: NEVER_SEEN,
    /** The number of the engine's image (`WebgpuRun.frame`) the lit image held was drawn at, and the view's explicit cut revision the last
     *  image saw (`ReflectionFrame.historyCut`). */
    litFrame: NEVER_SEEN,
    /** The number of the engine's image the view (`ReflectionFrame`) was last staged at: the passes beside the traces read it only for that image. */
    stagedFrame: NEVER_SEEN,
    revision: undefined as number | undefined,
    /** The reflections' turn (`ReflectionView.temporal`), advanced every image
     *  (`stageReflectionImage`). */
    turn: 0,
    /** How many images the reflections staged (`ReflectionFrame.image`). */
    images: 0,
  }
}

/** The target of a record of the closures a pixel holds and the closures' sides over it
 *  (`createLayeredTarget`), made again when that count changes (`follow`). */
function followedTarget(
  device: GPUDevice,
  width: number,
  height: number,
  blends: boolean,
  statistics: boolean,
  closures: number,
) {
  let layered = createLayeredTarget(device, width, height, closures)
  return joined({
    /** The target the last pass writes: two layers a closure (`layersOf`), the first closure's the first two. */
    get target() {
      return layered.target
    },
    get targetView() {
      return layered.targetView
    },
    /** The traced reflections of the closures past the first (`closureSides.ts`), none for a record of one closure. */
    get closureSides() {
      return layered.past
    },
    /** Follows the closures a pixel of the record holds (`SurfaceBuffer.closures`): the target and the closures' sides are made again for the new count, the old retired.
     *  The bytes it holds more (less, negative) than before. */
    follow(held: number) {
      const wanted = Math.max(1, held)
      if (wanted === layered.closures) return 0
      const old = layered
      layered = createLayeredTarget(device, width, height, wanted)
      // Each retired with its bytes: the image being encoded may still name them.
      retireDisposable(device, old.past)
      retire(device, old.target)
      return (
        reflectionBytes(width, height, blends, statistics, wanted) -
        reflectionBytes(width, height, blends, statistics, old.closures)
      )
    },
    dispose() {
      layered.past.dispose()
      layered.target.destroy()
    },
  })
}

/**
 * A view's reflection at `width × height`: the target the last pass writes, its last lit image
 * (`lit`, which holds what it was drawn with: the next image reprojects its hits with its
 * view-projection), the view uniform and its writer, and what each image writes in place — what the
 * view probes, the translucency's light, the lighting and the screen's march read whatever the
 * trace does —; and the trace's own state (`traced`, `traceState.ts`): its resolved pixels, and the
 * grids it and its accumulation write (`grids.ts`), made by the first image that traces — a view
 * never lit makes none. `blends`, whether the scene has any, sizes the transparents' front layer
 * (`createFrontLayer`); the budget counts the grids from the start (`reflectionBytes`).
 * `traceReady`, whether the session holds the trace's code and kernels, which its settings read
 * (`createReflectionSettingsReader`): none, the module's word alone.
 */
export function createScreenReflection(
  device: GPUDevice,
  width: number,
  height: number,
  blends: boolean,
  statistics = false,
  closures = 1,
  traceReady?: () => boolean,
) {
  const { uniform, depth } = createReflectionTargets(device, width, height)
  const target = followedTarget(device, width, height, blends, statistics, closures)
  const lit = createLitImage(device, width, height)
  const front = createFrontLayer(device, width, height, blends)
  const census = createReflectionCensus(device, statistics)
  const depthView = depth.createView()
  const traced = createReflectionTrace(
    device,
    width,
    height,
    joined(target, { depthView, census, front }),
  )
  // What the accumulation reads for the surfaces' vectors where the velocity stage drew none: no
  // surface moves by itself.
  const noVectors = standInTexture(device, 'Trillion3D reflection no vectors', VECTOR_FORMAT)
  return joined(target, {
    device,
    noVectors: noVectors.createView(),
    lit,
    uniform,
    ...reflectionImageCounters(depthView),
    /** The transparents' front layer (`frontLayer.ts`): a texel of each target without blends. */
    front,
    writeView: createReflectionViewWriter(device, uniform),
    /** The trace's own state (`traceState.ts`): its resolved pixels, grids, groups and inputs. */
    traced,
    /** The counters the trace's rays add to, read back a few images late (`census.ts`). */
    census,
    /** The reflections' settings of the context, resolved once while none moves (`settings.ts`). */
    settings: createReflectionSettingsReader(traceReady),
    ...reflectionImageState(),
    dispose() {
      target.dispose()
      lit.image.texture.destroy()
      traced.dispose()
      depth.destroy()
      uniform.destroy()
      front.dispose()
      census.dispose()
      noVectors.destroy()
    },
  })
}
export type ScreenReflection = ReturnType<typeof createScreenReflection>

/**
 * Whether the view's reflections still wait for their first image: the view holds no lit image of
 * itself yet, so no image traced on it reflects the screen. Past it the reflections
 * trace and accumulate every image drawn (no image of the denoiser is ever held), and keep a view
 * from holding only while their history follows its last change (`reflectionsSettling`).
 */
export const reflectionsPending = (reflection: ScreenReflection | undefined) =>
  !!reflection && !reflection.lit.held.valid
