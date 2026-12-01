import { boxTransform } from '../../../../../math/src/geometry/box.ts'
import { readViewProbeSetting } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE as CM } from '../../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import {
  WORLD_FIELD_RULES,
  type WorldFieldSettings,
} from '../../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { resolveSetting } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  clipmapExtent,
  clipmapResolution,
  WORLD_FIELD_INFLUENCE_RANGE_IN_VOXELS as INFLUENCE_VOXELS,
  WORLD_FIELD_PAGE_RESOLUTION as PAGE,
  numClipmaps,
} from '../../../../../sdk-core/src/lighting/worldField.ts'
import type { RayTracingTree } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { fieldTasks } from '../../../geometry/work/host.ts'
import { rootVisible, type TrackedRoot } from '../objectTable.ts'
import { pageFieldCache, type FieldCache } from './fieldCache.ts'
import { createRuntimeFields, type RuntimeFields } from './runtimeFields.ts'
import {
  createImagePace,
  createVoxelKernel,
  imageShareMs,
  startVoxelKernel,
} from './voxelKernel.ts'

/**
 * THE RUN-TIME FIELDS OF A SESSION (`runtimeFields.ts`), held beside its scene of fields (`../frame.ts`) and made before it. A session
 * that opens on meshes cut at run time asks their fields as its preparation starts (`askRuntimeFieldsAhead`) — each tree was made with
 * its cut, before the session opened, and the kernel's program compiles beside the preparation's own —: the builds run beside the
 * preparation, where they waited for the scene's first update, at the first drawn image. Until the first image is shown they go at the
 * load's pace (`VoxelPace.loading`, `LineOrder`): no image's share nor refresh to measure, the chunks as the device lands them, the plans
 * side by side in the workers, the meshes the view's traces reach first. That image waits for those fields (`fieldsHoldFirstImage`): it
 * shows them, none popping in after it. Once it is shown, a build goes at an image's share, as a mesh added to a running world does. On
 * the mirror chart the five fields were asked with the first drawn image, 1.5 s after the navigation, and landed 1.0 to 1.6 s after the
 * first image, the traces missing whole objects till then (#1599). The fields end with the session; those it built stay the page's
 * (`fieldCache.ts`): a session after it on the page — a game started from its editor, a scene opened again, a device lost — gets them
 * for the same triangles a turn after it asks, its first image waiting for no build of them, where it built every one again (#1605).
 */

/** The page's fields as the session of `rt` reads them (`fieldCache.ts`): on a world's clock it takes none, kept or built by another
 *  session, nor orders its line by theirs — it builds every field, which lands in the same frames run after run —, its own given to the
 *  others all the same. */
export function sessionFieldCache(rt: Pick<WebgpuPagesRuntime, 'context'>): FieldCache {
  const clock = () => rt.context.worldImageClock === true
  return {
    take: (key) => (clock() ? undefined : pageFieldCache.take(key)),
    join(key, signal) {
      const builder = pageFieldCache.join(key, signal)
      return clock() ? { racing: () => false, offer: builder.offer } : builder
    },
  }
}

/** A session's run-time fields and the pace of their builds, made the first time one is asked (`runtimeFieldsOf`). */
export interface RuntimeFieldsFrame {
  readonly fields: RuntimeFields
  readonly pace: ReturnType<typeof createImagePace>
}

/** Whether a mesh cut at run time gets a field built: `runtimeMeshFields` is on and a pass traces the scene — the
 *  switch the reflections' scene stage and the view probes' scene traces share (`viewProbeSceneTraces`) —: where nothing marches
 *  the fields, none is built for a mesh made by code. Read by name by `../runtimeAsked.test.ts`. */
export const buildsRuntimeFields = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  !!resolveSetting(WORLD_FIELD_RULES.runtimeMeshFields, rt.context.runtimeMeshFields) &&
  !!readViewProbeSetting(rt, 'viewProbeSceneTraces')

/** Whether meshes cut at run time get fields built (`buildsRuntimeFields`) and the cut holds one whose triangles are known
 *  (`Primitive.rayTracing`). */
export function asksRuntimeFields(rt: Pick<WebgpuPagesRuntime, 'context' | 'layout'>) {
  if (!buildsRuntimeFields(rt)) return false
  // Read until the scene of fields exists, then no more: only while nothing runtime is in the cut yet.
  return rt.layout.selectionRoots.some((root) => root.runtime && root.rayTracing)
}

/** The run-time fields of `rt` on `device`, made the first time: each build's kernel on the device (`createVoxelKernel`), its halves in
 *  the page's workers (`fieldTasks`), the page's fields read as its clock allows (`sessionFieldCache`), at the load's pace till the first image is shown, then at the share of the main view's images
 *  the render scale leaves of the display's refresh, or a world's clock (`imageShareMs`). A build's failure is said, a field built is
 *  a resource landed, each build's record told. A preparation that fails tears nothing down (`disposeSession`): the builds stop with
 *  the session's signal. */
export function runtimeFieldsOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (rt.runtimeFields) return rt.runtimeFields
  const loading = () => rt.run.initialLoad
  const shareMs = () =>
    imageShareMs(
      rt.views.main.scale.refreshMs,
      rt.views.main.scale.rules.dynamicResolutionHeadroomPercent,
      rt.context.worldImageClock === true,
      loading(),
    )
  const pace = createImagePace(shareMs, loading)
  const fields = createRuntimeFields(
    (signal) => createVoxelKernel(device, pace, signal),
    fieldTasks,
    (error) => rt.diag.diagnosticFailure('runtime-distance-field', error),
    // A field built is a resource landed: a held view is drawn again to place it, and
    // the histories that trace it follow it from that image (`imagesSinceChange`).
    () => rt.run.gate.resourcesChanged(CAUSE.distanceFieldBuilt),
    // Where a build's time went, told once it ended: a diagnostic record, nothing an image.
    (record) =>
      rt.diag.engineDiagnostic('runtime-distance-field-build', 'A run-time field built', {
        ...record,
      }),
    { loading, reaches: (root, tree) => reachesField(rt, root, tree) },
    sessionFieldCache(rt),
  )
  rt.signal.addEventListener('abort', fields.dispose, { once: true })
  return (rt.runtimeFields = { fields, pace })
}

/** The fields of the meshes cut at run time that the session opens on, asked as its preparation starts, their kernel's program compiled
 *  from then on beside the preparation's (`startVoxelKernel`): they build beside its steps, the first image waiting for those its view's
 *  traces reach (`fieldsHoldFirstImage`). A placement a class move retired asks nothing, as the scene's reading of the roots. Nothing
 *  where no mesh made at run time gets a field (`asksRuntimeFields`). */
export function askRuntimeFieldsAhead(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!asksRuntimeFields(rt)) return
  startVoxelKernel(device)
  const { fields } = runtimeFieldsOf(rt, device)
  for (const root of rt.layout.selectionRoots)
    if (root.runtime && !root.retired) fields.fieldOf(root)
}

/** How far from the camera along each axis the view's traces read the fields, metres: the outermost clipmap's half side, half a page
 *  more for where it snaps about the camera, and the influence range its composition reads past it (`../regionBounds.ts` `placedAt`);
 *  unbounded where no clipmap holds the fields — no scene of fields made yet, or no global field —: the meshes' own fields are then
 *  traced wherever they lie. */
function reachOf(settings: WorldFieldSettings | undefined) {
  if (!settings?.worldField) return Infinity
  const clipmaps = numClipmaps(settings)
  if (!clipmaps) return Infinity
  const extent = clipmapExtent(settings, clipmaps - 1)
  const voxel = (2 * extent) / clipmapResolution(settings)
  return (extent + (PAGE / 2 + INFLUENCE_VOXELS) * voxel) / CM
}

// A run-time mesh's box, its tree's in metres, then carried by its world: one root at a time, nothing called back.
const meshBox = new Float64Array(6)
const worldBox = new Float64Array(6)

/** Whether the view's traces reach the mesh of `tree` that `root` places: shown in the fields' scene (`rootVisible`), its box carried by
 *  its world within the fields' reach about the camera on every axis (`reachOf`), as the image's settings of the field were resolved
 *  last. A box its world leaves unknown is reached. */
function reachesField(
  rt: Pick<WebgpuPagesRuntime, 'distanceFields' | 'run'>,
  root: TrackedRoot,
  tree: RayTracingTree,
) {
  if (!rootVisible(root)) return false
  const reach = reachOf(rt.distanceFields?.settings)
  if (reach === Infinity) return true
  for (let k = 0; k < 3; k++) {
    meshBox[k] = tree.low[k]
    meshBox[3 + k] = tree.high[k]
  }
  boxTransform(worldBox, 0, meshBox, 0, root.world.elements)
  const { eye } = rt.run.gate.cam
  for (let k = 0; k < 3; k++)
    if (worldBox[k] > eye[k] + reach || worldBox[3 + k] < eye[k] - reach) return false
  return true
}

/**
 * Whether the session's first image waits for a field: a mesh made at run time that the view's traces reach (`reachesField`) has its
 * field under way — shown without it, the image's traces would miss the mesh, then meet it as it lands. Read while the view loads
 * (`../../../frame/loop/unsettled.ts` `viewLoading`), the roots walked only while a build is under way. Bounded by that reach, never by
 * a timer: a field past it, which no trace of the image reads, builds on after it, at the images' pace.
 */
export function fieldsHoldFirstImage(
  rt: Pick<WebgpuPagesRuntime, 'runtimeFields' | 'layout' | 'distanceFields' | 'run'>,
) {
  const fields = rt.runtimeFields?.fields
  if (!fields?.building) return false
  const roots: readonly TrackedRoot[] = rt.layout.selectionRoots
  for (let at = 0; at < roots.length; at++) {
    const root = roots[at]
    const tree = root.rayTracing
    if (root.runtime && tree && fields.awaits(root) && reachesField(rt, root, tree)) return true
  }
  return false
}

/** The run-time fields a session's first image has waited for (`firstImageFieldWaits`): each tree with the placement it was
 *  first waited through, and those of them whose field was since built. Kept by the session's fields, so a session opened anew
 *  starts with none. */
type FirstImageWaited = { waited: Map<RayTracingTree, TrackedRoot>; built: Set<RayTracingTree> }
const firstImageWaited = new WeakMap<RuntimeFields, FirstImageWaited>()

/** The run-time fields of a session's first image as a load's indicator counts them: `waited`, the distinct trees with a
 *  placement the view's traces reached (`fieldsHoldFirstImage`) while their field was under way, and `built`, those of them whose
 *  field was since built. Both only move forward within the session: a tree that leaves the traces' reach — its camera moved, the
 *  fields' settings resolved, the reach `Infinity` till then — or is hidden stays waited for, and counts built only once its
 *  field is; a field asked again after its build stays counted built. Read nothing once that image is shown. It walks the roots:
 *  read at a person's pace, never each image. */
export function firstImageFieldWaits(
  rt: Pick<WebgpuPagesRuntime, 'runtimeFields' | 'layout' | 'distanceFields' | 'run'>,
): { built: number; waited: number } {
  const fields = rt.runtimeFields?.fields
  if (!fields) return { built: 0, waited: 0 }
  if (!rt.run.initialLoad) {
    // The image is shown: nothing is counted any more, and no root nor tree is kept for it.
    firstImageWaited.delete(fields)
    return { built: 0, waited: 0 }
  }
  let held = firstImageWaited.get(fields)
  if (!held) firstImageWaited.set(fields, (held = { waited: new Map(), built: new Set() }))
  const { waited, built } = held
  if (fields.building)
    for (const root of rt.layout.selectionRoots) {
      const tree = root.rayTracing
      if (root.runtime && tree && !waited.has(tree) && fields.awaits(root))
        if (reachesField(rt, root, tree)) waited.set(tree, root)
    }
  for (const [tree, root] of waited) if (!built.has(tree) && !fields.awaits(root)) built.add(tree)
  return { built: built.size, waited: waited.size }
}
