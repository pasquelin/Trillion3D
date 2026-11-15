import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { PT_BUILD_LIGHT_GRID_WGSL, PT_GRID_PARAMS_WGSL } from './lightGridWgsl.ts'
import { PT_LIGHT_TABLE_STRUCT } from './lightTable.ts'
import { PT_LIGHT_STRUCT_WGSL } from './lightsWgsl.ts'

/** The bindings of the light grid's program: its parameters, the lights (with the energy table before them, as the trace binds them) and the two outputs. */
export const PT_GRID_BUILD_BINDINGS = { params: 0, lights: 1, grid: 2, gridData: 3 } as const

const G = PT_GRID_BUILD_BINDINGS

/** The program that makes the light grid (`ptBuildLightGrid`). */
export const PT_GRID_BUILD_WGSL = wgslProgram(
  `@group(0) @binding(${G.params}) var<uniform> ptGridParams:PtGridParams;
${PT_LIGHT_TABLE_STRUCT}
@group(0) @binding(${G.lights}) var<storage,read> directLights:PtLightTable;
@group(0) @binding(${G.grid}) var ptLightGridOut:texture_storage_2d_array<r32uint,write>;
@group(0) @binding(${G.gridData}) var ptLightGridDataOut:texture_storage_2d<r32uint,write>;`,
  [PT_GRID_PARAMS_WGSL, PT_LIGHT_STRUCT_WGSL, PT_BUILD_LIGHT_GRID_WGSL],
)
