// The labels of the GPU passes that have no label module of their own, and the declaration of each
// (`passDeclaration.ts`): each pass reads its label here, so the profile and the passes share one
// word, and the pass table — which the public profile reads, in the CDN core — holds none of the
// passes nor their shaders.
import { definePass, definePassFamily, type PassFiling } from './passDeclaration.ts'

/** What every pass of the paged shadow maps' label opens with (`../../../lighting/shadows/pagedShadow/`): all of them are timed
 *  with the Shadows stage, whatever their chunk or light. */
export const PAGED_SHADOW_PASS_PREFIX = 'pagedShadow.'
/** The paged shadow maps' shadow mask denoise (`../../../modules/shadows/pagedShadow/denoise/`): every pass of its filter, the suns', the local lights' and each per-light layer's, carries this label, so the bench times them as one. */
export const PAGED_SHADOW_DENOISE_PASS = `${PAGED_SHADOW_PASS_PREFIX}denoise`
/** The denoise's penumbra tile pass (`../../../modules/shadows/pagedShadow/denoise/`): the tiles the filter has to run over are found and listed, timed apart from the filter under the same family. */
export const PAGED_SHADOW_DENOISE_TILES_PASS = `${PAGED_SHADOW_DENOISE_PASS}.tiles`
/** The shadow maps' projection pass (`../../../modules/shadows/pagedShadow/projection/projectionPass.ts`), and its pipelines. */
export const PAGED_SHADOW_PROJECTION_PASS = `${PAGED_SHADOW_PASS_PREFIX}projection`
/** The suns' disks read over the tiles a penumbra reaches (`modules/shadows/pagedShadow/projection/sunDisksProjection.ts`). */
export const PAGED_SHADOW_SUN_DISKS_PASS = `${PAGED_SHADOW_PROJECTION_PASS}.disks`
/** What the shadow maps' raster's passes, pipes and lists are labelled under (`../../../modules/shadows/pagedShadow/render/`). */
export const RENDER_LABEL = `${PAGED_SHADOW_PASS_PREFIX}render`
/** The shadow maps' occlusion build's compute pass (`../../../modules/shadows/pagedShadow/occlusion/occlusionPass.ts`; its label is the shadow raster's budget's: `pagedShadowRenderMs`). */
export const BUILD_PASS: GPUComputePassDescriptor = {
  label: `${PAGED_SHADOW_PASS_PREFIX}occlusion.build`,
}
/** The placement's compute passes: the roots' world matrices (`../../../placement/compose/gpuCompose.ts`); their
 *  world boxes and stretches (`../../../placement/roots/rootBoxes.ts`), then the rows'; the leaf boxes of the
 *  placement tree (`../../../placement/tree/treeLeaves.ts`) and its refit (`../../../geometry/dag/tree/treeRefit.ts`). */
export const COMPOSE_ROOTS_PASS = 'Trillion3D compose roots'
export const ROOT_BOXES_PASS = 'Trillion3D root boxes'
export const COMPOSE_ROWS_PASS = 'Trillion3D compose rows'
export const TREE_LEAVES_PASS = 'Trillion3D placement tree leaves'
export const TREE_REFIT_PASS = 'Trillion3D placement tree refit'
/** The light patterns' atlas render pass (`../../../modules/lightPatterns/atlas.ts`). */
export const LIGHT_PATTERN_ATLAS_PASS = 'Trillion3D light pattern atlas'
/** The sun's light pattern drawn for the volumetric fog (`../../../modules/fog/sunFunction/frame.ts`). */
export const FOG_SUN_LIGHT_PATTERN_PASS = 'Trillion3D fog sun light pattern'
/** The bake of a toon profile's images into the patterns the lights read (`../../../lighting/toon/bake.ts`). */
export const TOON_PROFILE_BAKE_PASS = 'Trillion3D toon profile bake'
/** The passes of the rectangle lights' source-texture atlas (`../../../modules/rectLightPictures/`): a picture drawn into it, a slot moved
 *  to a new atlas, a level filtered, the atlas cleared, and the debug view made and drawn over the image. */
export const RECT_ATLAS_ADD_PASS = 'Trillion3D rect light atlas add'
export const RECT_ATLAS_COPY_PASS = 'Trillion3D rect light atlas copy'
export const RECT_ATLAS_FILTER_PASS = 'Trillion3D rect light atlas filter'
export const RECT_ATLAS_CLEAR_PASS = 'Trillion3D rect light atlas clear'
export const RECT_ATLAS_DEBUG_PASS = 'Trillion3D rect light atlas debug'
export const RECT_ATLAS_BLIT_PASS = 'Trillion3D rect light atlas blit'
/** The light profiles' atlas debug view (`../../../lighting/lightProfile/debug.ts`): the atlas drawn, and laid over the image. */
export const LIGHT_PROFILE_DEBUG_PASS = 'Trillion3D light profile atlas debug'
export const LIGHT_PROFILE_BLIT_PASS = 'Trillion3D light profile atlas blit'
/** The light shapes' wireframes over the lit image (`../../../lighting/lightShape/frame.ts`). */
export const LIGHT_SHAPE_PASS = 'Trillion3D light shapes'
/** The DAG selection's compute pass (`../../../geometry/dag/`), and the pass that measures the longest
 *  edge of the clusters whose records were written since the last cut
 *  (`../../../geometry/dag/info/measure.ts`). */
export const DAG_SELECTION_PASS = 'Trillion3D DAG selection'
export const CLUSTER_MEASURE_PASS = 'Trillion3D cluster measure'
/** The occlusion step between the two visibility passes, one compute pass: the Hi-Z pyramid's
 *  build from the depth drawn so far (`../../../visibility/passes/passes.ts`). */
export const HIZ_PASS = 'Trillion3D HiZ'
/** The hardware raster's render passes: the occluders' half and the tested half
 *  (`../../../frame/render/encodeVisSetup.ts`). */
export const VISIBILITY_PRIMARY_PASS = 'Trillion3D visibility primary'
export const VISIBILITY_SECONDARY_PASS = 'Trillion3D visibility secondary'
/** The software raster's passes, the binning of the visible clusters that precedes them — their
 *  decode, their bins, the tessellation's seeding — and the export of the visibility buffer
 *  (`../../../visibility/raster/raster.ts`, `../../../visibility/raster/export.ts`): they write the
 *  same buffer as the hardware raster's passes. */
export const RASTER_BINNING_PASS = 'Trillion3D raster binning'
export const RASTER_OCCLUDER_DEPTH_PASS = 'Trillion3D raster occluder depth'
export const RASTER_TESTED_DEPTH_PASS = 'Trillion3D raster tested depth'
export const RASTER_IDENTIFIERS_PASS = 'Trillion3D raster identifiers'
export const RASTER_OCCLUDER_HIZ_PASS = 'Trillion3D raster occluder hiz'
export const RASTER_RESOLVE_PASS = 'Trillion3D raster resolve'
export const RASTER_DEPTH_EXPORT_PASS = 'Trillion3D raster depth export'
/** The surfaces' clear when the image draws no material
 *  (`../../../frame/render/encodeVisSetup.ts`). */
export const EMPTY_SURFACES_PASS = 'Trillion3D empty surfaces'
/** The material resolve's clear of the surfaces and the feedback target, before its compute pass
 *  stores the classes' pixels (`../../../materials/classes/materialPasses.ts`). */
export const MATERIAL_SURFACES_PASS = 'Trillion3D material surfaces v1'
/** The resolve's compute pass: the shading bins (`../../../visibility/shader/shadeBinKernelsWgsl.ts`),
 *  then each class's shading of its bin, each pixel decoding its own triangle — the material pass's
 *  time. */
export const MATERIAL_COMPUTE_PASS = 'Trillion3D material bins and shading'
/** The material pass as `gpuTimingDetail` splits it: its bins' pass, and a pass for each class's shading, whose
 *  label ends with the class's key (`MATERIAL_SHADING_PASS_PREFIX`). */
export const MATERIAL_BINS_PASS = 'Trillion3D material bins'
export const MATERIAL_SHADING_PASS_PREFIX = 'Trillion3D material shading '
/** The texture feedback's reduction of the tile atlases (`../../webgpu/tile/`). */
export const TEXTURE_FEEDBACK_REDUCE_PASS = 'Trillion3D texture feedback reduce'
/** The tile pools' victim queues, ranked on the places the feedback stamped
 *  (`../../../materials/virtual/evictSort.ts`). */
export const TEXTURE_EVICTION_PASS = 'Trillion3D texture eviction queue'
/** The blend passes (`../../webgpu/blend/`): the transparents — every layer, the transmissive ones
 *  under the dual blend among them — the distortion's
 *  accumulation and application, the order and expansion, the display mask and the display filter. */
export const TRANSPARENTS_PASS = 'Trillion3D transparents'
export const BLEND_RESPONSIVE_PASS = 'Trillion3D blend responsiveness'
/** The motion each layer drew, which the temporal pass may have a pixel's history follow (`../../../blend/draw.ts`, `drawLayerMotion`). */
export const BLEND_LAYER_MOTION_PASS = 'Trillion3D blend layers motion'
/** The sky surfaces drawn into the lit image ahead of the atmosphere, the fog and the clouds (`../../../frame/render/encodeSkyPass.ts`). */
export const SKY_SURFACES_PASS = 'Trillion3D sky surfaces'
/** The alpha holdout (`../../../blend/holdout.ts`): the target's start from the lit image's alpha, the
 *  layers drawn into it, and its visibility laid back over the lit image's alpha. */
export const HOLDOUT_START_PASS = 'Trillion3D alpha holdout start'
export const BLEND_HOLDOUT_PASS = 'Trillion3D blend alpha holdout'
/** The translucent surfaces' mark of the probe cache (`../../../blend/radianceMark.ts`). */
export const RADIANCE_MARK_PASS = 'Trillion3D translucent radiance mark'
export const HOLDOUT_APPLY_PASS = 'Trillion3D alpha holdout apply'
/** The per-pixel sorted translucency (`../../../blend/oit/`): the layers collected per pixel, then composed front to back onto the translucency target. */
export const OIT_COLLECT_PASS = 'Trillion3D sorted translucency collect'
export const OIT_COMBINE_PASS = 'Trillion3D sorted translucency combine'
/** The layers that multiply the scene, drawn on the modulation target, and the composition of the
 *  translucency onto the image (`../../../blend/translucency.ts`). */
export const TRANSLUCENCY_MODULATION_PASS = 'Trillion3D translucency modulation'
export const TRANSLUCENCY_COMPOSE_PASS = 'Trillion3D translucency compose'
export const DISTORTION_PASS = 'Trillion3D distortion'
export const DISTORTION_APPLY_PASS = 'Trillion3D distortion apply'
/** The thin water's passes (`../../../modules/water/`): the copy of the scene without it, its depth,
 *  the tiles that hold it, the mask of its refraction, its shading and the composite of its reflection. */
export const WATER_COPY_PASS = 'Trillion3D water scene copy'
export const WATER_DEPTH_PASS = 'Trillion3D water depth'
export const WATER_MASK_PASS = 'Trillion3D water refraction mask'
export const WATER_PASS = 'Trillion3D water'
export const WATER_TILES_PASS = 'Trillion3D water tiles'
export const WATER_VELOCITY_PASS = 'Trillion3D water velocity'
export const WATER_SUN_SHADOW_PASS = 'Trillion3D water sun shadow'
export const WATER_COMPOSITE_PASS = 'Trillion3D water composite'
/** The images of the water's fine ripples, made once (`thinWaterRipples`). */
export const WATER_RIPPLES_PASS = 'Trillion3D water ripples'
export const WATER_CAUSTICS_PASS = 'Trillion3D water caustics'
export const WATER_CAUSTICS_REACH_PASS = 'Trillion3D water caustics reach'
export const WATER_CAUSTICS_LEVELS_PASS = 'Trillion3D water caustics levels'
export const BLEND_ORDER_PASS = 'Trillion3D blend order and expansion'
export const DISPLAY_MASK_PASS = 'Trillion3D display mask'
export const DISPLAY_FILTER_PASS = 'Trillion3D display filter'
/** The transparents' front surface the reflection trace reads (`../../../lighting/reflections/frontLayer.ts`). */
export const TRANSPARENT_FRONT_PASS = 'Trillion3D transparent front'
/** The transparents' compaction (`../../../blend/transparent/compact.ts`) and occlusion test
 *  (`../../../gpu/core/transparentOcclusion.ts`). */
export const TRANSPARENT_COMPACTION_PASS = 'Trillion3D transparent compaction'
export const TRANSPARENT_OCCLUSION_PASS = 'Trillion3D transparent occlusion'
/** The root boxes' test against the depth pyramid: the pass that derives their corners (`../../../visibility/hzbOcclusion/`); the test itself is the transparent occlusion's. */
export const HZB_OCCLUSION_PASS = 'Trillion3D hzb occlusion roots'
/** The root boxes under hardware occlusion queries: the boxes drawn against the depth with a query a group, and the pass that turns the counts into verdicts (`../../../visibility/hardwareOcclusion/`). */
export const HARDWARE_OCCLUSION_BOX_PASS = 'Trillion3D hardware occlusion boxes'
export const HARDWARE_OCCLUSION_SMALL_DEPTH_PASS = 'Trillion3D hardware occlusion small depth'
export const HARDWARE_OCCLUSION_VERDICT_PASS = 'Trillion3D hardware occlusion verdicts'
/** The particle step and draw, as the GPU timings name them (`passesGpu`). */
export const PARTICLES_PASS = 'Trillion3D particles'
export const PARTICLE_DRAW_PASS = 'Trillion3D particle draw'
/** The light lists' pass; `gpuLightListsMs` is read under this name, not by its rank. */
export const LIGHT_TILES_PASS = 'Trillion3D light tiles v1'
/** The bounce pass — the cells the image reads marked, the table's writes, then the probes' update and
 *  the snapshot's follow-up —; the "Bounce" step is read under this name, not by its rank. */
export const BOUNCE_PASS = 'Trillion3D bounce v1'
/** The view probes' compute pass: the probes placed on the image, traced, filtered, read by each pixel
 *  and blended with its history (`../../../modules/bounce/viewProbes/encode.ts`); timed with the bounce. */
export const VIEW_PROBE_PASS = 'Trillion3D view probes'
/** The reflections' compute pass of the depth pyramid's nearest mips (`../../../lighting/reflections/frame.ts`). */
export const REFLECTION_PASS = 'Trillion3D reflections'
/** The reflections' tile classification and screen stage, both surfaces' (`../../../modules/reflections/trace/trace.ts`). */
export const REFLECTION_TRACE_PASS = 'Trillion3D reflection trace'
/** The reflections' scene stage, the rays the screen left, both surfaces'. */
export const REFLECTION_SCENE_PASS = 'Trillion3D reflection scene'
/** The reflections' hit shading, both surfaces': the traces collected, sorted by material and lit again. */
export const REFLECTION_HIT_SHADING_PASS = 'Trillion3D reflection hit shading'
/** The reflections' denoising, each kernel timed alone, both surfaces': the clear of the tiles that trace nothing, the spatial reuse (the resolve), the
 *  temporal accumulation, the last pass over the resolve tiles (the bilateral filter), and the opaque depth kept for the next image. */
export const REFLECTION_CLEAR_PASS = 'Trillion3D reflection clear'
/** The own rays of the outlines of what a sharp reflection shows, the opaque surface's, between the clear and the resolve, where an image
 *  casts them (`../../../modules/reflections/trace/ownRaysWgsl.ts`): the marking of the blocks, then each round's trace and answer. */
export const REFLECTION_OWN_RAYS_PASS = 'Trillion3D reflection own rays'
export const REFLECTION_RESOLVE_PASS = 'Trillion3D reflection resolve'
export const REFLECTION_TEMPORAL_PASS = 'Trillion3D reflection temporal'
export const REFLECTION_BILATERAL_PASS = 'Trillion3D reflection bilateral'
export const REFLECTION_KEEP_DEPTH_PASS = 'Trillion3D reflection keep depth'
/** The lighting's passes, in their order (`../../../lighting/deferred/deferred.ts`), all timed with the
 *  Lighting stage: the classification of the surfaces into tiles, the lit image's one
 *  pass, which draws the background, the surfaces as they are, the emission, then the directional
 *  lights', the local lights' and the indirect light's draws, in that order, and the fog laid over
 *  the whole image (`../../../lighting/fog/fogPass.ts`). */
export const TILE_CLASSIFICATION_PASS = 'Trillion3D tile classification'
export const SURFACE_COLOUR_PASS = 'Trillion3D surface colour'
export const HEIGHT_FOG_PASS = 'Trillion3D height fog'
/** The fog drawn into textures of its own, their blur chain and the pass that lays them over the lit
 *  image (`../../../lighting/fog/separate.ts`). */
export const FOG_SEPARATE_PASS = 'Trillion3D fog separate composition'
export const FOG_BLUR_PASS = 'Trillion3D fog blur'
export const FOG_UPSAMPLE_PASS = 'Trillion3D fog upsample'
/** The temporal filter of the fog texture's second level (`../../../lighting/fog/separateTemporal.ts`). */
export const FOG_TEMPORAL_PASS = 'Trillion3D fog temporal'
/** The baked light volume's light on the pixels, gathered before the indirect pass reads it
 *  (`../../../lighting/deferred/volumetricLightPass.ts`). */
export const VOLUMETRIC_LIGHT_PASS = 'Trillion3D baked light volume light'
/** The debug view that draws a sphere for each sample of the baked light volume, into the lit image (`../../../modules/bakedLight/visualize.ts`). */
export const BAKED_LIGHT_VOLUME_VISUALIZE_PASS = 'Trillion3D baked light volume visualize'
/** The fog's volume, built before the lighting reads it: the furthest depth of its cells, the light
 *  each scatters, the sum along each column (`../../../modules/fog/passes.ts`). */
export const FOG_VOLUME_PASS = 'Trillion3D fog volume'
/** The translucent light volume: the light of every light injected into the two cascades of cells around the camera, filtered
 *  and packed, which the see-through surfaces lit from it read (`../../../modules/translucentLightVolume/gpu.ts`). */
export const TRANSLUCENT_LIGHT_VOLUME_PASS = 'Trillion3D translucent light volume'
/** The debug view that draws a sphere for each cell of the volume, into the lit image (`../../../modules/translucentLightVolume/debugSpheres.ts`). */
export const TRANSLUCENT_LIGHT_VOLUME_SPHERES_PASS = 'Trillion3D translucent light volume spheres'
/** The translucency global illumination volume: the cones of every cell of the view-fitted grid traced, filtered and integrated into the
 *  harmonics the see-through surfaces read their indirect light from (`../../../modules/bounce/translucentBounce/gpu.ts`). */
export const TRANSLUCENT_BOUNCE_PASS = 'Trillion3D translucency global illumination'
/** The traced translucency: the rays through the see-through surfaces, their denoising, and their composition onto the lit image
 *  (`../../../modules/reflections/translucency/stage.ts`). */
export const TRACED_TRANSLUCENCY_TRACE_PASS = 'Trillion3D traced translucency trace'
export const TRACED_TRANSLUCENCY_DENOISE_PASS = 'Trillion3D traced translucency denoise'
export const TRACED_TRANSLUCENCY_COMPOSE_PASS = 'Trillion3D traced translucency compose'
/** The screen-space ambient occlusion's passes — the setups of the coarser resolutions, the searches and the last
 *  one that writes the texture the lighting reads (`../../../modules/ambientOcclusion/frame.ts`). */
export const AMBIENT_OCCLUSION_PASS = 'Trillion3D ambient occlusion'
/** The screen-space subsurface scattering: the tile classification, the setup, the two scatterings and the recombine
 *  (`../../../modules/subsurface/frame.ts`). */
export const SUBSURFACE_PASS = 'Trillion3D subsurface scattering'
/** The clear of the responsiveness the blends write and the temporal analysis reads
 *  (`../../../blend/responsive.ts`). */
export const RESPONSIVE_CLEAR_PASS = 'Trillion3D responsiveness clear'
/** The velocity stage: the motion of every render texel, drawn before the lighting for the passes
 *  that read it (`../../../post/taa/velocity.ts`). */
export const VELOCITY_PASS = 'Trillion3D velocity'
/** The temporal resolve's passes, in their order (`../../../post/taa/`), the steps of one compute run
 *  (`../../../gpu/core/lazyComputePass.ts`): one compute pass, timed as one under the first's label —
 *  the dilated velocity's holds the chain's time — unless the image times the steps apart
 *  (`gpuTimingDetail`): the velocity dilated to each texel's closest surface; the render-resolution
 *  histories reprojected (the last image's frame and the frame a pixel may be resurrected from);
 *  the thin geometry detection; the shading rejection (the flicker measure first) and the merge of
 *  the frames; the spatial anti-aliaser; the history update; the history brought down to the display;
 *  the display layers brought down beside it. */
export const TAA_DILATE_VELOCITY_PASS = 'Trillion3D temporal dilate velocity'
export const TAA_DECIMATE_HISTORY_PASS = 'Trillion3D temporal decimate history'
export const TAA_MEASURE_FLICKERING_LUMA_PASS = 'Trillion3D temporal measure flickering luma'
export const TAA_MEASURE_THIN_COVERAGE_PASS = 'Trillion3D temporal measure thin geometry coverage'
export const TAA_DETECT_THIN_GEOMETRY_PASS = 'Trillion3D temporal detect thin geometry'
export const TAA_RELAX_THIN_GEOMETRY_PASS = 'Trillion3D temporal thin geometry weight relaxation'
export const TAA_REJECT_SHADING_PASS = 'Trillion3D temporal reject shading'
export const TAA_SPATIAL_ANTI_ALIASING_PASS = 'Trillion3D temporal spatial anti-aliasing'
export const TAA_HOLD_PLACES_PASS = 'Trillion3D temporal hold places'
export const TAA_UPDATE_HISTORY_PASS = 'Trillion3D temporal update history'
export const TAA_RESOLVE_HISTORY_PASS = 'Trillion3D temporal resolve history'
export const TAA_RESOLVE_LAYERS_PASS = 'Trillion3D temporal resolve display layers'
/** The automatic exposure's histogram and update, one compute pass (`../../../post/exposure/meter.ts`). */
export const EXPOSURE_PASS = 'Trillion3D exposure'
/** The scene's half-size copy and its chain of ever smaller levels, which the bloom and the local
 *  exposure read (`../../../post/filters/sceneChain.ts`). */
export const DOWNSAMPLE_PASS = 'Trillion3D scene downsample'
/** The local exposure's grid of the image's log luminance, its blurred luminance and its blur
 *  (`../../../post/finish/local.ts`). */
export const LOCAL_EXPOSURE_PASS = 'Trillion3D local exposure'
/** The tone table's baking: the colour the display shows for every light of a small cube, which the
 *  composition reads (`../../../lighting/toneLut.ts`). */
export const TONE_TABLE_PASS = 'Trillion3D tone table'
/** Every pass of the motion blur: the flattening of the motion, the spread of its tiles, the
 *  classifying of the filter tiles and the filter itself (`../../../modules/effects/webgpuMotionBlur.ts`). */
export const MOTION_BLUR_PASS = 'Trillion3D motion blur'
/** Every pass of the depth of field: the setup of the circles of confusion, their tiles, the reduction of
 *  the setup, the bokeh tables, the gather of each layer and its post-filter, the scattered sprites, the
 *  recombine (`../../../modules/effects/webgpuDepthOfField.ts`). */
export const DEPTH_OF_FIELD_PASS = 'Trillion3D depth of field'
/** Every pass of the bloom: the threshold and local exposure setup, the levels' downsample and
 *  blur, their sum (`../../../modules/effects/webgpuBloom.ts`). */
export const BLOOM_PASS = 'Trillion3D bloom'
/** Both passes of every outline, its scan and its line over the display image
 *  (`../../../modules/effects/webgpuOutline.ts`). */
export const OUTLINE_PASS = 'Trillion3D outline'
/** Each post-process material's full-screen pass, and the copy of its result onto the display image
 *  (`../../../post/materials/postMaterials.ts`). */
export const POST_MATERIAL_PASS = 'Trillion3D post-process material'
/** The emission of the marked depth and stencil from the visibility of the objects asking for them
 *  (`../../../visibility/markedDepth/markedDepthEmit.ts`). */
export const MARKED_DEPTH_PASS = 'Trillion3D marked depth'
/** The HDR composition, alone or presenting the canvas too (`../../../lighting/deferred/deferred.ts`). */
export const HDR_COMPOSITION_PASS = 'Trillion3D HDR composition'
export const HDR_PRESENT_PASS = 'Trillion3D HDR composition + present'
/** The presents that draw straight to the canvas (`../../../gpu/core/presentation.ts`) or to a view
 *  (`../../../gpu/core/presentAt.ts`). */
export const DIRECT_PRESENT_PASS = 'Trillion3D direct present'
export const VIEW_PRESENT_PASS = 'Trillion3D view present'
/** The guides drawn over the image (`../../../modules/guides/guidePass.ts`). */
export const GUIDE_PASS = 'Trillion3D guides'
/** The guides' ground grids, each layer's drawn over the display seen as light before its other
 *  guides (`../../../modules/guides/guideGridPass.ts`). */
export const GUIDE_GRID_PASS = 'Trillion3D guide grid'
/** The x-ray view's edges, drawn over the lit image (`../../../visibility/passes/xray.ts`). */
export const XRAY_PASS = 'Trillion3D x-ray'
/** The edges of the triangles the image shows — the wireframe view's, the mesh edges laid over a
 *  view —, drawn over the composed image (`../../../visibility/passes/meshEdges.ts`). */
export const MESH_EDGES_PASS = 'Trillion3D mesh edges'
/** The frame-difference view, the display image against the one before, onto the canvas
 *  (`../../see/frameDifference.ts`). */
export const FRAME_DIFFERENCE_PASS = 'Trillion3D frame difference'
/** The see-through views' background, laid before their transparents
 *  (`../../../visibility/passes/xray.ts`). */
export const SEE_THROUGH_BACKGROUND_PASS = 'Trillion3D see-through background'
/** The capture of the emission and occlusion layer (`../../../frame/io/surfaceCapture.ts`). */
export const CAPTURE_PASS = 'Trillion3D capture emission and occlusion'

/** The hair strands' passes (`../../../modules/hair/`): the tangents of the groups, the bounds of the instances
 *  and of the macro groups, the transmittance of the ribbons, the tiles they touch, the clear and the
 *  raster of the visibility samples and their compaction; their labels open with this. They form
 *  one family, as one scope holds them in a frame, and are filed with the geometry. */
export const HAIR_STRANDS_PASS_PREFIX = 'Trillion3D hair strands '
/** The family of the hair strands' passes. */
const HAIR_STRANDS_PASSES = definePassFamily({
  prefix: HAIR_STRANDS_PASS_PREFIX,
  stage: 'geometry',
  block: 'other',
})
/** The grass blades' passes (`../../../modules/terrain/grass/blades/`) — their push field, their
 *  seeding, their raster into the surfaces and the depth pyramid sealed over them —; their labels
 *  open with this. They form one family, filed with the geometry they write into the surfaces. */
export const GRASS_BLADES_PASS_PREFIX = 'Trillion3D grass blades '
/** The grass blades' push field's pass (`../../../modules/terrain/grass/blades/pushers.ts`), one of
 *  the family. */
export const GRASS_BLADES_PUSH_FIELD_PASS = `${GRASS_BLADES_PASS_PREFIX}push field`
/** The grass blades' shadows' compute pass (`../../../modules/terrain/grass/blades/shadowPass.ts`):
 *  it draws into the shadow maps' pages, so it is filed with the shadows, its family declared
 *  before the blades' own (`GRASS_BLADES_SHADOW_PASSES`). */
export const GRASS_BLADES_SHADOW_PASS = `${GRASS_BLADES_PASS_PREFIX}shadow`
/** The family of the grass blades' shadows' passes. */
const GRASS_BLADES_SHADOW_PASSES = definePassFamily({
  prefix: GRASS_BLADES_SHADOW_PASS,
  stage: 'shadows',
  block: 'other',
})
/** The family of the grass blades' passes. */
const GRASS_BLADES_PASSES = definePassFamily({
  prefix: GRASS_BLADES_PASS_PREFIX,
  stage: 'geometry',
  block: 'other',
})

/** The surface atlas's update (`../../../lighting/surfaceAtlas/frame.ts`): the captures of the pages the image asks for — their
 *  surfaces shaded, resolved to the imprints' encodings, copied into the atlas — in one compute pass. */
export const SURFACE_ATLAS_PASS = 'Trillion3D surface atlas'
/** The surface atlas's lighting (`../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts`): the update context, the direct
 *  light, the radiosity and the final light of the pages' texels, in one compute pass. */
export const SURFACE_ATLAS_LIGHTING_PASS = 'Trillion3D surface atlas lighting'
/** What every allocation of the surface atlas's atlases is labelled with (`../../../lighting/surfaceAtlas/atlases.ts`). */
export const SURFACE_ATLAS_LABEL = 'Trillion3D surface atlas'

/** The paged shadow maps' passes: their labels carry their chunk, set or kernel. */
export const PAGED_SHADOW_PASSES = definePassFamily({
  prefix: PAGED_SHADOW_PASS_PREFIX,
  stage: 'shadows',
  block: 'other',
})

/** The passes whose labels carry what they work on (a face, a cascade, a kernel) and so are filed by
 *  the prefix their labels open with, each stage's in the order of the frame. Every label of a family
 *  is a pass the profile would otherwise leave "unclassified". */
const family = (stage: PassFiling['stage'], ...prefixes: readonly string[]) =>
  prefixes.map((prefix) => definePassFamily({ prefix, stage, block: 'other' }))
export const OTHER_PASS_FAMILIES = [
  // Geometry pages installed on the device, and the picking ray queries (`../../../gpu/core/selection.ts`).
  ...family('residency', 'Trillion3D page install'),
  ...family('selection', 'Trillion3D ray query'),
  HAIR_STRANDS_PASSES,
  // The blades' shadows before the blades: their labels open with the blades' prefix too.
  GRASS_BLADES_SHADOW_PASSES,
  GRASS_BLADES_PASSES,
  // The distance fields and what traces them: the shadow of the sun is a shadow, the rest light.
  ...family('shadows', 'Trillion3D sun field shadow'),
  ...family(
    'lighting',
    'Trillion3D field-sky occlusion',
    'Trillion3D world field',
    'Trillion3D mesh field',
  ),
  // The sky and what it lights: the atmosphere's lookup tables, the sky drawn over the image, the
  // haze on the opaque surfaces, the clouds, the light shafts, the sky light capture and its filters,
  // the fog spheres and the rewrite of the surfaces; the path tracer's samples, tables and display
  // (`../../../modules/pathTracing/`).
  ...family(
    'lighting',
    'Trillion3D path tracer',
    'Trillion3D air',
    'Trillion3D sky',
    'Trillion3D opaque haze',
    'Trillion3D cloud',
    'Trillion3D light shafts',
    'Trillion3D fog local volumes',
    'Trillion3D surface rewrite',
    // The kernels of the debug views that append lines (the volume's cell counts and boxes, the scene tables'), and their last kernel.
    'Trillion3D debug lines appended',
  ),
  // The surface atlas's imprint captures, feedback, clears and debug views (its update and lighting
  // keep their own rows below).
  ...family('surfaceAtlas', 'Trillion3D imprint capture', 'Trillion3D surface atlas '),
  ...family('diagnostic', 'Trillion3D inspection reflection'),
]
/** The material pass's per-class detail passes, filed with the material pass (`geometry`,
 *  `materials`); its bins pass is declared below. */
export const MATERIAL_DETAIL_FAMILIES = [
  definePassFamily({ prefix: MATERIAL_SHADING_PASS_PREFIX, stage: 'geometry', block: 'materials' }),
]

/** The stage and block of each pass labelled above. */
export const ENGINE_PASSES = [
  definePass({ label: COMPOSE_ROOTS_PASS, stage: 'animations', block: 'other' }),
  definePass({ label: COMPOSE_ROWS_PASS, stage: 'animations', block: 'other' }),
  definePass({ label: ROOT_BOXES_PASS, stage: 'animations', block: 'other' }),
  definePass({ label: TREE_LEAVES_PASS, stage: 'selection', block: 'visibility' }),
  definePass({ label: TREE_REFIT_PASS, stage: 'selection', block: 'visibility' }),
  definePass({ label: DAG_SELECTION_PASS, stage: 'selection', block: 'visibility' }),
  definePass({ label: CLUSTER_MEASURE_PASS, stage: 'selection', block: 'visibility' }),
  definePass({ label: HIZ_PASS, stage: 'hiZ', block: 'visibility' }),
  definePass({ label: VISIBILITY_PRIMARY_PASS, stage: 'geometry', block: 'visibility' }),
  definePass({ label: VISIBILITY_SECONDARY_PASS, stage: 'geometry', block: 'visibility' }),
  definePass({ label: RASTER_BINNING_PASS, stage: 'geometry', block: 'visibility' }),
  definePass({ label: RASTER_OCCLUDER_DEPTH_PASS, stage: 'geometry', block: 'visibility' }),
  definePass({ label: RASTER_TESTED_DEPTH_PASS, stage: 'geometry', block: 'visibility' }),
  definePass({ label: RASTER_IDENTIFIERS_PASS, stage: 'geometry', block: 'visibility' }),
  definePass({ label: RASTER_OCCLUDER_HIZ_PASS, stage: 'hiZ', block: 'visibility' }),
  definePass({ label: RASTER_RESOLVE_PASS, stage: 'geometry', block: 'visibility' }),
  definePass({ label: RASTER_DEPTH_EXPORT_PASS, stage: 'geometry', block: 'visibility' }),
  definePass({ label: EMPTY_SURFACES_PASS, stage: 'geometry', block: 'materials' }),
  definePass({ label: MATERIAL_COMPUTE_PASS, stage: 'geometry', block: 'materials' }),
  definePass({ label: MATERIAL_BINS_PASS, stage: 'geometry', block: 'materials' }),
  definePass({ label: MATERIAL_SURFACES_PASS, stage: 'geometry', block: 'materials' }),
  definePass({ label: TEXTURE_FEEDBACK_REDUCE_PASS, stage: 'textures', block: 'other' }),
  definePass({ label: TEXTURE_EVICTION_PASS, stage: 'textures', block: 'other' }),
  definePass({ label: TRANSPARENTS_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: BLEND_RESPONSIVE_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: BLEND_LAYER_MOTION_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: HOLDOUT_START_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: BLEND_HOLDOUT_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: RADIANCE_MARK_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: HOLDOUT_APPLY_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: OIT_COLLECT_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: OIT_COMBINE_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: TRANSLUCENCY_MODULATION_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: TRANSLUCENCY_COMPOSE_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: DISTORTION_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: DISTORTION_APPLY_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: WATER_COPY_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: WATER_DEPTH_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: WATER_MASK_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: WATER_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: WATER_TILES_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: WATER_VELOCITY_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: WATER_SUN_SHADOW_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: WATER_COMPOSITE_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: WATER_RIPPLES_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: WATER_CAUSTICS_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: WATER_CAUSTICS_REACH_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: WATER_CAUSTICS_LEVELS_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: TRANSPARENT_COMPACTION_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: TRANSPARENT_OCCLUSION_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: HZB_OCCLUSION_PASS, stage: 'hiZ', block: 'visibility' }),
  definePass({ label: HARDWARE_OCCLUSION_BOX_PASS, stage: 'hiZ', block: 'visibility' }),
  definePass({ label: HARDWARE_OCCLUSION_SMALL_DEPTH_PASS, stage: 'hiZ', block: 'visibility' }),
  definePass({ label: HARDWARE_OCCLUSION_VERDICT_PASS, stage: 'hiZ', block: 'visibility' }),
  definePass({ label: BLEND_ORDER_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: DISPLAY_MASK_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: DISPLAY_FILTER_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: TRANSPARENT_FRONT_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: PARTICLE_DRAW_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: SURFACE_ATLAS_PASS, stage: 'surfaceAtlas', block: 'other' }),
  definePass({ label: SURFACE_ATLAS_LIGHTING_PASS, stage: 'surfaceAtlas', block: 'other' }),
  definePass({ label: LIGHT_TILES_PASS, stage: 'lightLists', block: 'other' }),
  definePass({ label: BOUNCE_PASS, stage: 'bounce', block: 'other' }),
  definePass({ label: VIEW_PROBE_PASS, stage: 'bounce', block: 'other' }),
  definePass({ label: REFLECTION_PASS, stage: 'reflections', block: 'other' }),
  definePass({ label: REFLECTION_TRACE_PASS, stage: 'reflections', block: 'other' }),
  definePass({ label: REFLECTION_SCENE_PASS, stage: 'reflections', block: 'other' }),
  definePass({ label: REFLECTION_HIT_SHADING_PASS, stage: 'reflections', block: 'other' }),
  definePass({ label: REFLECTION_CLEAR_PASS, stage: 'reflections', block: 'other' }),
  definePass({ label: REFLECTION_OWN_RAYS_PASS, stage: 'reflections', block: 'other' }),
  definePass({ label: REFLECTION_RESOLVE_PASS, stage: 'reflections', block: 'other' }),
  definePass({ label: REFLECTION_TEMPORAL_PASS, stage: 'reflections', block: 'other' }),
  definePass({ label: REFLECTION_BILATERAL_PASS, stage: 'reflections', block: 'other' }),
  definePass({ label: REFLECTION_KEEP_DEPTH_PASS, stage: 'reflections', block: 'other' }),
  definePass({ label: PARTICLES_PASS, stage: 'physics', block: 'other' }),
  definePass({ label: TILE_CLASSIFICATION_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: SURFACE_COLOUR_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: HEIGHT_FOG_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: SKY_SURFACES_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: FOG_SEPARATE_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: FOG_BLUR_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: FOG_UPSAMPLE_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: FOG_TEMPORAL_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: LIGHT_PATTERN_ATLAS_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: FOG_SUN_LIGHT_PATTERN_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: TOON_PROFILE_BAKE_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: RECT_ATLAS_ADD_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: RECT_ATLAS_COPY_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: RECT_ATLAS_FILTER_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: RECT_ATLAS_CLEAR_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: RECT_ATLAS_DEBUG_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: RECT_ATLAS_BLIT_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: LIGHT_PROFILE_DEBUG_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: LIGHT_PROFILE_BLIT_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: LIGHT_SHAPE_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: VOLUMETRIC_LIGHT_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: BAKED_LIGHT_VOLUME_VISUALIZE_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: FOG_VOLUME_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: TRANSLUCENT_LIGHT_VOLUME_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: TRANSLUCENT_LIGHT_VOLUME_SPHERES_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: TRANSLUCENT_BOUNCE_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: TRACED_TRANSLUCENCY_TRACE_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: TRACED_TRANSLUCENCY_DENOISE_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: TRACED_TRANSLUCENCY_COMPOSE_PASS, stage: 'transparents', block: 'other' }),
  definePass({ label: AMBIENT_OCCLUSION_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: SUBSURFACE_PASS, stage: 'lighting', block: 'other' }),
  definePass({ label: RESPONSIVE_CLEAR_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: VELOCITY_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_DILATE_VELOCITY_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_DECIMATE_HISTORY_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_MEASURE_FLICKERING_LUMA_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_MEASURE_THIN_COVERAGE_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_DETECT_THIN_GEOMETRY_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_RELAX_THIN_GEOMETRY_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_REJECT_SHADING_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_SPATIAL_ANTI_ALIASING_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_HOLD_PLACES_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_UPDATE_HISTORY_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_RESOLVE_HISTORY_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: TAA_RESOLVE_LAYERS_PASS, stage: 'antialiasing', block: 'other' }),
  definePass({ label: EXPOSURE_PASS, stage: 'effects', block: 'other' }),
  definePass({ label: DOWNSAMPLE_PASS, stage: 'effects', block: 'other' }),
  definePass({ label: LOCAL_EXPOSURE_PASS, stage: 'effects', block: 'other' }),
  definePass({ label: TONE_TABLE_PASS, stage: 'effects', block: 'other' }),
  definePass({ label: MOTION_BLUR_PASS, stage: 'effects', block: 'other' }),
  definePass({ label: DEPTH_OF_FIELD_PASS, stage: 'effects', block: 'other' }),
  definePass({ label: BLOOM_PASS, stage: 'effects', block: 'other' }),
  definePass({ label: OUTLINE_PASS, stage: 'effects', block: 'other' }),
  definePass({ label: POST_MATERIAL_PASS, stage: 'effects', block: 'other' }),
  definePass({ label: MARKED_DEPTH_PASS, stage: 'geometry', block: 'visibility' }),
  definePass({ label: HDR_COMPOSITION_PASS, stage: 'present', block: 'other' }),
  definePass({ label: HDR_PRESENT_PASS, stage: 'present', block: 'other' }),
  definePass({ label: DIRECT_PRESENT_PASS, stage: 'present', block: 'other' }),
  definePass({ label: VIEW_PRESENT_PASS, stage: 'present', block: 'other' }),
  definePass({ label: GUIDE_PASS, stage: 'present', block: 'other' }),
  definePass({ label: GUIDE_GRID_PASS, stage: 'present', block: 'other' }),
  // The views that show how the engine works, and the inspection's rays: an instrument's work.
  definePass({ label: XRAY_PASS, stage: 'diagnostic', block: 'other' }),
  definePass({ label: MESH_EDGES_PASS, stage: 'diagnostic', block: 'other' }),
  definePass({ label: FRAME_DIFFERENCE_PASS, stage: 'diagnostic', block: 'other' }),
  definePass({ label: SEE_THROUGH_BACKGROUND_PASS, stage: 'present', block: 'other' }),
  definePass({ label: CAPTURE_PASS, stage: 'present', block: 'other' }),
]
