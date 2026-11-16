import type { FrameContext } from './liveShadingContext.ts'
import { gridSampleLayoutOf, newSource, writeSource, type HeldSource } from './voxelGridSource.ts'
import { volumeBinds } from './liveShadingVolume.ts'
import { storageBuffersOf, volumeResourcesOf } from './liveShadingResources.ts'
import type { Program } from './liveShadingState.ts'
import type { GridSource } from './voxelGrid/gridRasterize.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

const asked = new WeakSet<Program>()

/** The pass that samples the volume's material, asked off the frame the first time and kept with the program; none until it is compiled. */
function samplePipelineOf(c: FrameContext, program: Program) {
  const { device, rt } = c
  if (!program.raster && program.module && !asked.has(program)) {
    asked.add(program)
    device
      .createComputePipelineAsync({
        label: 'Trillion3D heterogeneous volume grid sample',
        layout: device.createPipelineLayout({
          bindGroupLayouts: [program.layout, gridSampleLayoutOf(device)],
        }),
        compute: { module: program.module, entryPoint: 'hvGridSampleMain' },
      })
      .then(
        (pipeline) => {
          program.raster = pipeline
          rt.run.gate.resourcesChanged(CAUSE.volumePrograms)
        },
        (error: unknown) => rt.diag.diagnosticFailure('heterogeneous-volume-program-failed', error),
      )
  }
  return program.raster
}

/** The sources each view's last image gave the grids, written in place. */
const heldSources = new WeakMap<object, HeldSource[]>()

/**
 * The volumes of the image as the voxel grids take them (`GridSource`): the volume's bounds in the world and how to evaluate its material at the voxels of a
 * grid, by the program of the volume. None where a volume's program, or the pass that samples it, is not compiled yet: the grids are built the next image.
 * Each volume's resources are asked at its level of detail in the image (`Placement.lod`), the one its passes of the image ask: one lighting cache, where
 * an ask at another level made the cache again at each ask. The list and its records are the view's, written by index and cut to their count only where it
 * changed.
 */
export function gridSourcesOf(c: FrameContext): GridSource[] | undefined {
  let sources = heldSources.get(c.held)
  if (!sources) heldSources.set(c.held, (sources = []))
  const { placed } = c
  for (let k = 0; k < placed.length; k++) {
    const item = placed[k]
    const resources = volumeResourcesOf(c, item, item.lod, false, 'plain')
    if (!resources) return undefined
    // The pass that samples binds one more storage buffer than the others.
    if (
      storageBuffersOf(resources.program.compiled.uses.textures, 'plain') + 1 >
      c.device.limits.maxStorageBuffersPerShaderStage
    )
      return undefined
    const pipeline = samplePipelineOf(c, resources.program)
    if (!pipeline) return undefined
    const group = volumeBinds(c, item, resources, false, item.lod).filling(
      'grid samples',
      undefined,
      {},
    )
    sources[k] = writeSource(sources[k] ?? newSource(), item, c.device, pipeline, group)
  }
  if (sources.length !== placed.length) sources.length = placed.length
  return sources
}
