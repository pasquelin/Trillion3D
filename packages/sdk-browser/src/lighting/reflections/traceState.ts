import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { newMeshStageState } from '../bounce/screen/meshStage.ts'
import { sceneTraceGroupBinder } from '../rays/sceneTrace/sceneTraceGroup.ts'
import type { MeshGridHeld } from '../rays/meshTrace/gridPasses.ts'
import type { ReflectionCensus } from './census.ts'
import type { ClosureSides } from './closureSides.ts'
import type { FrontLayer } from './frontLayer.ts'
import { REFLECTION_GRID_FORMAT, createKernelTexture, heldGrids } from './grids.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import type {
  HardwareGroups,
  SurfaceGroups,
  TraceInputs,
} from '../../modules/reflections/engine.ts'

/** A view's trace groups, none made yet, and the parity of its history's turn about: what the
 *  traced reflections' code makes its kernels' groups in (`modules/reflections/trace/traceGroups.ts`). */
const createTraceGroups = (device: GPUDevice) => ({
  identity: createWebgpuBindIdentity(),
  groups: undefined as
    | {
        opaque: SurfaceGroups
        front: SurfaceGroups
        keepDepth: GPUBindGroup
        /** The groups of each closure past the first (`closureSides`), in their order; none for one whose normals the frame does not bind. */
        closures: (SurfaceGroups | undefined)[]
      }
    | undefined,
  parity: 0,
  /** The groups of the scene stage that casts its rays through the scene's triangles
   *  (`modules/reflections/trace/traceHardwareGroups.ts`), none made yet. */
  hardware: {
    identity: createWebgpuBindIdentity(),
    sceneGroup: sceneTraceGroupBinder(device, false),
    maskedSceneGroup: sceneTraceGroupBinder(device),
    groups: undefined as HardwareGroups | undefined,
  },
})
export type TraceGroups = ReturnType<typeof createTraceGroups>

/** What the trace reads of the view it traces for (`ScreenReflection`), whatever it does: the target
 *  its last pass writes and the closures' sides over it, both made again when the closures a pixel
 *  holds change (`ScreenReflection.follow`), the depth the view keeps of its last image, the counters
 *  its rays add to and the transparents' front layer. */
interface ReflectionTraceView {
  readonly targetView: GPUTextureView
  readonly closureSides: ClosureSides | undefined
  readonly depthView: GPUTextureView
  readonly census: ReflectionCensus
  readonly front: FrontLayer
}

/** What the trace reads of the view it traces for, read through it (`ReflectionTraceView`): the
 *  target, the closures' sides, the kept depth, the counters and the front layer, as the view holds
 *  them now. */
const viewReads = (view: ReflectionTraceView) => ({
  get targetView() {
    return view.targetView
  },
  /** The traced reflections of the closures past the first (`closureSides.ts`), none for a record of one closure. */
  get closureSides() {
    return view.closureSides
  },
  get depthView() {
    return view.depthView
  },
  get census() {
    return view.census
  },
  get front() {
    return view.front
  },
})

/**
 * THE TRACE'S OWN STATE OF A VIEW'S REFLECTION at `width × height`, apart from the view it traces for
 * (`ScreenReflection`, which the screen probes, the translucency's light, the lighting and the screen's
 * march read whatever the trace does): the opaque surface's resolved pixels (`resolveWgsl.ts`; the
 * front surface's are its front layer's), the opaque surface's grids (`grids.ts`) — the tile lists, the
 * rays and the history the accumulation reads and writes —, made when first read, by the first image
 * that traces, the bind groups of its kernels, what the meshes' fields stage keeps between two images,
 * what the image binds for the trace and what it asks of the hit lighting's state. What it reads of
 * the view is the view's, read through it (`ReflectionTraceView`): it is the trace's resources
 * (`TraceResources`).
 */
export function createReflectionTrace(
  device: GPUDevice,
  width: number,
  height: number,
  view: ReflectionTraceView,
) {
  const resolved = createKernelTexture(
    device,
    'Trillion3D reflection resolved',
    [width, height],
    REFLECTION_GRID_FORMAT,
  )
  const grids = heldGrids(device, 'Trillion3D reflection grid', width, height),
    meshes = heldMeshes(device)
  return joined(viewReads(view), {
    device,
    /** The opaque surface's resolved pixels (`resolveWgsl.ts`); the front surface's are its own (`frontLayer.ts`). */
    resolvedView: resolved.createView(),
    /** The opaque surface's grids (`grids.ts`), made when first read, by the first image that traces. */
    get grids() {
      return grids.get()
    },
    /** The opaque surface's grids if a read made them, none made (`keepReflectionGrids`). */
    peekGrids: grids.peek,
    /** The grids given back through `give` — the traced reflections module's stop —, made again by
     *  the next read: whether it held any. */
    releaseGrids: grids.release,
    /** The trace's bind groups, every kernel's, kept while their inputs stay
     *  (`encodeReflectionTrace`). */
    trace: createTraceGroups(device),
    /** What the meshes' fields stage keeps between two images: the grid's resources and the groups made over them (`trace/meshes.ts`). */
    get meshes() {
      return meshes.get()
    },
    /** The screen probes' store's grid culled through, the stage's own given back (`heldMeshes`). */
    borrowMeshes: meshes.borrow,
    /** The meshes' grid the stage made of its own given back through `give` — the traced
     *  reflections module's stop —, its state made anew: whether it held one. */
    releaseMeshes: meshes.release,
    /** What the image binds for the trace (`bindTraceInputs`), filled only by an image that traces
     *  the reflections: the traced translucency reads its own (`encodeTracedTranslucency`). */
    inputs: {} as TraceInputs,
    /** What the image's trace asked of the hit lighting's state (`traceReflections`), folded once at the end of the image (`keepReflectionGrids`): one record the trace keeps and fills in place, `set` false where the image traced nothing. */
    litAsk: { set: false, grid: [0, 0] as [number, number], vertices: 0 },
    /** Whether the mirror rays' program was seen compiling, and has not cast its first image (`hardware.ts`). */
    mirrorProgramWaited: false,
    dispose() {
      grids.release((made) => made.destroy())
      meshes.release((made) => made.dispose())
      resolved.destroy()
    },
  })
}
export type ReflectionTrace = ReturnType<typeof createReflectionTrace>

/** What the meshes' fields stage keeps of a view between two images (`trace/meshes.ts`), and the
 *  grid it made of its own — a view whose screen probes keep a grid reads theirs, the store's to
 *  give back (`reflectionMeshesOf`) —, given back on asking: the stage's state made anew. */
function heldMeshes(device: GPUDevice) {
  let state = newMeshStageState()
  let own = state.grid
  return {
    get: () => state,
    /** The screen probes' store's `grid` culled through in place of the stage's own, the own one
     *  retired the first time: it is never culled nor read again. Allocation-free while it borrows. */
    borrow(grid: MeshGridHeld) {
      if (state.grid === grid) return
      state.grid = grid
      const { view } = own
      if (!view) return
      own.view = undefined
      retire(device, { destroy: () => view.dispose() })
    },
    /** The grid the stage made of its own given back through `give`: whether there was one. */
    release(give: (made: NonNullable<MeshGridHeld['view']>) => void) {
      const { view } = own
      state = newMeshStageState()
      own = state.grid
      if (!view) return false
      give(view)
      return true
    },
  }
}
