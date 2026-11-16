/** The diagnostic views of the heterogeneous volumes' voxel grids, each by the debug mode (1 to 9, `heterogeneousVolumesDebug`) that finds the
 *  transmittance through the grids the way it names: they replace the volumes' image while the grids are built (`heterogeneousVolumesShadowsPipeline` 1). */
export const HETEROGENEOUS_VOLUME_GRID_VIEWS = {
  /** The debug mode 1: the transmittance walked cell by cell through the voxel grids. */
  'heterogeneous-volumes-dda-marching': 1,
  /** The debug mode 2: the transmittance by samples, a voxel apart, along each ray. */
  'heterogeneous-volumes-sample-marching': 2,
  /** The debug mode 3: the samples' transmittance, each with the majorant of its cell. */
  'heterogeneous-volumes-sample-majorant': 3,
  /** The debug mode 4: the samples' transmittance, each with the grid's greatest majorant. */
  'heterogeneous-volumes-sample-max-majorant': 4,
  /** The debug mode 5: the samples' transmittance, the majorant grid's cells walked in turn. */
  'heterogeneous-volumes-sample-majorant-dda': 5,
  /** The debug mode 6: the transmittance by spectral weighted delta tracking. */
  'heterogeneous-volumes-delta-tracking': 6,
  /** The debug mode 7: the transmittance by ratio tracking. */
  'heterogeneous-volumes-ratio-tracking': 7,
  /** The debug mode 8: the transmittance by spectral ratio tracking. */
  'heterogeneous-volumes-spectral-ratio-tracking': 8,
  /** The debug mode 9: the transmittance by delta tracking, the majorant grid's cells walked. */
  'heterogeneous-volumes-tracking-majorant-dda': 9,
} as const
/** The name of a view of the heterogeneous volumes' voxel grids (`HETEROGENEOUS_VOLUME_GRID_VIEWS`),
 *  as `world.diagnostic.mode` takes it. */
export type HeterogeneousVolumeGridView = keyof typeof HETEROGENEOUS_VOLUME_GRID_VIEWS
/** The virtual shadow map views drawn from the last ray of each pixel, each by the mode id (a bit) the projection writes it with. */
export const VIRTUAL_SHADOW_MAP_VIEWS = {
  /** The share of light reaching each surface, as the bit 1 of the mode id. */
  'virtual-shadow-map-shadow-factor': 1,
  /** The clipmap or mip level each ray read, as the bit 2 of the mode id. */
  'virtual-shadow-map-clipmap-or-mip': 2,
  /** The virtual page each pixel reads, as the bit 4 of the mode id. */
  'virtual-shadow-map-virtual-page': 4,
  /** Whether the page each pixel reads is kept from the last image, as the bit 8. */
  'virtual-shadow-map-cached-page': 8,
  /** The rays traced for each pixel against the most, as the bit 16 of the mode id. */
  'virtual-shadow-map-ray-count': 16,
  /** The distance to the occluder each pixel meets, as the bit 64 of the mode id. */
  'virtual-shadow-map-general-debug': 64,
  /** The page each pixel reads where its static layer was drawn, as the bit 128. */
  'virtual-shadow-map-dirty-page': 128,
  /** The page each pixel reads where its static layer was invalidated, as the bit 256. */
  'virtual-shadow-map-gpu-invalidated-page': 256,
  /** The page each pixel reads where its static layer was merged, as the bit 512. */
  'virtual-shadow-map-merged-page': 512,
  /** How many times the shadow raster drew the texel each pixel reads, as the bit 1024. */
  'virtual-shadow-map-overdraw': 1024,
} as const
/** The name of a view the shadow projection draws (`VIRTUAL_SHADOW_MAP_VIEWS`), as `world.diagnostic.mode` takes it. */
export type VirtualShadowMapView = keyof typeof VIRTUAL_SHADOW_MAP_VIEWS
/** Availability describes real pipeline outputs, never synthetic overlays. */
export type DiagnosticMode =
  | 'beauty'
  | 'xray'
  | 'wireframe'
  | 'triangles'
  | 'clusters'
  | 'lod'
  | 'hlod'
  | 'voxels'
  | 'screen-error'
  | 'materials'
  | 'visibility'
  | 'texture-mip'
  | 'overdraw'
  | 'frame-difference'
  | 'reflections'
  | 'shadows'
  | 'lighting'
  | 'indirect-diffuse'
  | 'no-temporal-aa'
  | 'taa-input'
  | 'taa-rejection'
  | 'taa-validity'
  | 'taa-flicker'
  | 'taa-shading'
  | 'taa-reprojection'
  | 'taa-motion'
  | 'taa-thin'
  | 'taa-material-history'
  | 'surface-cache-albedo'
  | 'surface-cache-normal'
  | 'surface-cache-depth'
  | 'surface-cache-cards'
  | 'surface-cache-fill'
  | 'surface-cache-age'
  | 'hair-light-bounds'
  | 'hair-deep-opacity-maps'
  | 'hair-macro-group-screen-rect'
  | 'hair-voxels-density'
  | 'sampled-lights-overview'
  | 'sampled-lights-shadow-casters'
  | 'sampled-lights-shadow-caster-quality'
  | 'sampled-lights-complexity-opaque'
  | 'sampled-lights-complexity-hair-strands'
  | 'sampled-lights-complexity-front-layer'
  | 'sampled-lights-complexity-volume'
  | 'sampled-lights-complexity-translucency-volume'
  | 'subsurface-profiles'
  | 'virtual-shadow-map-shadow-casters'
  | 'virtual-shadow-map-clipmap-virtual-space'
  | 'virtual-shadow-map-shadow-factor'
  | 'virtual-shadow-map-clipmap-or-mip'
  | 'virtual-shadow-map-virtual-page'
  | 'virtual-shadow-map-cached-page'
  | 'virtual-shadow-map-ray-count'
  | 'virtual-shadow-map-general-debug'
  | 'virtual-shadow-map-dirty-page'
  | 'virtual-shadow-map-gpu-invalidated-page'
  | 'virtual-shadow-map-merged-page'
  | 'virtual-shadow-map-overdraw'
  | 'rect-light-atlas'
  | 'light-profile-atlas'
  | 'surface-cache-direct-stats'
  | 'surface-cache-indirect-stats'
  | 'surface-cache-direct-lighting-stats'
  | 'surface-cache-scene-stats'
  | 'surface-cache-primitive-groups'
  | 'radiance-cache-stats'
  | 'screen-probe-gather-debug'
  | 'screen-probe-tile-stats'
  | 'screen-probe-placement'
  | 'screen-probe-traces'
  | 'screen-probe-history-frames'
  | 'reflection-traces'
  | 'reflection-stages'
  | 'reflection-history'
  | 'radiance-cache-probes'
  | 'scene-visualization'
  | 'material-properties'
  | HeterogeneousVolumeGridView
/** The group a view list shows a view mode in: the normal image, then what the cut drew, the
 *  materials, the light, the temporal antialiasing, the shadow maps, the surface cache, the probes,
 *  the sampled lights, the hair strands and the heterogeneous volumes. */
export type DiagnosticGroup =
  | 'render'
  | 'geometry'
  | 'materials'
  | 'lighting'
  | 'temporal'
  | 'shadowMaps'
  | 'surfaceCache'
  | 'probes'
  | 'sampledLights'
  | 'hair'
  | 'volumes'
/** Whether a view mode is available here, and why not, and the group it is listed in. */
export interface DiagnosticCapability {
  /** Whether it can be shown. */
  available: boolean
  /** Why not. */
  reason: string
  /** The group a view list shows it in: every mode declares one, so a new mode is never left
   *  ungrouped. */
  group: DiagnosticGroup
}
/** Every view mode, each with whether it is available.
 *  @property beauty - The normal image.
 *  @property xray - The edges of every triangle submitted, hidden ones too.
 *  @property wireframe - The edges of every visible triangle, in its surface's colour, over the background.
 *  @property triangles - One colour per triangle. @property clusters - One colour per cluster. @property lod - The detail level drawn.
 *  @property hlod - The HLOD coloration: no proxy, or the proxy level drawn.
 *  @property voxels - What is drawn as voxels, by level, the triangles in grey.
 *  @property screen-error - The error on screen. @property materials - One colour per material.
 *  @property visibility - The pages seen.
 *  @property texture-mip - The texture size read. @property overdraw - Pixels drawn again.
 *  @property frame-difference - What changed since the last image. @property reflections - The
 *  reflected light alone. @property shadows - The shadows' light. @property lighting - The light
 *  on white. @property indirect-diffuse - The indirect light alone on a grey of 0.18.
 *  @property no-temporal-aa - The image with no accumulation.
 *  @property taa-input - The image the accumulation receives. @property taa-rejection - The history
 *  kept, by cause. @property taa-validity - The history held. @property taa-flicker - The flicker
 *  measure. @property taa-shading - The shading rejection, stage by stage.
 *  @property taa-reprojection - The reprojection's restarts. @property taa-motion - The motion the
 *  temporal analysis follows. @property taa-thin - The thin geometry detection.
 *  @property taa-material-history - The responsiveness each pixel carries into the temporal analysis.
 *  @property surface-cache-albedo - The atlas of the cards' surfaces: their albedo.
 *  @property surface-cache-normal - The atlas: the normals the cards captured, in their frames.
 *  @property surface-cache-depth - The atlas: the depth of each texel in its card's box.
 *  @property surface-cache-cards - The atlas: one colour for each card.
 *  @property surface-cache-fill - The atlas: which texels hold a page, the coarsest levels apart.
 *  @property surface-cache-age - The atlas: how long ago each page was captured.
 *  @property hair-light-bounds - The hair strands' deep shadows' settings and bounds over the image.
 *  @property hair-deep-opacity-maps - A deep shadow's depth and layers over the image.
 *  @property hair-macro-group-screen-rect - The pixels each macro group of strands covers.
 *  @property hair-voxels-density - The strands' count along each pixel's ray through the voxels.
 *  @property heterogeneous-volumes-dda-marching - The transmittance through the ortho and frustum voxel grids, walked cell by cell (DDA) from the camera to the opaque surface.
 *  @property heterogeneous-volumes-sample-marching - The transmittance through the ortho grid by samples, steps of a voxel along the ray of each pixel.
 *  @property heterogeneous-volumes-sample-majorant - The transmittance through the ortho grid by samples of the majorant of the cell under each step.
 *  @property heterogeneous-volumes-sample-max-majorant - The transmittance through the ortho grid by samples of the greatest majorant of the grid.
 *  @property heterogeneous-volumes-sample-majorant-dda - The transmittance through the ortho grid by samples, the cells of the majorant grid walked in turn.
 *  @property heterogeneous-volumes-delta-tracking - The transmittance through the ortho grid by spectral weighted delta tracking, one random walk a pixel.
 *  @property heterogeneous-volumes-ratio-tracking - The transmittance through the ortho grid by ratio tracking, one random walk a pixel.
 *  @property heterogeneous-volumes-spectral-ratio-tracking - The transmittance through the ortho grid by spectral ratio tracking, one random walk a pixel.
 *  @property heterogeneous-volumes-tracking-majorant-dda - The transmittance through the ortho grid by delta tracking, the cells of the majorant grid walked in turn.
 *  @property sampled-lights-overview - The shadow casters and their quality of the sampled lighting side by side.
 *  @property sampled-lights-shadow-casters - The surfaces the sampled lighting’s rays meet, one colour each.
 *  @property sampled-lights-shadow-caster-quality - Where the traced surfaces lie off the drawn ones.
 *  @property sampled-lights-complexity-opaque - The lights of the cell under the cursor on the surfaces, sorted by weight, and a heat map of the cost of sampling.
 *  @property sampled-lights-complexity-hair-strands - The same for the hair strands.
 *  @property sampled-lights-complexity-front-layer - The same for the nearest translucent layer.
 *  @property sampled-lights-complexity-volume - The lights of the fog cell under the cursor, sorted by weight.
 *  @property sampled-lights-complexity-translucency-volume - The lights of the translucency lighting volume cell under the cursor, sorted by weight.
 *  @property subsurface-profiles - The subsurface profile of each pixel as a coloured, lettered map.
 *  @property virtual-shadow-map-shadow-casters - The box of every placement whose casters invalidate the shadow pages, in the colour of its class, with the legend.
 *  @property virtual-shadow-map-clipmap-virtual-space - The first sun's shadow clipmap in the virtual space of its levels, over the image in grey.
 *  @property virtual-shadow-map-shadow-factor - The share of light that reaches the surface, from blue-black in shadow to yellow lit, the lights added.
 *  @property virtual-shadow-map-clipmap-or-mip - The clipmap level (a sun) or mip level (a local light) the last ray of each pixel read, one colour a level.
 *  @property virtual-shadow-map-virtual-page - The virtual page each pixel reads, one colour a page, mixed with the level and the share of light.
 *  @property virtual-shadow-map-cached-page - Whether the page each pixel reads is kept from the last image (green) or drawn again (red both layers, blue the dynamic one, yellow-green a page kept by force).
 *  @property virtual-shadow-map-ray-count - The rays the lights traced for each pixel against the most they trace, from green to red.
 *  @property virtual-shadow-map-general-debug - The distance to the occluder each pixel meets, in grey.
 *  @property virtual-shadow-map-dirty-page - The page each pixel reads: yellow-red where its static layer was drawn, green where its dynamic layer was.
 *  @property virtual-shadow-map-gpu-invalidated-page - The page each pixel reads: red where its static layer was invalidated by the casters, green where its dynamic layer was.
 *  @property virtual-shadow-map-merged-page - The page each pixel reads: red where the static layer was drawn and merged into the dynamic one, green elsewhere.
 *  @property virtual-shadow-map-overdraw - How many times the shadow raster drew a texel of the page each pixel reads, from dark to bright.
 *  @property rect-light-atlas - The atlas of the pictures mapped on the rectangle lights, its slots and its figures, over the image.
 *  @property light-profile-atlas - The atlas of the light profiles, its slices and its figures, over the image.
 *  @property surface-cache-direct-stats - The table of the direct light update of the surface cache over the image: its priority histogram, its budget and the pages and tiles it lights.
 *  @property surface-cache-indirect-stats - The table of the indirect light update of the surface cache over the image.
 *  @property surface-cache-direct-lighting-stats - The lights the direct light update gathers, the atlas and update sizes, the trace method and count, and the cards and tiles it lights, over the image.
 *  @property surface-cache-scene-stats - The counts of the placements, mesh cards and cards of the surface cache over the image.
 *  @property surface-cache-primitive-groups - The box of every placement that has mesh cards, in white.
 *  @property radiance-cache-stats - The update statistics of the world's probes over the image.
 *  @property screen-probe-gather-debug - The count of the screen probes, uniform and adaptive, over the image.
 *  @property screen-probe-tile-stats - The tiles of each mode of the screen probes' integration over the image.
 *  @property screen-probe-placement - Where the screen probes stand, over the image.
 *  @property screen-probe-traces - The rays of the screen probe nearest to the cursor, over the image.
 *  @property screen-probe-history-frames - The images each pixel's screen probe history holds, its light's in red and its occlusion's in green.
 *  @property reflection-traces - The reflection ray of the pixel under the cursor, over the image.
 *  @property reflection-stages - Which stage answered each reflection ray, in a fixed colour, over the image.
 *  @property reflection-history - The state of each pixel's reflection history, over the image.
 *  @property radiance-cache-probes - A sphere at every probe of the world's probes, coloured by the light it holds, over the image.
 *  @property scene-visualization - The scene seen from the camera through the surface cache's light, over the image.
 *  @property material-properties - The material of the pixel under the cursor, as a table of text over the image. */
export type DiagnosticCapabilities = Record<DiagnosticMode, DiagnosticCapability>
/**
 * The view modes a world can show instead of the normal image, each with whether it is available.
 * @property beauty - The normal image.
 * @property xray - The edges of every triangle the GPU cut submitted, seen through the surfaces: what the frustum, the detail levels, the HLOD and the occlusion test dropped is absent, what they kept shows even hidden.
 * @property wireframe - The edges of every triangle the image shows, each in the base colour of its surface, over the view's background, no surface shaded: those a nearer surface hides are left out, as the reference's wireframe of its cluster meshes; drawn after the temporal pass at the display's resolution, unjittered, steady in motion. A see-through surface shows its edges as the x-ray view draws them.
 * @property triangles - One colour per triangle.
 * @property clusters - One colour per cluster.
 * @property lod - Which detail level each cluster was drawn at.
 * @property hlod - Where each HLOD level starts: white an object near, blue HLOD 0 (the object itself past the main loading range), yellow onwards the world DAG's levels.
 * @property voxels - Where the image is drawn as voxels — an object's far levels, a voxel HLOD
 *   cell's —, each voxel in its level's colour, as the LOD view paints levels; the triangles grey.
 * @property screen-error - How far each cluster is from the full detail, on screen.
 * @property materials - One colour per kind of material.
 * @property visibility - The pages seen this frame.
 * @property texture-mip - Which texture size each pixel read.
 * @property overdraw - How many times each pixel was drawn.
 * @property frame-difference - How much each displayed pixel changed since the image before, as
 *   grey: still pixels black, any change from one image to the next lit, amplified eight times.
 * @property reflections - The reflected light alone — the reflection trace and the probes behind
 *   it — on each lit surface, black elsewhere.
 * @property shadows - How much of the shadowed lights reaches each surface, as grey: white in full
 *   light, black in full shadow, no material colour.
 * @property lighting - Every light a surface receives — direct, reflected, bounced, the
 *   environment's — on a white surface: no material colour.
 * @property indirect-diffuse - Only the indirect light on a surface whose diffuse colour is a grey of 0.18, black elsewhere: no direct light, no
 *   emission, the metal's diffuse colour as any other's; the specular indirect light keeps the surface's own colours.
 * @property no-temporal-aa - The normal image without its temporal accumulation: the raw image of
 *   this frame.
 * @property taa-input - The image the temporal accumulation receives, shifted by this frame's
 *   jitter, nothing accumulated: each displayed pixel shows the rendered pixel it falls in.
 * @property taa-rejection - How much of its history each pixel keeps, by each cause: red from the
 *   shading's change, green from the history's stretch by the motion, blue what it keeps of both,
 *   the least; white the history kept, black off screen.
 * @property taa-validity - How much history each pixel holds once updated, as grey: white a full
 *   history, black one that starts again.
 * @property taa-flicker - The flicker measure of each pixel: red its error (eight times), green
 *   how many flickers it counted, blue the transparents' coverage that discounts it.
 * @property taa-shading - The shading rejection of each pixel, white the history kept: red without
 *   the flicker measure's widening, green with it, blue spread over its neighbours — what the
 *   update applies.
 * @property taa-reprojection - Why each pixel's history restarts: red disoccluded, green
 *   disoccluded and filled with the occluder's motion, blue off the last screen.
 * @property taa-motion - The motion the temporal analysis follows at each pixel: red how far the
 *   vector its history follows moves it, in full from 16 render pixels an image, green a pixel
 *   animation, blue the reprojection edge (white where the motion is flat).
 * @property taa-thin - The thin geometry detection at each pixel: red how far its history clamp
 *   relaxes, green a cluster hole region, blue the coverage history.
 * @property taa-material-history - The responsiveness each pixel carries into the temporal
 *   analysis, by its material — the opaque surface's and the transparents' over it, the largest —,
 *   as grey: black none (the default), a third a pixel animation (`'medium'`, or a dynamic
 *   surface), white a pixel animation whose history restarts (`'full'`).
 * @property surface-cache-albedo - The atlas the cards of the meshes are captured into, as an image
 *   of the whole atlas: the albedo of each texel, black where none was captured.
 * @property surface-cache-normal - The same atlas: the normal of each texel in its card's frame,
 *   `x` and `y` as read, black where none was captured.
 * @property surface-cache-depth - The same atlas: the depth of each texel in its card's box, white at
 *   the card's inner face, black at its outer one, magenta where none was captured.
 * @property surface-cache-cards - The same atlas: a colour for each card, black where no page is.
 * @property surface-cache-fill - The same atlas: a texel that holds a page in green where it is of a
 *   card's coarsest level, always kept, blue where it is a finer page, black where it is free.
 * @property surface-cache-age - The same atlas: the images since each page was captured, white under
 *   one, from red to blue as it ages, black where no page is.
 * @property hair-light-bounds - Over the image, the settings of the strands (their components, the
 *   voxelization, the deep shadows' atlas) and, as the settings `hairDeepShadowDebugMacroBounds` and
 *   `hairDeepShadowDebugShadowBounds` ask, the boxes of the macro groups and the frusta of the deep shadows.
 * @property hair-deep-opacity-maps - Over the image, the depth and the layers of the deep shadow
 *   `hairDeepShadowDebugIndex`, side by side, with the same information as the light bounds.
 * @property hair-macro-group-screen-rect - Over the image, a green frame around the pixels each macro group
 *   covers and one around all of them.
 * @property hair-voxels-density - Over the image, the strands' count along the ray of each pixel
 *   through the voxels, from green to red, or the first page that holds voxels (`hairVoxelDebugDrawPages`).
 * @property heterogeneous-volumes-dda-marching - Instead of the heterogeneous volumes, the transmittance through their voxel grids, found by walking the
 *   rays cell by cell, as grey in the alpha and the opacity left in the colour; the grids are built while `heterogeneousVolumesShadowsPipeline` is 1.
 * @property heterogeneous-volumes-sample-marching - As `heterogeneous-volumes-dda-marching`, the transmittance found by samples along each ray, a voxel apart.
 * @property heterogeneous-volumes-sample-majorant - As `heterogeneous-volumes-dda-marching`, the transmittance found by samples along each ray, each with the majorant of the cell under it.
 * @property heterogeneous-volumes-sample-max-majorant - As `heterogeneous-volumes-dda-marching`, the transmittance found by samples along each ray, each with the greatest majorant of the grid.
 * @property heterogeneous-volumes-sample-majorant-dda - As `heterogeneous-volumes-dda-marching`, the transmittance found by samples along each ray, the cells of the majorant grid walked in turn.
 * @property heterogeneous-volumes-delta-tracking - As `heterogeneous-volumes-dda-marching`, the transmittance found by spectral weighted delta tracking, one random walk a pixel with the grid's greatest majorant as its step.
 * @property heterogeneous-volumes-ratio-tracking - As `heterogeneous-volumes-dda-marching`, the transmittance found by ratio tracking, one random walk a pixel with the grid's greatest majorant as its step.
 * @property heterogeneous-volumes-spectral-ratio-tracking - As `heterogeneous-volumes-dda-marching`, the transmittance found by spectral ratio tracking, one random walk a pixel with the grid's greatest majorant as its step.
 * @property heterogeneous-volumes-tracking-majorant-dda - As `heterogeneous-volumes-dda-marching`, the transmittance found by delta tracking, one random walk a pixel that walks the majorant grid cell by cell.
 * @property sampled-lights-overview - Over the image, the shadow casters and the shadow caster quality views side by side in tiles, as the numbered views 2 and 3 show them; the rest of the image as it is.
 * @property sampled-lights-shadow-casters - The surface the shadow rays of the sampled lighting meet from the eye at each pixel, one colour per object, lit by a fixed light, the sky where nothing is hit.
 * @property sampled-lights-shadow-caster-quality - Where the surface the shadow rays meet lies behind the drawn one by more than `sampledLightsVisualizeShadowCasterMissingDistance` (orange to red, a caster missing) or in front of it by more than `…PoorDistance` (blue, mismatching).
 * @property sampled-lights-complexity-opaque - The light complexity view of the surfaces (`sampledLightsVisualizeLightComplexity` 1): for the pixel under the debug cursor (`sampledLightsDebugCursorX` / `…Y`), the lights of its cell with their share of the sampling weight,
 *   whether they were seen in the image before, their kind and name, each drawn as a line and a symbol from the pixel, the one under the mouse in orange, over a heat map of the cost of sampling every pixel (`sampledLightsVisualizeLightComplexityMaxCost`).
 * @property sampled-lights-complexity-hair-strands - The light complexity view of the hair strands (`sampledLightsVisualizeLightComplexity` 2): not drawn yet, only the surfaces' and the nearest translucent layer's are.
 * @property sampled-lights-complexity-front-layer - The light complexity view of the nearest translucent layer (`sampledLightsVisualizeLightComplexity` 3), drawn as the surfaces' is; needs `sampledLightsFrontLayer`.
 * @property sampled-lights-complexity-volume - The light complexity view of the fog volume (`sampledLightsVisualizeLightComplexity` 4): not drawn yet, only the surfaces' and the nearest translucent layer's are.
 * @property sampled-lights-complexity-translucency-volume - The light complexity view of the translucency lighting volume (`sampledLightsVisualizeLightComplexity` 5): not drawn yet, only the surfaces' and the nearest translucent layer's are.
 * @property subsurface-profiles - The subsurface profile of each pixel over the middle of the image, one colour and one character per profile (the default skin buff, then red, green, blue, magenta, cyan, yellow; 100 dark green, 255 white), faded where the scattering is narrower than a pixel, with the title and the list of profiles.
 * @property virtual-shadow-map-shadow-casters - Over the image, the edges of the box of every placement the shadows keep as invalidating or that may (green static and still, red static and deforming, cyan dynamic and still, purple dynamic and moving or deforming, blue dynamic whose offset may invalidate, grey casting none), whatever lies before them, with the legend of the classes at the lower left.
 * @property virtual-shadow-map-clipmap-virtual-space - Over the image in grey, a square that shows the pages the first sun's clipmap has mapped, level by level from the finest to the coarsest, each in the colour of its address and level, zoomed so that the finest level's pages fill it; needs shadows.
 * @property virtual-shadow-map-shadow-factor - Over the image in grey, the share of each light that reaches the surface: yellow lit, dark blue in shadow, the lights added (or the one light shadowVisualizeLightName names, alone); needs shadows and virtual shadow maps.
 * @property virtual-shadow-map-clipmap-or-mip - Over the image in grey, one colour a level: the clipmap level a sun reads at each pixel or the mip level a local light reads, mixed with the share of light; needs shadows and virtual shadow maps.
 * @property virtual-shadow-map-virtual-page - Over the image in grey, the virtual page each pixel reads in the colour of its address mixed with the colour of its level and the share of light; needs shadows and virtual shadow maps.
 * @property virtual-shadow-map-cached-page - Over the image in grey, the state of the page each pixel reads: green kept from the last image (with shadowVisualizeLightName or shadowVisualizeCachedPagesOnly), red both layers drawn again, blue the dynamic layer alone, yellow-green kept by force; needs shadows and virtual shadow maps.
 * @property virtual-shadow-map-ray-count - Over the image in grey, the rays traced at each pixel against the most the lights trace, from green (few) to red (all); needs shadows and virtual shadow maps.
 * @property virtual-shadow-map-general-debug - Over the image in grey, the mean distance from each pixel to what shadows it, in metres over 2000 as a grey; needs shadows and virtual shadow maps.
 * @property virtual-shadow-map-dirty-page - Over the image in grey, the virtual page each pixel reads, red where its static layer was drawn or cleared this image, green where its dynamic layer was; needs shadows and virtual shadow maps.
 * @property virtual-shadow-map-gpu-invalidated-page - Over the image in grey, the virtual page each pixel reads, red where its static layer was invalidated by the casters that moved, green where its dynamic layer was; needs shadows and virtual shadow maps.
 * @property virtual-shadow-map-merged-page - Over the image in grey, the virtual page each pixel reads, red where its static layer was drawn this image and merged into the dynamic one, green elsewhere; needs shadows and virtual shadow maps.
 * @property virtual-shadow-map-overdraw - Over the image in grey, how many times the shadow raster (the hardware one and the software one) drew the texel each pixel reads this image, in an inferno colour map scaled by `shadowVisualizeOverdrawScale`; needs shadows and virtual shadow maps. Choosing it makes the pool again with one more slice for the counts, so the cached pages are drawn again.
 * @property rect-light-atlas - Over the image, the atlas of the pictures the rectangle lights name, drawn small at the chosen mip level (`rectLightAtlasDebugMipLevel`) with a green border round each slot in use, a red one round the horizon lines of the packing and a yellow one round the free rectangles, and its figures as text (resolution, mip levels, occupancy, pictures, source mip bias, format, the switches); the same as `rectLightAtlasDebug` shows.
 * @property light-profile-atlas - Over the image, the atlas of the light profiles drawn small as a grid of slices, a green border round each slice a profile is in and a grey one round each free slice, the profile's values in red, and its figures as text (resolution, slices used, occupancy, profiles held, the force-update switch, format); the same as `lightProfileAtlasDebug` shows.
 * @property surface-cache-direct-stats - Over the image, the table of the surface cache’s direct light update as `surfaceCacheLightingStats` 1 writes it: the tiles of each of the 16 priority buckets, the bucket the budget ends in and its tiles, the pages and the tiles the image lights; read back from the GPU a few images late.
 * @property surface-cache-indirect-stats - Over the image, the same table for the surface cache’s indirect light update (`surfaceCacheLightingStats` 2).
 * @property surface-cache-direct-lighting-stats - Over the image, the table of the surface cache’s direct light update as `surfaceCacheLightingStats` 3 writes it: the views and lights (batched with their type, standalone, whether rectangles, light functions and IES profiles are among them), the atlas and update sizes, the update factor, the trace method and count, and the cards and tiles lit; read back from the GPU a few images late.
 * @property surface-cache-scene-stats - Over the image, the count of the placements, of the mesh cards and of the cards the surface cache holds (`surfaceCacheSceneStats`).
 * @property surface-cache-primitive-groups - The box of every placement that has mesh cards, drawn in white in the world (`surfaceCacheVisualizePrimitiveGroups`).
 * @property radiance-cache-stats - Over the image, the update statistics of the world’s probes as `screenProbeRadianceCacheStats` writes them: the probes the atlas holds out of the most it can, those holding nothing yet, those not traced since the lights changed, those refused for want of a slot, those queued this image and the cells marked.
 * @property screen-probe-gather-debug - Over the image, the number of screen probes, of the uniform ones and of the adaptive ones, as `screenProbeGatherDebug` writes it.
 * @property screen-probe-tile-stats - Over the image, the tiles of the screen probes’ integration of each mode (simple, importance sampled, complete) and their total, with the legend, as `screenProbeTileDebugMode` writes it.
 * @property screen-probe-placement - Over the image, a small quad at the pixel of every screen probe, yellow for the uniform ones and magenta for the adaptive ones, as `screenProbeGatherDebugProbePlacement` 1 draws it.
 * @property screen-probe-traces - Over the image, the rays of the screen probe nearest to the cursor (to the middle of the image where none is set) as lines as long as the distance each reached, in the colour of the radiance it brought back, as `screenProbeGatherVisualizeTraces` draws them.
 * @property screen-probe-history-frames - In place of the image, raw, the images each pixel's screen probe history holds over the most it keeps (`screenProbeMaxFramesAccumulated`): its light's in red, its occlusion's in green, and blue where the young history's filter stands in for the history (either under eight images); the lighting reads the counts in place of the probes' light, the history itself left as it is; where the budget refuses the young history's words, it shows the bounced light.
 * @property reflection-traces - Over the image, the reflection ray of the pixel under the cursor (`debugCursorX`, `debugCursorY`; nothing where none is set) as a line as long as the distance it reached, in the radiance it brought back, with a yellow cross at its end and the grid texel, the distance and the radiance as text, as `reflectionVisualizeTraces` draws it.
 * @property reflection-stages - Over the image, raw, at each pixel whose grid texel cast a reflection ray this image, the stage that answered it: the screen red, the meshes' fields green, the scene (the global field or the triangles) blue, the radiance cache cyan, the screen looked at again past the field white, a ray that met nothing yellow, one no stage settled magenta; each stage writes its colour in place of its ray's light while the view is drawn, so the reflections' histories hold colours for a few images after it.
 * @property reflection-history - Over the image, raw, at each pixel holding a reflection history, its state as this image's accumulation wrote it: red, restarted (no history was kept); magenta, marked as reflecting what moves by itself; blue, handed on as it stood, the pixel's texel casting no ray; green, settled; else grey, the images it holds over the setting's.
 * @property radiance-cache-probes - Over the image, a sphere at every probe of the world’s probes, coloured by the irradiance it holds along its surface at an albedo of 0.3 (a probe inside a surface red, one moved off the surfaces tinted green, an adaptive one cyan), or by its radiance where the radiance cache is the indirect light, hidden by the surfaces in front of it, as `radianceCacheVisualize` draws it.
 * @property material-properties - Over the image, a table of the material of the pixel under the cursor (`debugCursorX`, `debugCursorY`; the middle of the image where none is set): the material mode and its closure count, the ambient occlusion and top roughness, then the closure's diffuse and specular colours, roughness, anisotropy, clear coat, cloth and emission, read back from the GPU a few images late.
 * @property scene-visualization - Over the image, the scene traced from the camera through the global distance field and lit by what the surface cache holds at the hit, the sky where the ray leaves the scene; `visualizeSceneTraceRadianceCache` ends the trace at the world’s probes’ coverage and reads their light past it, `visualizeToneMap` picks the colour curve, `visualizeMinTraceDistance` and `visualizeMaxTraceDistance` bound the trace (centimetres).
 */
export const DIAGNOSTICS: DiagnosticCapabilities = {
  beauty: { group: 'render', available: true, reason: 'glTF materials' },
  xray: {
    group: 'geometry',
    available: true,
    reason:
      'The edges of every triangle the cut submitted, opaque and transparent, drawn with no depth test and added: what the culling dropped is absent, what it kept shows even behind a wall',
  },
  wireframe: {
    group: 'geometry',
    available: true,
    reason:
      'The edges of every visible triangle in its surface colour, over the background: what a nearer surface hides is left out',
  },
  triangles: {
    group: 'geometry',
    available: true,
    reason: 'A filled unique colour per submitted triangle',
  },
  clusters: { group: 'geometry', available: true, reason: 'Stable primitive/page ID' },
  lod: {
    group: 'geometry',
    available: true,
    reason:
      'The DAG level each drawn cluster was selected at this frame, level 0 the full detail, voxels by their level',
  },
  hlod: {
    group: 'geometry',
    available: true,
    reason:
      "HLOD coloration: white for an object within the main loading range, blue for HLOD level 0 (the object's own instanced meshes, out to HLOD 0's range), yellow onwards for the world DAG's merged levels",
  },
  voxels: {
    group: 'geometry',
    available: true,
    reason:
      "The pixels drawn as voxels in their level's colour — an object's far levels, a voxel HLOD cell's —, the triangles in grey by their brightness",
  },
  'screen-error': {
    group: 'geometry',
    available: true,
    reason: "Per-cluster screen error projected at each pixel's depth, against the cut's threshold",
  },
  materials: {
    group: 'materials',
    available: true,
    reason: 'One colour per material class, the class pass that resolved the pixel',
  },
  visibility: {
    group: 'geometry',
    available: true,
    reason: 'Selected visible pages; rejected hierarchy nodes are counted, not drawn',
  },
  'texture-mip': {
    group: 'materials',
    available: false,
    reason: 'Texture mip residency not instrumented',
  },
  overdraw: { group: 'geometry', available: false, reason: 'No fragment counter' },
  'frame-difference': {
    group: 'temporal',
    available: true,
    reason:
      'The final displayed image against the one before, the luminance of their difference amplified eight times: still pixels black, any change from one image to the next lit',
  },
  reflections: {
    group: 'lighting',
    available: true,
    reason:
      'The reflection term the lighting adds — the screen trace and the probes behind it — alone, black where nothing is reflected',
  },
  shadows: {
    group: 'lighting',
    available: true,
    reason:
      'The visibility of the shadowed lights at each surface, weighed by their energy, raw grey: white in full light, black in full shadow, no material colour',
  },
  lighting: {
    group: 'lighting',
    available: true,
    reason:
      'The whole lighting — declared lights, reflection, bounce and environment — on a white surface, no material colour and no emission',
  },
  'indirect-diffuse': {
    group: 'lighting',
    available: true,
    reason:
      'Only the indirect light — the probes’ bounce, the environment, the sky light, the ambient cubemap — on a surface whose diffuse colour is a grey of 0.18, black elsewhere; needs the indirect light',
  },
  'no-temporal-aa': {
    group: 'temporal',
    available: true,
    reason: 'The beauty image with the temporal accumulation bypassed: the raw image of the frame',
  },
  'taa-input': {
    group: 'temporal',
    available: true,
    reason:
      'The image the temporal resolve receives, jitter on and nothing accumulated: each display pixel shows the render pixel it falls in',
  },
  'taa-rejection': {
    group: 'temporal',
    available: true,
    reason:
      "The share of its history each pixel keeps, raw: red against the shading's change, green against the history's stretch by the motion (a magnified history holds fewer samples a pixel), blue the share the update applies, the least; white the history kept, off screen black",
  },
  'taa-validity': {
    group: 'temporal',
    available: true,
    reason:
      'The history validity each pixel holds after the update, raw grey: white a full history, black one that restarts',
  },
  'taa-flicker': {
    group: 'temporal',
    available: true,
    reason:
      "The flicker measure at each pixel, raw: red its error amplified eight times, green its flicker count against its most, blue the transparents' coverage that discounts it",
  },
  'taa-shading': {
    group: 'temporal',
    available: true,
    reason:
      "The shading rejection at each pixel, raw, white the history kept: red without the flicker error's widening, green with it, blue spread over the 3×3 — the factor the update applies",
  },
  'taa-reprojection': {
    group: 'temporal',
    available: true,
    reason:
      "The reprojection's restarts at each pixel, raw: red disoccluded by parallax, green hole-filled with the occluder's motion, blue off the last screen",
  },
  'taa-motion': {
    group: 'temporal',
    available: true,
    reason:
      'The motion the temporal analysis follows at each pixel, raw: red how far the vector its history follows moves it, in full from 16 render pixels an image, green a pixel animation, blue the reprojection edge, white where the motion is flat',
  },
  'taa-thin': {
    group: 'temporal',
    available: true,
    reason:
      'The thin geometry detection at each pixel, raw: red the relaxation weight of its history clamp, green a cluster hole region, blue the coverage history',
  },
  'taa-material-history': {
    group: 'temporal',
    available: true,
    reason:
      'The responsiveness each pixel carries into the temporal analysis, by its material, opaque or transparent, raw: black none, a third grey a pixel animation, white a pixel animation whose history restarts',
  },
  'surface-cache-albedo': {
    group: 'surfaceCache',
    available: true,
    reason:
      'The whole atlas of the cards of the meshes, its albedo layer as stored, black where no surface was captured; needs a raster of the cards plugged in to show a capture',
  },
  'surface-cache-normal': {
    group: 'surfaceCache',
    available: true,
    reason:
      "The whole atlas, each texel's normal in its card's frame (x and y, z recovered), black where no surface was captured",
  },
  'surface-cache-depth': {
    group: 'surfaceCache',
    available: true,
    reason:
      "The whole atlas, each texel's depth in its card's box as grey (white the inner face), magenta where no surface was captured",
  },
  'surface-cache-cards': {
    group: 'surfaceCache',
    available: true,
    reason: 'The whole atlas, one colour for each card, black where no page of the atlas is held',
  },
  'surface-cache-fill': {
    group: 'surfaceCache',
    available: true,
    reason:
      "The whole atlas, green where a texel is of a card's coarsest level (always kept), blue of a finer page, black free",
  },
  'surface-cache-age': {
    group: 'surfaceCache',
    available: true,
    reason:
      'The whole atlas, the images since each page was captured: white under one, red to blue as it ages, black where no page is held',
  },
  'hair-light-bounds': {
    group: 'hair',
    available: true,
    reason:
      "The strands' components, voxelization and deep shadow atlas listed over the image, with the macro groups' boxes and the deep shadows' frusta the settings ask for; needs hairStrands and a scene that carries strands",
  },
  'hair-deep-opacity-maps': {
    group: 'hair',
    available: true,
    reason:
      'The depth and the layers of the deep shadow hairDeepShadowDebugIndex side by side over the image, the layers divided by hairDeepShadowDebugScale; needs a light that casts hair deep shadows',
  },
  'hair-macro-group-screen-rect': {
    group: 'hair',
    available: true,
    reason:
      'A green frame around the pixels each macro group of strands covers, and one around all of them; needs hairStrands and a scene that carries strands',
  },
  'hair-voxels-density': {
    group: 'hair',
    available: true,
    reason:
      "The strands' count along each pixel's ray through the voxels, green to red, or the first page that holds voxels; needs hairVoxelization",
  },
  'heterogeneous-volumes-dda-marching': {
    group: 'volumes',
    available: true,
    reason:
      'The transmittance through the ortho and frustum voxel grids, walked cell by cell (DDA) from the camera to the opaque surface; needs a heterogeneous volume and heterogeneousVolumesShadowsPipeline 1',
  },
  'heterogeneous-volumes-sample-marching': {
    group: 'volumes',
    available: true,
    reason:
      'The transmittance through the ortho grid by samples, steps of a voxel along the ray of each pixel; needs a heterogeneous volume and heterogeneousVolumesShadowsPipeline 1',
  },
  'heterogeneous-volumes-sample-majorant': {
    group: 'volumes',
    available: true,
    reason:
      'The transmittance through the ortho grid by samples of the majorant of the cell under each step; needs a heterogeneous volume and heterogeneousVolumesShadowsPipeline 1',
  },
  'heterogeneous-volumes-sample-max-majorant': {
    group: 'volumes',
    available: true,
    reason:
      'The transmittance through the ortho grid by samples of the greatest majorant of the grid; needs a heterogeneous volume and heterogeneousVolumesShadowsPipeline 1',
  },
  'heterogeneous-volumes-sample-majorant-dda': {
    group: 'volumes',
    available: true,
    reason:
      'The transmittance through the ortho grid by samples, the cells of the majorant grid walked in turn; needs a heterogeneous volume and heterogeneousVolumesShadowsPipeline 1',
  },
  'heterogeneous-volumes-delta-tracking': {
    group: 'volumes',
    available: true,
    reason:
      'The transmittance through the ortho grid by spectral weighted delta tracking, one random walk a pixel; needs a heterogeneous volume and heterogeneousVolumesShadowsPipeline 1',
  },
  'heterogeneous-volumes-ratio-tracking': {
    group: 'volumes',
    available: true,
    reason:
      'The transmittance through the ortho grid by ratio tracking, one random walk a pixel; needs a heterogeneous volume and heterogeneousVolumesShadowsPipeline 1',
  },
  'heterogeneous-volumes-spectral-ratio-tracking': {
    group: 'volumes',
    available: true,
    reason:
      'The transmittance through the ortho grid by spectral ratio tracking, one random walk a pixel; needs a heterogeneous volume and heterogeneousVolumesShadowsPipeline 1',
  },
  'heterogeneous-volumes-tracking-majorant-dda': {
    group: 'volumes',
    available: true,
    reason:
      'The transmittance through the ortho grid by delta tracking, the cells of the majorant grid walked in turn; needs a heterogeneous volume and heterogeneousVolumesShadowsPipeline 1',
  },
  'sampled-lights-overview': {
    group: 'sampledLights',
    available: true,
    reason:
      'The shadow casters view and the quality view side by side, over the normal image; needs sampledLights',
  },
  'sampled-lights-shadow-casters': {
    group: 'sampledLights',
    available: true,
    reason:
      'The surface the shadow rays meet at each pixel, one colour per object, lit by a fixed light, the sky where none; needs sampledLights',
  },
  'sampled-lights-shadow-caster-quality': {
    group: 'sampledLights',
    available: true,
    reason:
      'Where the surface the rays meet lies behind the drawn one (orange to red, a caster missing) or in front of it (blue, mismatching), by the distances sampledLightsVisualizeShadowCasterMissingDistance and PoorDistance; needs sampledLights',
  },
  'sampled-lights-complexity-opaque': {
    group: 'sampledLights',
    available: true,
    reason:
      'The lights of the cell under the cursor on the surfaces, sorted by weight with their kind and name and drawn to the pixel, and a heat map of the cost of sampling every pixel; needs sampledLights',
  },
  'sampled-lights-complexity-hair-strands': {
    group: 'sampledLights',
    available: false,
    reason:
      'The light complexity of the hair strands is not drawn yet: only the surfaces and the nearest translucent layer are',
  },
  'sampled-lights-complexity-front-layer': {
    group: 'sampledLights',
    available: true,
    reason:
      'The lights of the cell under the cursor on the nearest translucent layer, sorted by weight, and a heat map of the cost of sampling; needs sampledLights and sampledLightsFrontLayer',
  },
  'sampled-lights-complexity-volume': {
    group: 'sampledLights',
    available: false,
    reason:
      'The light complexity of the fog volume is not drawn yet: only the surfaces and the nearest translucent layer are',
  },
  'sampled-lights-complexity-translucency-volume': {
    group: 'sampledLights',
    available: false,
    reason:
      'The light complexity of the translucency lighting volume is not drawn yet: only the surfaces and the nearest translucent layer are',
  },
  'subsurface-profiles': {
    group: 'materials',
    available: true,
    reason:
      'The profile of each subsurface pixel over the middle of the image, one colour and one character per profile, faded where the scattering is narrower than a pixel, with the title and the profile list; needs subsurfaceScattering',
  },
  'virtual-shadow-map-shadow-casters': {
    group: 'shadowMaps',
    available: true,
    reason:
      'The box of every placement whose casters invalidate the shadow pages, in the colour of its class, with the legend; needs shadows',
  },
  'virtual-shadow-map-clipmap-virtual-space': {
    group: 'shadowMaps',
    available: true,
    reason:
      "The first sun's shadow clipmap in the virtual space of its levels, over the image in grey; needs shadows and virtual shadow maps",
  },
  'virtual-shadow-map-shadow-factor': {
    group: 'shadowMaps',
    available: true,
    reason:
      'The share of light that reaches the surface, yellow lit and dark blue in shadow, over the image in grey; needs shadows and virtual shadow maps',
  },
  'virtual-shadow-map-clipmap-or-mip': {
    group: 'shadowMaps',
    available: true,
    reason:
      'The clipmap or mip level each pixel reads, one colour a level, over the image in grey; needs shadows and virtual shadow maps',
  },
  'virtual-shadow-map-virtual-page': {
    group: 'shadowMaps',
    available: true,
    reason:
      'The virtual page each pixel reads, one colour a page, over the image in grey; needs shadows and virtual shadow maps',
  },
  'virtual-shadow-map-cached-page': {
    group: 'shadowMaps',
    available: true,
    reason:
      'The cached or invalidated state of the page each pixel reads, over the image in grey, with the legend; needs shadows and virtual shadow maps',
  },
  'virtual-shadow-map-ray-count': {
    group: 'shadowMaps',
    available: true,
    reason:
      'The rays traced at each pixel against the most, from green to red, over the image; needs shadows and virtual shadow maps',
  },
  'virtual-shadow-map-general-debug': {
    group: 'shadowMaps',
    available: true,
    reason:
      'The distance to the occluder of each pixel as a grey, over the image; needs shadows and virtual shadow maps',
  },
  'virtual-shadow-map-dirty-page': {
    group: 'shadowMaps',
    available: true,
    reason:
      'The pages drawn this image, over the image in grey; needs shadows and virtual shadow maps',
  },
  'virtual-shadow-map-gpu-invalidated-page': {
    group: 'shadowMaps',
    available: true,
    reason:
      'The pages the casters invalidated, over the image in grey; needs shadows and virtual shadow maps',
  },
  'virtual-shadow-map-merged-page': {
    group: 'shadowMaps',
    available: true,
    reason:
      'The pages whose static layer was merged, over the image in grey; needs shadows and virtual shadow maps',
  },
  'virtual-shadow-map-overdraw': {
    group: 'shadowMaps',
    available: true,
    reason:
      'The times the shadow raster drew each texel, over the image in grey; needs shadows and virtual shadow maps',
  },
  'rect-light-atlas': {
    group: 'lighting',
    available: true,
    reason:
      'The atlas of the rectangle lights’ pictures over the image, with its slots, horizon lines, free rectangles and figures; needs a rectangle that names a sourceTexture',
  },
  'light-profile-atlas': {
    group: 'lighting',
    available: true,
    reason:
      'The atlas of the light profiles over the image, with its slices and figures; needs a light that names an iesProfile',
  },
  'surface-cache-direct-stats': {
    group: 'surfaceCache',
    available: true,
    reason:
      'The table of the surface cache’s direct light update over the image (histogram of the tiles by priority bucket, budget, pages and tiles lit); needs a scene whose meshes carry cards',
  },
  'surface-cache-indirect-stats': {
    group: 'surfaceCache',
    available: true,
    reason:
      'The table of the surface cache’s indirect light update over the image; needs a scene whose meshes carry cards',
  },
  'surface-cache-direct-lighting-stats': {
    group: 'surfaceCache',
    available: true,
    reason:
      'The lights the surface cache’s direct light update gathers, its atlas and update sizes, trace method and count, and the cards and tiles it lights, over the image; needs a scene whose meshes carry cards',
  },
  'surface-cache-scene-stats': {
    group: 'surfaceCache',
    available: true,
    reason:
      'The counts of the placements, mesh cards and cards of the surface cache over the image; needs a scene whose meshes carry cards',
  },
  'surface-cache-primitive-groups': {
    group: 'surfaceCache',
    available: true,
    reason:
      'The box of every placement that has mesh cards, in white; needs a scene whose meshes carry cards',
  },
  'radiance-cache-stats': {
    group: 'probes',
    available: true,
    reason:
      'The update statistics of the world’s probes over the image (probes in the atlas, unfilled, refreshing, refused, queued, cells marked); needs screen probes with the radiance cache',
  },
  'screen-probe-gather-debug': {
    group: 'probes',
    available: true,
    reason:
      'The count of the screen probes, uniform and adaptive, over the image; needs screen probes',
  },
  'screen-probe-placement': {
    group: 'probes',
    available: true,
    reason:
      'Where the screen probes stand, a quad at the pixel of each, over the image; needs screen probes',
  },
  'screen-probe-traces': {
    group: 'probes',
    available: true,
    reason:
      'The rays of the screen probe nearest to the cursor, lines coloured by their radiance, over the image; needs screen probes',
  },
  'screen-probe-history-frames': {
    group: 'probes',
    available: true,
    reason:
      'The images each pixel’s screen probe history holds, its light’s in red and its occlusion’s in green, blue where the young history’s filter stands in, raw; needs screen probes',
  },
  'reflection-traces': {
    group: 'probes',
    available: true,
    reason:
      'The reflection ray of the pixel under the cursor (debugCursorX, debugCursorY), a line coloured by its radiance and a cross at its end, with the distance and radiance as text, over the image; needs reflections',
  },
  'reflection-stages': {
    group: 'probes',
    available: true,
    reason:
      'Which stage answered each reflection ray — screen red, meshes green, scene blue, radiance cache cyan, screen past the field white, nothing met yellow, unsettled magenta —, raw, over the image; needs traced reflections',
  },
  'reflection-history': {
    group: 'probes',
    available: true,
    reason:
      'Each pixel’s reflection history — restarted red, mover-marked magenta, handed on blue, settled green, else grey by its images —, raw, over the image; needs traced reflections',
  },
  'radiance-cache-probes': {
    group: 'probes',
    available: true,
    reason:
      'A sphere at every probe of the world’s probes, coloured by the light it holds, over the image; needs the world’s probes',
  },
  'scene-visualization': {
    group: 'surfaceCache',
    available: true,
    reason:
      'The scene traced from the camera and lit by what the surface cache holds at the hit, over the image; needs the surface cache',
  },
  'material-properties': {
    group: 'materials',
    available: true,
    reason:
      'The material of the pixel under the cursor (debugCursorX, debugCursorY), a table of text over the image; needs the lit surfaces',
  },
  'screen-probe-tile-stats': {
    group: 'probes',
    available: true,
    reason:
      'The tiles of each mode of the screen probes’ integration over the image, with the legend; needs screen probes with the integration’s tile classification',
  },
}
