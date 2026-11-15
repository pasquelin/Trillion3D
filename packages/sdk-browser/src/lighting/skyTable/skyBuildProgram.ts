import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { skyLightReadWgsl, type SkyLightBindings } from '../../modules/sky/skyLight/read.ts'
import { SKY_READ_WGSL } from '../atmosphere/skyReadWgsl.ts'
import { PT_SKY_KERNELS_WGSL } from './skyTableWgsl.ts'

/** The sky light's bindings in the program that makes the sky's table: group 0, the cube, its sampler, the harmonics and the light's uniform. */
export const PT_SKY_BINDINGS: SkyLightBindings = {
  group: 0,
  cube: 0,
  sampler: 1,
  harmonics: 2,
  params: 3,
}

/** The program that makes the sky's table (`ptSkyPrepare`, `ptSkyMip`, `ptSkyCompensate`). */
export const PT_SKY_BUILD_WGSL = wgslProgram('', [
  skyLightReadWgsl(PT_SKY_BINDINGS),
  SKY_READ_WGSL,
  PT_SKY_KERNELS_WGSL(PT_SKY_BINDINGS),
])
