// The clouds' material as another family composes it (a code door, `scripts/check/module-doors.ts`):
// the path tracer's traced clouds bind the material the sky's code makes and read it with the
// same text (`../pathTracing/`), whether the sky's code has arrived or not — a chunk the two
// families share, out of the renderer.
export {
  CLOUD_MATERIAL_WGSL,
  cloudMaterialBindings,
  cloudMaterialLayoutEntries,
} from './clouds/materialWgsl.ts'
