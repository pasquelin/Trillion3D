/**
 * WHETHER THE DEVICE TRACES RAYS IN HARDWARE: where it does, the scene's rays go through its triangles (the direct light's shadows and
 * the radiosity of the surface atlas, the view probes, the probe cache, the reflections) as their settings ask; where it does not,
 * they are marched through the world field. WebGPU exposes no ray
 * tracing hardware: a ray through the triangles there is a tree walked by a compute program, many times the cost of the field's march.
 * The reflections' mirror rays follow it by their setting's default (`reflectionHardwareRayTracing`, off): a project may still turn them on
 * (`../../modules/reflections/trace/trace.ts`), the field melting what is thin, which a mirror near it shows, at the price of their walk; the sharp rays
 * the meshes' fields answer go through the triangles whatever it says, where the scene holds them without a read (`../reflections/wanted.ts`). So
 * do the surface atlas's shadows and radiosity (`surfaceAtlasDirectLightingHardwareRayTracing`,
 * `surfaceAtlasRadiosityHardwareRayTracing`, off by default).
 */
export const hardwareRayTracing = (): boolean => false
