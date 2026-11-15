// The post-processing passes' WGSL texts of `ENGINE_SHADERS`: depth of field, bloom, filters, tone finishing and exposure metering.
import { BLOOM_COMPOSITE_WGSL, BLOOM_SETUP_WGSL } from '../../modules/effects/bloom/bloomWgsl.ts'
import { fftShader } from '../../modules/effects/bloom/convolution/fftWgsl.ts'
import { KERNEL_WGSL } from '../../modules/effects/bloom/convolution/kernelWgsl.ts'
import { CONVOLUTION_INPUT_WGSL } from '../../modules/effects/bloom/convolution/inputWgsl.ts'
import {
  setupFullShader,
  setupHalfShader,
  cocDownsampleShader,
} from '../../modules/effects/depthOfField/dofSetupWgsl.ts'
import { dofTemporalShader } from '../../modules/effects/depthOfField/dofTemporalWgsl.ts'
import { dilateShader, cocFlattenShader } from '../../modules/effects/depthOfField/dofTilesWgsl.ts'
import { dofReduceShader } from '../../modules/effects/depthOfField/dofReduceWgsl.ts'
import { bokehLutShader } from '../../modules/effects/depthOfField/dofLutWgsl.ts'
import { dofGatherShader } from '../../modules/effects/depthOfField/dofGatherWgsl.ts'
import { dofPostfilterShader } from '../../modules/effects/depthOfField/dofPostfilterWgsl.ts'
import { packShader, spriteShader } from '../../modules/effects/depthOfField/dofScatterWgsl.ts'
import { dofRecombineShader } from '../../modules/effects/depthOfField/dofRecombineMainWgsl.ts'
import { DOWNSAMPLE_WGSL } from '../../post/filters/downsampleWgsl.ts'
import { GAUSSIAN_WGSL } from '../../post/filters/gaussianWgsl.ts'
import { gridWgsl, LOG_LIGHT_WGSL } from '../../post/finish/localWgsl.ts'
import { BASIC_SETUP_WGSL } from '../../post/exposure/basicWgsl.ts'
import { ADAPT_WGSL, MEASURE_WGSL } from '../../post/exposure/meterWgsl.ts'
import { toneBakeShader } from '../../lighting/toneBakeWgsl.ts'
import { REFERENCE_MEAN_WGSL } from '../../frame/reference/referenceMeanWgsl.ts'
import { visSelectionShader } from '../../visibility/passes/selectionMaskWgsl.ts'
import { visEdgesShader } from '../../visibility/passes/meshEdgesWgsl.ts'
import {
  SELECTION_HEAD_WGSL,
  SELECTION_ROWS_WGSL,
} from '../../visibility/passes/selectionRowsWgsl.ts'

export const POST_SHADERS: Record<string, string> = {
  // The mean a reference capture sums its samples into (`../../frame/reference/referenceMean.ts`).
  REFERENCE_MEAN: REFERENCE_MEAN_WGSL,
  // The depth of field's passes (`../../modules/effects/depthOfField/`), each at its pipeline constants' defaults.
  DOF_SETUP_HALF: setupHalfShader(),
  DOF_SETUP_FULL: setupFullShader(),
  DOF_TEMPORAL: dofTemporalShader(),
  DOF_COC_FLATTEN: cocFlattenShader(),
  DOF_COC_DILATE: dilateShader(),
  DOF_DOWNSAMPLE: cocDownsampleShader(),
  DOF_REDUCE: dofReduceShader(),
  DOF_PACK: packShader(),
  DOF_LUT: bokehLutShader(),
  DOF_GATHER: dofGatherShader(),
  DOF_POSTFILTER: dofPostfilterShader(),
  DOF_SPRITES: spriteShader(),
  DOF_RECOMBINE: dofRecombineShader(),
  DOF_RECOMBINE_REDUCED: dofRecombineShader(true),
  BLOOM_SETUP_WGSL,
  BLOOM_COMPOSITE_WGSL,
  // The convolution bloom's transform (a line of the device's workgroup memory: 2048 or 4096 values),
  // the kernel's preparation and the image the transform reads.
  BLOOM_FFT_2048: fftShader(2048),
  BLOOM_FFT_4096: fftShader(4096),
  BLOOM_KERNEL_WGSL: KERNEL_WGSL,
  BLOOM_CONVOLUTION_INPUT_WGSL: CONVOLUTION_INPUT_WGSL,
  DOWNSAMPLE_WGSL,
  GAUSSIAN_WGSL,
  GRID_WGSL_RG32: gridWgsl('rg32float'),
  GRID_WGSL_RGBA16: gridWgsl('rgba16float'),
  LOG_LIGHT_WGSL,
  MEASURE_WGSL,
  BASIC_SETUP_WGSL,
  ADAPT_WGSL,
  // The tone table's baking (`../../lighting/toneLut.ts`), in the half float and in the packed format.
  TONE_BAKE_HALF: toneBakeShader('rgba16float'),
  TONE_BAKE_PACKED: toneBakeShader('rgb10a2unorm'),
  // The outline's selection mask (`../../visibility/passes/selectionMask.ts`): its rows listed, then
  // drawn, at each way to cut at the plane.
  SELECTION_HEAD_WGSL,
  SELECTION_ROWS_WGSL,
  VIS_SELECTION: visSelectionShader(),
  VIS_SELECTION_CLIP: visSelectionShader('distance'),
  VIS_SELECTION_CLIP_PIXEL: visSelectionShader('pixel'),
  // The mesh edges, the wireframe view's and those laid over a view
  // (`../../visibility/passes/meshEdges.ts`), at each way to cut at the plane.
  VIS_EDGES: visEdgesShader(),
  VIS_EDGES_CLIP: visEdgesShader('distance'),
  VIS_EDGES_CLIP_PIXEL: visEdgesShader('pixel'),
}
