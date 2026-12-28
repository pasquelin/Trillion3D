/**
 * The water's caustics as the sun's light plans and reads them (`frame/prepare/contractLight.ts`,
 * `modules/shadows/pagedShadow/frame/pagedShadowProject.ts`). Apart from the module's door to the renderer (`../engine.ts`):
 * whether they are laid asks the sampled lighting which suns it lights, and that module reads the blend's resources, whose
 * programs are built through that door: behind it, the question would close a ring.
 */
export { planWaterCaustics, waterCausticsOn } from './causticsLent.ts'
