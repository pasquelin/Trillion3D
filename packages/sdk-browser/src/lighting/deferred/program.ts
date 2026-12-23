import type { ContractKey } from './contractCuts.ts'
import type { FusedBlend } from '../../modules/effects/engine.ts'
import type { FogRead } from '../fog/read.ts'
import type { SkyLightReadSet } from '../../modules/sky/read/engine.ts'
import type { CloudShadowSet } from '../atmosphere/cloudShadowRead.ts'
import type { ToneLut } from '../toneLut.ts'
import type { BakedLightVolumeGpu } from '../../modules/bakedLight/engine.ts'
import type { ContactBendResources } from '../contactShadow/bendTarget.ts'
import type { LightProfileResources } from '../lightProfile/profileBindings.ts'
import type { DeferredPlaceholders } from './setup.ts'
import type { PerLightLights } from '../../modules/shadows/engine.ts'

/** What a program reads the caustics of the water from (`DEFERRED_CAUSTIC_BINDINGS`): the uniforms of the map and of the view, the
 *  map, its sampler, and the words that say what the image drew of it. */
export interface WaterCausticsRead {
  readonly map: GPUBuffer
  readonly view: GPUBuffer
  readonly texture: GPUTextureView
  readonly sampler: GPUSampler
  readonly reach: GPUBuffer
}

/** Direct-lighting contract resources the pass rereads; when absent, they are replaced. With them,
 *  the frame's key: what its program leaves out (`contractCuts.ts`). */
export interface DirectLightResources extends Partial<ContractKey> {
  /** The declared lights, grown with the scene: the one buffer a contract program reads them from. */
  lights?: GPUBuffer
  tiles?: GPUBuffer
  /** The light the sampled lighting left for the local lights' pass to add (`ContractKey.sampled`, `modules/sampledLights/spatialWgsl.ts`); absent, the stand-in. */
  sampledLight?: GPUTextureView
  /** The shadows the density volumes cast this image, packed in one buffer (`../../modules/volumes/beerShadowMapPack.ts`); absent, the
   *  stand-in that casts none. Bound by a program that reads them (`ContractKey.volumeShadow`). */
  volumeShadowMaps?: GPUBuffer
  /** The caustics of the water this image, which the sun's pass multiplies its sun by; absent, the stand-in that leaves it even. Bound by a
   *  program that reads them (`ContractKey.caustics`). */
  waterCaustics?: WaterCausticsRead
  /** The toon buffer (`../toon/buffer.ts`): the profiles' rows, patterns and peak table the toon pixels are lit with; absent, the stand-in of no toon material. */
  toonTables?: GPUBuffer
  /** The frame applies the toon diffuse once to the sum of the lights (`toonSingleDiffuse`) and a material is toon: the lit program that writes the toon data (`ContractKey.toonData`). */
  toonUnified?: boolean
  /** How many directional lights and how many local lights the light buffer holds this image: the
   *  pass of a kind that has none is not drawn. Absent, both are. */
  suns?: number
  locals?: number
  /** The ranks of the directional lights in the light buffer, after their count: what the sun's pass walks
   *  (`frame/backend/state/lightBuffer.ts`); absent, the stand-in of no sun. */
  sunRanks?: GPUBuffer
  /** The paged shadow maps a blend pass's fragments trace (`pagedShadowTraceFactor`): this frame's page
   *  table, projection data and uniforms, the pool's first slice, and the projection's view and
   *  blue noise (`pagedShadowConsumerResources`); and the pool's edge bounds, which the blends' group alone
   *  binds, where its layout holds them (`pagedShadowEdgesOrStandIn`). */
  pagedShadow?: {
    pageTable: GPUBuffer
    projectionData: GPUBuffer
    uniforms: GPUBuffer
    pool: GPUBuffer
    view: GPUBuffer
    noise: GPUTextureView
    edges: GPUBuffer
  }
  /** The paged shadow maps' local lights' mask (`pagedShadowEncode.ts`), a texel a pixel, four bits a light
   *  of the pixel's cell: bound at `DEFERRED_BINDINGS.pagedShadowMask`. */
  pagedShadowMask?: GPUTextureView
  /** The shadowed lights of each cell of the light grid (`lightGridWgsl.ts`) the local lights' mask holds
   *  the lanes of: bound at `DEFERRED_BINDINGS.pagedShadowLightGrid`. */
  pagedShadowLightGrid?: GPUBuffer
  /** The suns' mask, a layer a sun (`pagedShadowSunFactor`): bound at `DEFERRED_BINDINGS.pagedShadowSunMask`. */
  pagedShadowSunMask?: GPUTextureView
  /** The probes' levels' uniform (`../bounce/uniform.ts`): one lifetime, the probes' identity; its presence says the frame is lit with
   *  the bounce program, the reflections read the scene's reach in it. */
  bounceGrid?: GPUBuffer
  /** What the light patterns are read from this image (`../../modules/lightPatterns/frame.ts`): the atlas and
   *  its table; absent, the stand-in, which answers no light pattern. */
  lightPattern?: GPUTextureView
  /** The light profiles' atlas and its sampler this image (`../../modules/lightProfiles/profileAtlas.ts`); absent, the stand-in that
   *  answers no profile. Bound only by a program that reads them (`ContractKey.profileless`). */
  lightProfile?: LightProfileResources
  /** The screen-space contact shadows' array of this image and the ranks of its layers (`contactShadowMethod` 1, `../contactShadow/bendTarget.ts`); absent, the stand-in of one
   *  texel, which no light takes a layer from. Bound by a program that holds contact shadow code (`ContractKey.contactless`). */
  contactBend?: ContactBendResources
  /** The ambient cubemap's cube, whole with its mips, and its colour (`ambientCubemapFrame.ts`); absent, the stand-in of a black cube.
   *  Bound only by a program that reads it (`ContractKey.cubeless`). */
  ambientCubemap?: { view: GPUTextureView; colour: GPUBuffer }
  /** The reflection target the opaque trace wrote (`../../modules/reflections/trace/trace.ts`); absent, a zero
   *  substitute. */
  reflection?: GPUTextureView
  /** What the sky light is read with this image (`SkyLightReadSet`); absent, the stand-in that gives no
   *  light. */
  sky?: SkyLightReadSet
  /** The clouds' shade this image (`CloudShadowSet`); absent, the stand-in that casts none. */
  cloudShadow?: CloudShadowSet
  /** What the fog's read is bound to this image (`FogRead`): its cubemap, the volume the image
   *  built and the frame that maps a point to its cell; absent, their stand-ins. */
  fog?: FogRead
  /** The volume of the haze this image built (`../atmosphere/resources.ts`), a 3D texture the fog pass
   *  samples (`hazeSampledWgsl`); absent, the stand-in. */
  haze?: GPUTextureView
  /** The light shafts' occlusion mask the fog's inscattering is multiplied by this image
   *  (`../lightShafts/frame.ts`); absent, the white stand-in. */
  lightShaft?: GPUTextureView
  /** What the view probes left of the pixels' indirect light this image (`../bounce/viewProbes/indirectWgsl.ts`): the
   *  history they keep, a texture the bounce program reads by load; absent, the stand-in that says none ran. */
  screenIndirect?: GPUTextureView
  /** The short-range global illumination the view probes gathered this image (`../../modules/bounce/viewProbes/occlusionWgsl.ts`), a read-only storage texture the bounce program reads by load; absent, the black stand-in. */
  screenNearBounce?: GPUTextureView
  /** The same two of every closure a pixel holds, an array with a layer each (`ViewProbeView.indirectClosures`, `nearBounceClosures`), where the probes gathered them; absent, the one-layer stand-ins. */
  screenIndirectClosures?: GPUTextureView
  screenNearBounceClosures?: GPUTextureView
  /** The screen-space ambient occlusion this image drew (`../../modules/ambientOcclusion/frame.ts`): a texture of one byte a pixel the opaque
   *  resolve reads by load, where its view's word says to apply it; absent, the stand-in. */
  ambientOcclusion?: GPUTextureView
  /** The sky light's field-sky occlusion this image drew (`../distanceField/ao/`): the bent normals and depths packed
   *  in a buffer, and the uniform that describes them. Present, the indirect pass's program holding the code that applies it lights
   *  the image (`contractVariants.ts`); absent, the stand-ins and the program without it. */
  skyShadowing?: { bent: GPUBuffer; params: GPUBuffer }
  /** The indirect body shadows' factors this image drew (`../../modules/shadows/bodyShadows/host.ts`): a buffer whose first word is a row's bytes and whose pixels
   *  begin at byte 256. Present, the indirect pass's program holding the code that applies them lights the image; absent, the stand-in and the program without it. */
  capsuleIndirect?: GPUBuffer
  /** The lit program's tables, decided once for the frame from what it will draw (`skyOcclusionPlanned`, `capsuleIndirectPlanned`), not from what the encoding drew: the program the frame is held for
   *  (`awaited`) and the one it binds (`bind`) read these, never `skyShadowing` and `capsuleIndirect`, which only name the buffers the program reads (the stand-ins when it drew none). */
  skyPlanned?: boolean
  capsulePlanned?: boolean
  /** The baked light volume on the GPU, where the scene has one and the image reads it
   *  (`../../modules/bakedLight/frame.ts`): what the pass that gathers its light is bound to; absent, no light
   *  is gathered. */
  bakedLightVolume?: BakedLightVolumeGpu
  /** The light that pass left on the pixels this image (`volumetricLightPass.ts`), which the indirect pass
   *  reads by load; written by the lighting itself (`lightPass`), absent, the stand-in. */
  volumetricLight?: GPUTextureView
  /** The shadowed local lights this image lights one by one, each from a mask of its own
   *  (`shadowOnePassProjection` false, `../../modules/shadows/pagedShadow/projection/perLightPass.ts`); absent, the
   *  batched loop lights them from the packed mask. */
  perLight?: PerLightLights
}
/** What composition reads: a colour; the glow the effect chain's last bloom left to it, with the
 *  dirt mask and the share of the image's light it keeps (`FusedBlend`), and the group that
 *  finishes the image with it (`../../post/finish/frame.ts`) — none where the image is shown as it
 *  is. A debug view's as-is pixels are read from the surfaces apart (`shaders.ts`). */
export type ComposedImage = {
  color: GPUTextureView
  glow?: FusedBlend
  finish?: GPUBindGroup
  /** Whether the finishing `finish` may draw the colour fringe (`fringeOn`): true unless it is
   *  known to draw none, so a composition told nothing keeps the fringe's test. */
  fringes?: boolean
}
/** What the temporal pass resolves: the colour, the filtering layers, and,
 *  where it brought a larger history down to the display's size, the half-size image it wrote beside
 *  the colour. */
export type AccumulatedImage = Pick<ComposedImage, 'color'> & {
  filter?: readonly [GPUTextureView, GPUTextureView]
  half?: GPUTextureView
}
export interface DeferredBindings {
  uniform: GPUBuffer
  placeholders: DeferredPlaceholders
  /** The tone table the lit compositions read (`../toneLut.ts`); none for a program that has no lit
   *  composition. */
  tone?: ToneLut
}
