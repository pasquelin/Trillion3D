import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import {
  withoutBindings,
  COMPUTE,
  computeBufferEntry,
  computeStorageTextureEntry,
} from '../../../gpu/core/computeBindings.ts'
import { hasSubgroups } from '../../../gpu/core/subgroups.ts'
import { groupWidth, groupWidthConstants } from '../../../gpu/dispatch/grid.ts'
import { DAG_BINDING, dagBindEntries } from '../../../geometry/dag/shader/bindings.ts'
import { dagArmPipe } from '../../../geometry/dag/shader/armWgsl.ts'
import { rasterLayoutEntries } from '../../../visibility/raster/raster.ts'
import { MODE_DEPTH, MODE_ID, rasterEntry } from '../../../visibility/raster/contract.ts'
import {
  pagedShadowComputePipe,
  type PagedShadowComputePipe,
} from '../../shadows/pagedShadow/passKit.ts'
import { CAPTURE_FORMATS } from '../layout.ts'
import { IMPRINT_DESCENT_ENTRY, imprintDescentWgsl } from './imprintDescentWgsl.ts'
import {
  IMPRINT_CLEAR_IDS_ENTRY,
  IMPRINT_CLEAR_SURFACES_ENTRY,
  IMPRINT_EXPORT_ENTRY,
  IMPRINT_EXPORT_VIEWS_ENTRY,
  IMPRINT_ROWS_ENTRY,
  imprintClearSurfacesSource,
  imprintExportSource,
  imprintRasterSource,
  imprintRowsSource,
} from './imprintRasterWgsl.ts'

/**
 * THE PIPELINES OF THE IMPRINTS' CAPTURE, compiled off the frame (`prepared`) the first time a session
 * asks for them: the descent and the cull of the views (`imprintDescentWgsl.ts`), the rows' views, the
 * raster of the clusters, the clear before it and the export (`imprintRasterWgsl.ts`). The raster holds no graph of the session:
 * the capture draws no alpha mask and no world position offset.
 */

/** The descent's group 1: the parameters, the table of views, the counters. */
const descentGroup = () => [
  computeBufferEntry(0, 'uniform', COMPUTE),
  computeBufferEntry(1, 'storage', COMPUTE),
  computeBufferEntry(2, 'storage', COMPUTE),
]

/** The cut's group 0 as the descent and the cull read it: every table but the clusters' edges. */
const cutGroup = () => withoutBindings(dagBindEntries(), [DAG_BINDING.edges])

const LABEL = 'Trillion3D imprint capture'

/** The descent's pipes, one a device. */
export const imprintDescentPipes = oncePerDevice((device: GPUDevice) => {
  const code = imprintDescentWgsl()
  const groups = [cutGroup(), descentGroup()]
  const pipe = (entry: string, of = groups, constants?: Record<string, number>) =>
    pagedShadowComputePipe(device, `${LABEL} ${entry}`, code, entry, of, constants)
  const arm = dagArmPipe()
  const width = groupWidthConstants(groupWidth(device.limits))
  return {
    prepare: pipe(IMPRINT_DESCENT_ENTRY.prepare),
    levels: IMPRINT_DESCENT_ENTRY.levels.map((entry) => pipe(entry)),
    close: pipe(IMPRINT_DESCENT_ENTRY.close),
    emit: pipe(IMPRINT_DESCENT_ENTRY.emit),
    done: pipe(IMPRINT_DESCENT_ENTRY.done, groups, width),
    arm: pipe(IMPRINT_DESCENT_ENTRY.arm, arm.groups, arm.constants),
  }
})

/** One entry of the export: the buffer, the table of views, the two textures written, the atlas's side. */
const exportPipe = (device: GPUDevice, which: string, entry: string) =>
  pagedShadowComputePipe(device, `${LABEL} export ${which}`, imprintExportSource(), entry, [
    [
      computeBufferEntry(0, 'read-only-storage', COMPUTE),
      computeBufferEntry(1, 'read-only-storage', COMPUTE),
      computeStorageTextureEntry(2, CAPTURE_FORMATS.ids),
      computeStorageTextureEntry(3, CAPTURE_FORMATS.depth),
      computeBufferEntry(4, 'uniform', COMPUTE),
    ],
  ])

/** The clear of the albedo, the normal and the emission over the views' rectangles: the table of views, the three textures written. */
const clearSurfacesPipe = (device: GPUDevice) =>
  pagedShadowComputePipe(
    device,
    `${LABEL} clear surfaces`,
    imprintClearSurfacesSource(),
    IMPRINT_CLEAR_SURFACES_ENTRY,
    [
      [
        computeBufferEntry(1, 'read-only-storage', COMPUTE),
        computeStorageTextureEntry(2, CAPTURE_FORMATS.albedo),
        computeStorageTextureEntry(3, CAPTURE_FORMATS.normal),
        computeStorageTextureEntry(4, CAPTURE_FORMATS.emissive),
      ],
    ],
  )

/** The clear of the identifiers and the depth over the views' rectangles: the table of views, the two textures written. */
const clearIdsPipe = (device: GPUDevice) =>
  pagedShadowComputePipe(
    device,
    `${LABEL} clear ids`,
    imprintExportSource(),
    IMPRINT_CLEAR_IDS_ENTRY,
    [
      [
        computeBufferEntry(1, 'read-only-storage', COMPUTE),
        computeStorageTextureEntry(2, CAPTURE_FORMATS.ids),
        computeStorageTextureEntry(3, CAPTURE_FORMATS.depth),
      ],
    ],
  )

/** The kernels that follow the decode and the raster, and the clear that precedes them, one a device. */
export const imprintEndPipes = oncePerDevice((device: GPUDevice) => ({
  rows: pagedShadowComputePipe(device, `${LABEL} rows`, imprintRowsSource(), IMPRINT_ROWS_ENTRY, [
    [
      computeBufferEntry(0, 'read-only-storage', COMPUTE),
      computeBufferEntry(1, 'storage', COMPUTE),
    ],
  ]),
  exportIds: exportPipe(device, 'ids', IMPRINT_EXPORT_ENTRY),
  exportViews: exportPipe(device, 'views', IMPRINT_EXPORT_VIEWS_ENTRY),
  clearIds: clearIdsPipe(device),
  clearSurfaces: clearSurfacesPipe(device),
}))

/** The raster's pipes, one a device: the depth phase and the identifier phase, over the camera
 *  raster's group without the image's final depth (`entries`), which the capture's identifier phase
 *  does not read: its group binds what these entries hold (`imprintRaster.ts`). */
export const imprintRasterPipes = oncePerDevice((device: GPUDevice) => {
  const code = imprintRasterSource(hasSubgroups(device))
  const entries = rasterLayoutEntries(false)
  const phase = (mode: number) =>
    pagedShadowComputePipe(device, `${LABEL} raster ${mode}`, code, rasterEntry(mode), [entries])
  return { depth: phase(MODE_DEPTH), ids: phase(MODE_ID), entries }
})

/** Every pipe of the capture started now off the thread, none asked — the capture swaps each in
 *  (`imprintRaster.ts`) —; `failed` hears the first compile a device refuses. */
export function startImprintPipes(device: GPUDevice, failed: (error: unknown) => void) {
  const descent = imprintDescentPipes(device),
    end = imprintEndPipes(device),
    raster = imprintRasterPipes(device)
  const pipes: PagedShadowComputePipe[] = [
    descent.prepare,
    ...descent.levels,
    descent.close,
    descent.emit,
    descent.done,
    descent.arm,
    end.rows,
    end.exportIds,
    end.exportViews,
    end.clearIds,
    end.clearSurfaces,
    raster.depth,
    raster.ids,
  ]
  for (const pipe of pipes) pipe.prepared.prepare().catch(failed)
  return pipes
}
