import { wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { irradianceShader } from '../../../../sdk-core/src/scene/core/irradianceBasis.ts'

/**
 * THE ENVIRONMENT'S IRRADIANCE AT THE NORMAL N (`environmentIrradiance`): what an ambient, a sky over a ground or a probe gives a
 * surface facing N (`packages/sdk-core/src/scene/core/environment.ts`), never shadowed — the nine coefficients of the light buffer
 * (`directLights.environment`) summed at N, held at zero where the truncated basis dips below it, and zero at every normal where the
 * world declares no environment (every coefficient zero). The one law of it, read by the deferred lighting
 * (`ENVIRONMENT_LIGHTING_WGSL`, `lightingWgsl.ts`), by the surface atlas's imprints (`imprintLight`, `../surfaceAtlas/lighting/combineWgsl.ts`)
 * and by the reflections' hits no imprint lights (`reflectionUncardedLight`, `../reflections/rayLightWgsl.ts`). The program that lists it
 * names the light buffer (`directLights`).
 */
export const ENVIRONMENT_IRRADIANCE_WGSL = wgslFn(
  'environmentIrradiance',
  [],
  `fn environmentIrradiance(N:vec3f)->vec3f{
 let e=directLights.environment;
 return max(${irradianceShader((k) => `e[${k}].rgb`, 'N')},vec3f(0.0));
}`,
)
