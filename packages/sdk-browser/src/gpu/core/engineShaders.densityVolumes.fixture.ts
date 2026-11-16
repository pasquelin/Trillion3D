// The density volumes' WGSL texts of `ENGINE_SHADERS`: the lighting cache and the march over the
// graph of a volume that reads a sparse volume texture, and the composition over the lit image.
import '../../materials/graph/compilerHeld.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { compileGraph } from '../../materials/graph/compile.ts'
import { SHADOW_COLOR_SAMPLE_WGSL } from '../../materials/virtual/wgsl.ts'
import {
  ADAPTIVE_VOLUME_SHADOW_COMBINE_WGSL,
  ADAPTIVE_VOLUME_SHADOW_COMPRESS_WGSL,
  adaptiveVolumeShadowConvertToBeerProgram,
  adaptiveVolumeShadowRenderProgram,
  compositeProgram,
  DENSITY_VOLUME_PRESHADING_MIPS_WGSL,
  liveShadingProgram,
  PACK_WGSL,
  renderTransmittanceProgram,
  SV_ALLOCATE_SPARSE_VOXELS_WGSL,
  SV_ALLOCATE_TO_REFINE_WGSL,
  SV_BLAS_WGSL,
  SV_BOX_HIERARCHY_WGSL,
  SV_CLEAR_ALLOCATOR_WGSL,
  SV_FLUSH_REFINED_WGSL,
  SV_GROUP_ARGS_WGSL,
  SV_MIN_LEVEL_WGSL,
  SV_REFINE_SPARSE_VOXELS_WGSL,
  VG_ALLOCATE_BOTTOM_LEVEL_WGSL,
  VG_CLEAR_TOP_LEVEL_WGSL,
  VG_GENERATE_RASTER_TILES_WGSL,
  VG_MAJORANT_WGSL,
  VG_MARK_FRUSTUM_GRID_WGSL,
  VG_PREPARE_RASTER_SAMPLES_WGSL,
  VG_RASTER_ARGS_WGSL,
  VG_RASTERIZE_BOTTOM_LEVEL_WGSL,
  VG_TOP_LEVEL_BITMASK_WGSL,
  VG_TOP_LEVEL_VOXEL_SIZE_WGSL,
  VG_TRANSMITTANCE_MODES,
} from '../../modules/volumes/kit.fixture.ts'

/** A volume whose extinction and emission are a read of the sparse volume texture of the scene's node 0, its albedo a read of node 1's. */
export const compiled = (() => {
  const g = material.graph('volume')
  const read = g.sparseVolumeTextureSample(0)
  g.output('subsurfaceColor', g.channel(read, 'rgb'))
  g.output('baseColor', g.channel(g.sparseVolumeTextureSample(1, { attributes: 1 }), 'rgb'))
  g.output('emissive', g.channel(read, 'rgb'))
  return compileGraph(g, {
    sample: SHADOW_COLOR_SAMPLE_WGSL,
    derivatives: 'neighbours',
    named: true,
  })
})()

export const DENSITY_VOLUME_SHADERS: Record<string, string> = {
  DENSITY_VOLUME: liveShadingProgram(compiled),
  DENSITY_VOLUME_HOLDOUT: liveShadingProgram(compiled, 'rgba16float', true),
  DENSITY_VOLUME_BOXES: liveShadingProgram(compiled, 'rgba16float', false, 'boxes'),
  DENSITY_VOLUME_ADAPTIVE_VOLUME_SHADOW_BUILD: liveShadingProgram(
    compiled,
    'rgba16float',
    false,
    'adaptiveVolumeShadow',
  ),
  DENSITY_VOLUME_COMPOSE: compositeProgram(),
  DENSITY_VOLUME_BEER_PACK: PACK_WGSL,
  DENSITY_VOLUME_PRESHADING_MIPS: DENSITY_VOLUME_PRESHADING_MIPS_WGSL,
  DENSITY_VOLUME_GRID_CLEAR: VG_CLEAR_TOP_LEVEL_WGSL,
  DENSITY_VOLUME_GRID_VOXEL_SIZE: VG_TOP_LEVEL_VOXEL_SIZE_WGSL,
  DENSITY_VOLUME_GRID_MARK_FRUSTUM: VG_MARK_FRUSTUM_GRID_WGSL,
  DENSITY_VOLUME_GRID_ALLOCATE_BOTTOM_LEVEL: VG_ALLOCATE_BOTTOM_LEVEL_WGSL,
  DENSITY_VOLUME_GRID_RASTER_TILES: VG_GENERATE_RASTER_TILES_WGSL,
  DENSITY_VOLUME_GRID_RASTER_ARGS: VG_RASTER_ARGS_WGSL,
  DENSITY_VOLUME_GRID_RASTER_SAMPLES: VG_PREPARE_RASTER_SAMPLES_WGSL,
  DENSITY_VOLUME_GRID_RASTERIZE: VG_RASTERIZE_BOTTOM_LEVEL_WGSL,
  DENSITY_VOLUME_GRID_BITMASK: VG_TOP_LEVEL_BITMASK_WGSL,
  DENSITY_VOLUME_GRID_MAJORANT: VG_MAJORANT_WGSL,
  DENSITY_VOLUME_SPARSE_CLEAR: SV_CLEAR_ALLOCATOR_WGSL,
  DENSITY_VOLUME_SPARSE_ALLOCATE: SV_ALLOCATE_SPARSE_VOXELS_WGSL,
  DENSITY_VOLUME_SPARSE_ALLOCATE_TO_REFINE: SV_ALLOCATE_TO_REFINE_WGSL,
  DENSITY_VOLUME_SPARSE_REFINE: SV_REFINE_SPARSE_VOXELS_WGSL,
  DENSITY_VOLUME_SPARSE_FLUSH: SV_FLUSH_REFINED_WGSL,
  DENSITY_VOLUME_SPARSE_GROUP_ARGS: SV_GROUP_ARGS_WGSL,
  DENSITY_VOLUME_SPARSE_BLAS: SV_BLAS_WGSL,
  DENSITY_VOLUME_SPARSE_MIN_LEVEL: SV_MIN_LEVEL_WGSL,
  DENSITY_VOLUME_SPARSE_HIERARCHY: SV_BOX_HIERARCHY_WGSL,
  DENSITY_VOLUME_ADAPTIVE_VOLUME_SHADOW_TO_BEER_16:
    adaptiveVolumeShadowConvertToBeerProgram('rgba16float'),
  DENSITY_VOLUME_ADAPTIVE_VOLUME_SHADOW_TO_BEER_32:
    adaptiveVolumeShadowConvertToBeerProgram('rgba32float'),
  DENSITY_VOLUME_ADAPTIVE_VOLUME_SHADOW_COMPRESS: ADAPTIVE_VOLUME_SHADOW_COMPRESS_WGSL,
  DENSITY_VOLUME_ADAPTIVE_VOLUME_SHADOW_COMBINE: ADAPTIVE_VOLUME_SHADOW_COMBINE_WGSL,
  DENSITY_VOLUME_ADAPTIVE_VOLUME_SHADOW_RENDER_16: adaptiveVolumeShadowRenderProgram('rgba16float'),
  DENSITY_VOLUME_ADAPTIVE_VOLUME_SHADOW_RENDER_32: adaptiveVolumeShadowRenderProgram('rgba32float'),
  // The transmittance through the grids, a program for each way of finding it.
  ...Object.fromEntries(
    VG_TRANSMITTANCE_MODES.map((mode, index) => [
      `DENSITY_VOLUME_GRID_TRANSMITTANCE_${mode.toUpperCase().replaceAll('-', '_')}`,
      renderTransmittanceProgram(index),
    ]),
  ),
}
