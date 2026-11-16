/**
 * The baked light's door to a session: the reader of the cache's baked light volume
 * (`volumetric-lightmap.bin`), which the module lets go of at its stop, the read the session opens
 * with while the module runs, and the types of what it reads.
 */
export {
  lightmapAtOpen,
  bakedLightVolumeReader,
  type ReadLightmap,
  type BakedLightVolumeReader,
} from '../fileLoad.ts'
