import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { newMeshStageState } from '../../lighting/bounce/screen/meshStage.ts'
import type { ReflectionCensus } from '../../lighting/reflections/census.ts'
import type { ClosureSides } from '../../lighting/reflections/closureSides.ts'
import type { FrontLayer } from '../../lighting/reflections/frontLayer.ts'
import {
  REFLECTION_GRID_FORMAT,
  createKernelTexture,
  createReflectionGrids,
  type ReflectionGrids,
} from '../../lighting/reflections/grids.ts'
import { createTraceGroups, type TraceInputs } from './trace/traceGroups.ts'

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
  let grids: ReflectionGrids | undefined
  return joined({
    device,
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
    /** The opaque surface's resolved pixels (`resolveWgsl.ts`); the front surface's are its own (`frontLayer.ts`). */
    resolvedView: resolved.createView(),
    /** The opaque surface's grids (`grids.ts`), made when first read, by the first image that traces. */
    get grids() {
      grids ??= createReflectionGrids(device, 'Trillion3D reflection grid', [width, height], true)
      return grids
    },
    /** The trace's bind groups, every kernel's, kept while their inputs stay
     *  (`encodeReflectionTrace`). */
    trace: createTraceGroups(device),
    /** What the meshes' fields stage keeps between two images: the grid's resources and the groups made over them (`trace/meshes.ts`). */
    meshes: newMeshStageState(),
    /** What the image binds for the trace (`bindTraceInputs`), which the traced translucency reads too. */
    inputs: {} as TraceInputs,
    /** What the image's trace asked of the hit lighting's state (`traceReflections`), folded once at the end of the image (`keepReflectionGrids`): one record the trace keeps and fills in place, `set` false where the image traced nothing. */
    litAsk: { set: false, grid: [0, 0] as [number, number], vertices: 0 },
    /** Whether the mirror rays' program was seen compiling, and has not cast its first image (`hardware.ts`). */
    mirrorProgramWaited: false,
    dispose() {
      grids?.destroy()
      resolved.destroy()
    },
  })
}
export type ReflectionTrace = ReturnType<typeof createReflectionTrace>
