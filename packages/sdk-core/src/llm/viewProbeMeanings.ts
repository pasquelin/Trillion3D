import { VIEW_PROBE_LEVEL_KNOBS, type CastingLevel } from '../bounce/viewProbeLevels.ts'
import type { ViewProbeField } from '../bounce/viewProbeOptions.ts'

/** What one level holds, in words: its tile, adaptive samples, rays a side and irradiance format. */
const levelRow = (level: CastingLevel) => {
  const knobs = VIEW_PROBE_LEVEL_KNOBS[level]
  const format = knobs.irradianceFormat === 'sh3' ? 'spherical harmonics' : 'octahedral irradiance'
  return `${level} ${knobs.downsampleFactor}-pixel tiles, ${knobs.adaptiveProbes} adaptive samples, ${knobs.tracingResolution} rays a side, ${format}`
}

/** The view probes switch, their placement, their rays, their filtering and their history. */
const PLACEMENT_AND_FILTER_MEANINGS = /* @__PURE__ */ (() =>
  ({
    viewProbes: `How a pixel gets its indirect light: from probes placed on the screen, one a tile of pixels, each tracing the screen, then the scene, then the world's bounce probes, filtered in space and time. A level sets the tile, the rays and the probes' format: ${levelRow('high')}; ${levelRow('ultra')}; ${levelRow('cinematic')}. off lights nothing the view probes do (the pixels' indirect light is then black while the bounce is on), and the smooth quality preset writes the bounce off with it; the balanced preset is the high level with the diffuse grid gathering the light (finalGatherAlgorithm). true is the default level, false is off.`,
    viewProbeQuality:
      "Scale on the view probes' rays and tiles: the rays along a probe's side follow its square root (powers of two, clamped to 4 to 16); from 6 the tiles are halved.",
    viewProbeUpdateSpeed:
      "Scale on how fast the indirect light follows a change: the frames a pixel's history holds follow the inverse of its square root, used from 0.5 to 8 (a value outside is clamped to it; the probes' budget follows it up to 4).",
    viewProbeAdaptiveFraction:
      "Share of the uniform probes the adaptive placement may add where a tile's probes do not cover a surface; 0 places none, above 1 is allowed.",
    viewProbeGatherScale:
      "The side of the octahedron a probe's rays are filtered and integrated at, as a multiple of the side they are traced at, from 0.1 to 4: under 1 the whole number nearest its inverse divides the tracing side, from 1 the whole number nearest it multiplies it, to at most 16 texels a side (the workgroup memory of the conversion).",
    viewProbeScreenTraces:
      "Whether a probe's ray first looks for what the last image shows (the depth pyramid and the lit image) before the world's bounce probes answer it; false, every ray is the bounce probes' alone.",
    viewProbeImportanceSampling:
      "Whether the probes' rays go where the light is: the directions are drawn by the cosine lobes of the pixels the probe stands for and by the light the last image gathered there, three rays under the minimum probability giving their place to one ray of the best, refined into four; false, the same octahedron of rays at every probe.",
  }) satisfies Partial<Record<ViewProbeField, string>>)()

/** The spatial and temporal filters. */
const FILTER_MEANINGS = /* @__PURE__ */ (() =>
  ({
    viewProbeSpatialFilter:
      "Whether a probe's gathered light is averaged with the four probes beside it, each weighed by its depth and by the angle its ray makes, as many passes as viewProbeSpatialFilterPasses; false, none.",
    viewProbeSpatialFilterPasses: 'Passes of the spatial filter.',
    viewProbeSpatialFilterKernel:
      'The half size of the spatial filter kernel: any value above 0 runs the filter, 0 turns it off (the filter itself is the fixed neighbourhood of four probes, eight more where a probe moves).',
    viewProbeMaxRayIntensity:
      "The most radiance a ray adds to its probe: a brighter ray is scaled down to it, so that a lit pixel's glare does not flicker in the probes. A number of the pre-exposed light (the light as the camera's exposure scales it), so a darker exposure holds a brighter scene radiance to it. Held to 100000 at most.",
    viewProbeTemporal:
      "Whether the indirect light keeps a memory: each pixel's light and near occlusion are blended with its own history, reprojected through the last image's view, the light's history shortened where the light moves; false, each image stands alone — and, holding no image of history, every pixel is shown through the young history's filter, its neighbours' mean, never its raw noise.",
    viewProbeDownsampleFactor:
      "Pixels along a side of the tile one probe is placed on, used from 4 to 64 (a value below 4 is raised to 4, and the rule takes up to 64); -1 takes the level's row.",
    viewProbeTracingResolution:
      "Rays along a side of a probe's octahedron before the quality scales them, used from 4 to 16 (rounded up to a power of two; a value below 4 is raised to 4, and the rule takes up to 16); -1 takes the level's row.",
    viewProbeNumAdaptiveProbes:
      "Adaptive probes a tile may add (4 takes a 2 by 2 sample grid, 8 a 4 by 2, 16 or more a 4 by 4); a negative value takes the level's row.",
    viewProbeOcclusionSlices:
      "View-space slices the near occlusion searches a pixel along; a value under 1 takes the level's row.",
    viewProbeOcclusionForegroundPower:
      "How strongly occluders in front of the horizon weigh, held to 0.1 to 10; a negative value takes the level's row.",
    viewProbeOcclusionPyramid:
      "Whether the near occlusion reads the depth pyramid (1, quicker, less detail on thin occluders) or the depth itself (0); a negative value takes the level's row.",
    viewProbeIrradianceFormat:
      "How a probe keeps its irradiance: 'level' the level's row, 'sh3' spherical harmonics, 'octahedral' an octahedral map; an occlusion applied during the integration with the bent normal always takes the harmonics.",
    viewProbeCacheUpdate:
      "Whether the world's probes are updated at every image (their marks, the probes given back and the maps traced); false freezes them as they are, for debugging.",
    viewProbeCacheForceFullUpdate:
      "Whether every image updates the whole world's probes cache at no budget (every probe given back and traced anew, after the final maps and the sky's share are set to black), for debugging.",
    viewProbeGatherDebug:
      "Writes over the image the number of view probes, of the uniform ones and of the adaptive ones, for debugging (off by default); read back from the GPU a few images late. The diagnostic mode 'view-probe-gather-debug' shows it whatever the setting says.",
    viewProbeTileDebugMode:
      "Writes over the image the table of the integration's tile classification: the tiles of the simple, importance sampled and complete modes and their total, with the legend of the three, for debugging (off by default); read back from the GPU a few images late. The diagnostic mode 'view-probe-tile-stats' shows it whatever the setting says.",
    viewProbeGatherDebugProbePlacement:
      "Draws over the image where the view probes stand, for debugging (0 off, the default): 1 a small yellow quad at the pixel of every uniform probe and a magenta one at each adaptive probe's, 2 the adaptive probes' alone, 3 a cross and a line along the normal, ten centimetres long, at the point of every probe (yellow uniform, magenta adaptive). The diagnostic mode 'view-probe-placement' shows 1 whatever the setting says.",
    viewProbeGatherVisualizeTraces:
      "Draws over the image the rays of the view probe nearest to the cursor (to the middle of the image where none is set), for debugging (off by default): a line from the probe along each ray, as long as the distance it reached, in the colour of the radiance it brought back; a ray that hit within a centimetre of its probe is drawn red and five centimetres long. The diagnostic mode 'view-probe-traces' shows it whatever the setting says.",
    viewProbeGatherVisualizeTracesFreeze:
      'Keeps the rays the traces view draws as they were at the image it was last updated at, so the camera can move round them, for debugging (off by default).',
    showTracesInText:
      'Whether the traces views draw their lines over everything (true, the default), or against the depth, a ray behind a surface hidden by it.',
    showToneMapped:
      "Whether the debug views that colour a light (the traces views, drawn over everything) show it through the table the image is composed with, the colour grade and the display curve at the image's exposure (true, the default), or through the display's transfer alone. The traces views drawn against the depth always use the table.",
    reflectionVisualizeTraces:
      "Draws over the image the reflection ray of the pixel under the cursor (debugPixelX, debugPixelY; nothing where none is set), for debugging (off by default): a line from the surface along the ray, as long as the distance it reached, in the radiance it brought back as it is, with a yellow cross at its end, and the grid texel, the distance and the radiance written as text, read back from the GPU a few images late. The diagnostic mode 'reflection-traces' shows it whatever the setting says.",
    probeCacheVisualize:
      "Draws over the image a sphere at every probe of the world's probes, for debugging (0 off, the default): 1 each coloured by the light it holds (by the irradiance it holds along the surface of the sphere, at an albedo of 0.3, where the diffuse grid is the indirect light: a probe inside a surface red, one moved off the surfaces tinted green, an adaptive one cyan; by its radiance otherwise), 2 by the share of its rays that left the scene. The spheres hide behind the surfaces. The diagnostic mode 'probe-cache-probes' shows 1 whatever the setting says.",
    probeCacheVisualizeRadiusScale:
      'The size of the spheres probeCacheVisualize draws, as a multiple of 5% of the cell of the level they belong to (1 by default).',
    probeCacheVisualizeClipmapIndex:
      "The level of the world's probes probeCacheVisualize draws, the finest 0; -1 (the default) draws them all at once.",
    visualizeMode:
      "The scene view the image shows, as the number of its mode: 0 (the default) none unless the diagnostic mode 'scene-visualization' is chosen, which shows mode 3; 1 the overview (the geometry normals, the reflection view and the surface atlas coverage side by side, tiles of the image), 2 the performance overview (the pixels that trace dedicated reflection rays), 3 the scene, 4 the reflection view (the scene as the reflections trace it, over their longest trace), 5 the surface atlas coverage (pink where a mesh has imprints but none covers the point, yellow where it has none), 6 the geometry normals, 7 the dedicated reflection rays, 8 the albedo, 9 the normals, 10 the emission, 11 the imprint weights, 12 the direct light, 13 the indirect light, 16 the direct light updates, 17 the indirect light updates, 18 and 19 the last use of the pages, 20 the tracked shadow factors of the tiles, 21 the imprint sharing id, 24 the radiosity frames accumulated.",
    visualizeSurfaceAtlasFeedback:
      "Whether the scene view (visualizeMode) writes the surface atlas's feedback requests, which the modes 18 and 19 (the last use of the pages) need to show anything but the oldest colour (false, the default).",
    visualizeSceneTraceProbeCache:
      "Whether the 'scene-visualization' view ends its trace where the world's probes cover the eye and reads their light past it (true), or traces the whole distance (false, the default); the probes round the eye are marked for it while it is on.",
    showFineSurface:
      "Whether the 'scene-visualization' view reads the finest page of the surface atlas at a hit (true, the default) or the coarse pages that are always resident.",
    showTraceDistanceMin:
      "The distance, in centimetres, the 'scene-visualization' view starts its trace at (0 by default).",
    showTraceDistanceMax:
      "The longest trace, in centimetres, of the 'scene-visualization' view (100000 by default).",
    visualizeHardwareRayTracing:
      "Whether the 'scene-visualization' view traces its rays through the scene's triangles (true, the default) in place of marching the world field, where the scene has acceleration structures: the tiles of 8 by 8 pixels of the view are listed, a ray is listed for each pixel of them, each ray is traced through the triangles and the light of the surface atlas at its hit is shown. showCullingMode, showTraceDistanceMin and showTraceDistanceMax apply to it; visualizeSceneTraceProbeCache does not (the probes' light past the trace belongs to the march).",
    showCullingMode:
      "The faces the rays of the 'scene-visualization' view traced through the triangles (visualizeHardwareRayTracing) pass through: 0 (the default) none, 1 the back faces, 2 the front faces.",
    debugPixelX:
      "The column of the display's pixels the debug views read as the cursor, -1 (the default) for none: the views that follow the cursor take the middle of the image for the view probes' rays and draw nothing for the reflection rays.",
    debugPixelY:
      "The row of the display's pixels the debug views read as the cursor, -1 (the default) for none; see debugPixelX.",
    viewProbeCacheStats:
      "Writes over the image the update statistics of the world's probes (the probes the atlas holds out of the most it can, those holding nothing yet, those not traced since the lights changed, those refused for want of a slot, those queued this image and the cells marked), for debugging (off by default); read back from the GPU a few images late. The diagnostic mode 'probe-cache-stats' shows it whatever the setting says.",
    viewProbeDebugForceTracesMoving:
      'Whether every probe counts as moving (its history gives way and its filter reaches twelve neighbours), for debugging.',
    viewProbeExactMode:
      "Whether the probes are the slow reference of the indirect light: tiles of 16 pixels, 32 rays along a probe's side (workgroups of 1024 threads: a device granting fewer refuses the probes), a gather side of 8, every pixel integrated numerically over the probes' radiance, and no importance sampling, spatial filter, probe filtering in time, probe cache or near occlusion, whatever those settings say.",
    viewProbeFilteringWaveOps:
      "Whether the conversion of a probe's radiance to its harmonics sums over the subgroups of the device (32 or 64 lanes, where every subgroup has as many) instead of one thread adding the texels in turn: the same sums, added in another order.",
    viewProbeScreenTracesMinimumOccupancy:
      "The number of lanes of a subgroup (32 threads) that must still be marching the depth pyramid for the screen trace of a probe's ray to go on (0 by default: never given up): when fewer are left, the rays still marching give the screen up where they stopped and go on to the scene. A scalability setting that abandons the few long traces that keep a whole subgroup waiting.",
    viewProbeScreenTracesHZBTraversal:
      "Whether a probe's ray walks the depth pyramid hierarchically, which finds thin features, or casts a ray of 16 fixed steps over the furthest depth, limited to a fifth of the screen's width, which is quicker and misses thin features and ends at the first sample behind a surface.",
    viewProbeCacheSortTraceTiles:
      "Whether the trace tiles of the world's probes are ordered by the direction they trace, in groups of 64 tiles, before they are traced, so that the rays of a subgroup point the same way (false by default).",
    viewProbeOcclusionVisibilityBitmask:
      "Whether the near occlusion keeps, for each slice, a bitmask of 32 sectors the samples occlude (a sample's surface given a thickness of half the foreground fraction of the pixel's depth), instead of the highest horizon of each side: a thin occluder then leaves the sectors beside it open. The direction of the open sky is not found in this mode (the normal stands in for it).",
    viewProbeOcclusionHorizonSearch:
      'Whether the near occlusion searches the depth along view-space slices for the occluded horizon (true), or integrates the hemisphere stochastically: 4 rays a pixel (8 from a quality of 2, 16 from 6), cosine distributed, each cast over the furthest depth in four steps, blocked where it meets a surface.',
    viewProbeOcclusionSlopeCompareToleranceScale:
      'Scales the slope tolerance of the rays the stochastic hemisphere casts to tell a hit (0.5 by default); read only where the horizon search is off.',
    viewProbeNearBounce:
      "Whether the near occlusion also gathers the light the near surfaces of the last image give a pixel: along its slices, past the occlusion's reach to a fraction of the screen, the horizon's new surfaces add their lit colour, weighed by the share of the horizon they raise, the cosines of the two normals and a fade at the edge of the search. Only the horizon search finds it (not the visibility bitmask nor the stochastic hemisphere).",
    viewProbeNearBounceMaxScreenFraction:
      "The furthest the short-range global illumination reaches, as a fraction of the screen's width (0.1 by default), held between the occlusion's reach and one.",
    viewProbeNearBounceMaxRayIntensity:
      'The most a sample of the short-range global illumination adds, in the pre-exposed light of the last image (5 by default): a brighter one is scaled down to it.',
  }) satisfies Partial<Record<ViewProbeField, string>>)()

/** The rest of the filters. */
const FILTER_MEANINGS_REST = /* @__PURE__ */ (() =>
  ({
    viewProbeNearBounceHistoryDepthTestRelativeThickness:
      "The relative depth thickness within which the last image's depth must agree with a sample's expected depth for the sample to give light (0.0005 by default).",
    finalGatherAlgorithm:
      "How the indirect light of the opaque surfaces is gathered: 'viewProbes' (the default), probes placed on the screen that trace the screen and the scene, filtered in space and time, or 'diffuseGrid', the world's probes placed round the pixels, their irradiance and occlusion precomputed, interpolated to the pixels: quicker, lower quality, or 'reservoirs', one ray a tile of pixels through the scene's triangles whose hit is kept in a reservoir resampled in time and space and upsampled to the pixels: needs the scene traces and their hardware ray tracing. The diffuseGrid* settings shape the field, the resampledGather* settings the reservoirs.",
    diffuseGridNumClipmaps:
      'The levels of probes of the diffuse grid, from 1 (4 by default); each is wider than the one before by diffuseGridClipmapDistributionBase.',
    diffuseGridClipmapWorldExtent:
      'The extent of the first level of the diffuse grid, in metres (50 by default).',
    diffuseGridClipmapDistributionBase:
      'The base of the power that sizes each next level of the diffuse grid against the first (2 by default).',
    diffuseGridNumProbesToTraceBudget:
      'The probes of the diffuse grid traced each image, in the cost of a whole map each (100 by default).',
    diffuseGridResolution:
      "The cells a side of a level of the diffuse grid's probe placement grid, from 1 to 256 (64 by default).",
    diffuseGridProbeResolution:
      "The texels a side of a probe's radiance map in the diffuse grid, 8 to 64 (16 by default): the rays traced for a probe are its square.",
    diffuseGridIrradianceProbeResolution:
      "The texels a side of a probe's irradiance map in the diffuse grid (6 by default).",
    diffuseGridOcclusionProbeResolution:
      "The texels a side of a probe's occlusion map in the diffuse grid (16 by default).",
    diffuseGridNumMipmaps:
      'The levels of detail of the radiance maps of the diffuse grid, 1 to 3 (3 by default).',
    diffuseGridProbeAtlasResolutionInProbes:
      "The probes along a side of the diffuse grid's atlas, 1 to 255 (128 by default): the memory the field holds; past it the cells go unanswered.",
    diffuseGridProbeOcclusionBias:
      'The bias off the surface, along its normal and toward the viewer, the occlusion of a probe is read at to avoid self-occlusion, as a share of three quarters of a cell (0.8 by default).',
    diffuseGridNearOcclusionRadius:
      'The radius of the near occlusion the diffuse grid gathers with, in pixels (32 by default).',
    diffuseGridInterpolateDownsampleFactor:
      'The reduction the diffuse grid is interpolated and shaded at, 1 or 2 (2 by default).',
    diffuseGridMarkProbesDownsampleFactor:
      "The reduction, on top of the interpolation's, the pixels mark the diffuse grid's probes at, 1 to 8 (2 by default): too high and small geometry flickers black.",
    diffuseGridAdaptivePlacement:
      'Whether the diffuse grid places probes where an interpolation fails for want of an unoccluded one (false by default).',
    diffuseGridAdaptivePlacementFeedbackTileSize:
      'One pixel in every tile of this many pixels a side reports the interpolation failures of the adaptive placement, 1 to 256 (8 by default).',
    probeCacheIrradianceProbeOffsetMode:
      "How the diffuse grid's probes are moved off the surfaces they stand too near before they are traced: gbuffer (the default), toward the ideal place the image's pixels near the probe show (a fifth along their normal, four fifths toward the eye, a quarter of a cell off the surface), averaged, within a quarter of a cell of the cell's centre; worldField, to the best of 64 places within a quarter of a cell round a probe that stands within a twentieth of a cell of a surface of the world field; none, probes stay on their cell's centre. Adaptive probes are moved like the others. With worldField the place found is added to the probe's offset and the sum is held within a quarter of a cell of the cell's centre.",
    diffuseGridMaxRoughnessToEvaluateRoughSpecular:
      'The roughness past which a pixel of the diffuse grid takes its diffuse light as its rough specular (0.8 by default).',
    viewProbeClearHistoryEveryFrame:
      "Whether the probes' history is cleared at every image, for debugging: each image then stands alone, as after a camera cut, every pixel shown through the young history's filter (its neighbours' mean, never its raw noise).",
    viewProbeMaxFramesAccumulated:
      "The images the light of a probe's direction, and a pixel's near occlusion, hold at most, from 1 (scaled by viewProbeUpdateSpeed, and a count past 15 is kept in four bits as a share of it): each new image enters at one over one plus the images held.",
    viewProbeMaxRayDirections:
      "The directions a probe's rays turn through before they come round, from 1: each image traces each texel of the probe's octahedron through one of this many points of it, so that the history averages them. Should follow viewProbeMaxFramesAccumulated.",
    viewProbeExtraAmbientOcclusion:
      "Whether the probes keep an ambient occlusion of their own (false by default): each texel of a probe's octahedron holds how near the nearest hit its rays found there lies (its distance over viewProbeExtraAmbientOcclusionMaxDistance, to the power viewProbeExtraAmbientOcclusionExponent), filtered with the radiance, folded into the octahedron the irradiance is read from, and read by each pixel at its normal; at the integration the pixel's diffuse light is cut to the cone of open sky it leaves, with the multiple bounces of its albedo, and the directions of its rough specular are weighed by it, before the temporal pass blends them.",
    viewProbeExtraAmbientOcclusionMaxDistance:
      'Metres: the distance of the nearest hit past which a probe texel has no extra ambient occlusion (5 by default, from 0.000001 to 10000); used only with viewProbeExtraAmbientOcclusion.',
    viewProbeExtraAmbientOcclusionExponent:
      'The power the extra ambient occlusion of a probe texel is raised to (0.5 by default, from 0.01 to 100): below 1 lightens it near a hit; used only with viewProbeExtraAmbientOcclusion.',
    viewProbeGatherNumMips:
      "The levels of detail of the probes' filtered radiance, from 1 to 12 (1 by default): one texture of that many levels, each coarser level the mean of two by two texels of the one before, and the levels hold a border wide enough to read them; a pixel's rough specular reads the level its four samples' cone asks, the nearest.",
  }) satisfies Partial<Record<ViewProbeField, string>>)()

/** The near occlusion and the reach and start of the scene rays. */
const OCCLUSION_AND_TRACE_MEANINGS = /* @__PURE__ */ (() =>
  ({
    viewProbeMaterialAO:
      "Whether the material's own ambient occlusion darkens the probes' indirect light at the integration, before the temporal pass blends it, with the multiple bounces of the albedo (capped at viewProbeOcclusionMaxAlbedo) as the near occlusion has them; false, the material's occlusion does not reach it.",
    viewProbeNearOcclusion:
      'Whether the contact shadow the probes cannot hold is searched in the depth round each pixel (a horizon search, a level sets its slices) and applied to the indirect light; false, none.',
    viewProbeOcclusionIntensity:
      'How strongly the near occlusion applies, from 0 (none) to 1 (whole).',
    viewProbeOcclusionTemporal:
      "Whether the near occlusion is blended with its history, held to the mean and deviation of its neighbourhood (viewProbeOcclusionClampScale); false, each image stands alone, counted as the light's history: a still view shows the raw search, which the antialiasing settles, and the young history's filter takes it where the light's history is cut.",
    viewProbeBentNormal:
      'Whether the near occlusion keeps the direction of the open sky it finds (the bent normal) beside its amount, over a level that allows it (ultra and cinematic do; high does not): the temporal pass accumulates both and the lighting occludes the rough specular reflection by the cone of open sky along the reflection, as a scalar occlusion cannot; false, the amount alone, the surface normal as the direction.',
    viewProbeOcclusionSteps:
      'The samples of the depth the horizon search takes along each side of a slice, from 1.',
    viewProbeOcclusionForegroundFraction:
      "How much nearer to the eye than the pixel, as a share of the pixel's depth, a sample must be to count as foreground and have its occlusion rejected.",
    viewProbeOcclusionMaxAlbedo:
      'The albedo above which the multiple bounces of the occlusion see none more (the material occlusion too): near-white surfaces keep some.',
    viewProbeOcclusionFoliageStrength:
      "The most the near occlusion applies on the pixels of a thin double-sided sheet that transmits light (a leaf, a curtain: a material with a subsurface colour), from 0 (none) to 1 (whole): their occlusion amount is mixed toward 1 by it, which stands for the light scattering through the sheet. Negative, the default, is the level's row: 0.7 at high, ultra and cinematic (the balanced preset writes 1, whose diffuse grid lights them flatter).",
    viewProbeOcclusionClampScale:
      "How far, in deviations of its neighbourhood, the history of the occlusion may stray from the neighbourhood's mean: larger ghosts more and flickers less; zero or less, no clamp.",
    viewProbeNearOcclusionApplyDuringIntegration:
      'Whether the near occlusion is applied to the light of a pixel, and the rough specular of a pixel weighed by the share of each direction it leaves open, at the integration (before the temporal blend, so that it streaks on moving objects; the history then keeps none of it, and the occlusion is searched at the reduction of the integration, viewProbeIntegrateDownsampleFactor, which it must be asked the same as); false (the default), the integration weighs nothing and the occlusion goes over the light once, where the lighting reads it.',
    viewProbeNearOcclusionDownsampleFactor:
      "The reduction, 1 or 2, the near occlusion is searched at (the pixels of the image over a texel of it): 2 searches a fourth of the pixels and rebuilds the others from their neighbours. -1 (the default) takes the level's own (high 2, ultra and cinematic 1). It is 1 where the occlusion is applied during the integration (viewProbeNearOcclusionApplyDuringIntegration) and the integration is asked another reduction (viewProbeIntegrateDownsampleFactor), or where it is not blended with its history (viewProbeOcclusionTemporal false).",
    viewProbeIntegrateDownsampleFactor:
      'The reduction, 1 (the default) or 2, the integration of the probes runs at (the pixels of the image over a texel of it): 2 integrates a fourth of the pixels, the same one of each two by two block every image, which makes the pass faster but can blur some of the fine indirect light of a normal map; the temporal pass then rebuilds each pixel from the one of the four texels round it that its depth and normal weigh most. It is 1 where the near occlusion is applied during the integration (viewProbeNearOcclusionApplyDuringIntegration) at another reduction than this one (viewProbeNearOcclusionDownsampleFactor), and where its tiles are not classified (viewProbeIntegrationTileClassification false). With both at 2 the occlusion is searched at the same reduction.',
    viewProbeIntegrationTileClassification:
      "Whether the integration of the probes is dispatched over lists of tiles of eight by eight pixels, one list for each of its three modes (true, the default): the simple mode takes the diffuse light over pi for the rough specular and samples nothing, the sampled mode samples the pixel's BRDF over the probes' radiance for its diffuse light where viewProbeDiffuseIntegralMethod asks it and samples the lobe of the rough specular, and the complete mode (any tile with a hair pixel) samples the whole sphere for hair; a tile with no lit pixel is cleared and integrated by none. A tile takes the most complete mode of its pixels. false, one dispatch over every pixel runs every branch for each of them (slower), and the integration is not downsampled (viewProbeIntegrateDownsampleFactor is then 1).",
    viewProbeDiffuseIntegralMethod:
      "How the diffuse light of a pixel is integrated from the probes it reads, 0 (the default), 1 or 2: 0 evaluates their preintegrated irradiance at the pixel's normal (the harmonics or the octahedral map their format keeps); 1 samples the pixel's diffuse BRDF eight times over the probes' coarsest filtered radiance (noisy and slower, but the same for any shading model; hair always takes it); 2 integrates numerically over every texel of the probes (the slow exact mode), which has no tile classification and so runs every branch for every pixel. The light is put under the occlusion of the probes and the near occlusion as the multiple bounces of the albedo make it.",
    viewProbeSceneTraces:
      "Whether a probe's ray the screen left is marched through the world field, from where the screen lost it to the reach of the probe's cell (as far as the probe cache is asked to be traced before it is read), and, where it meets a surface, takes the light the surface atlas holds there (its final lighting) — before the probe cache answers what the march leaves; false, the screen then the probe cache alone. The switch is shared with the reflections' march through the field.",
    viewProbeMaxTraceDistance:
      "Metres: the furthest a probe's ray looks for a surface, from 0.0001 to 10485.76; past it the ray has left the scene.",
    viewProbeMinTraceDistance:
      "Metres: the nearest a probe's scene ray starts (from the point it leaves the surface by), from 0.0001 (the default) to 10.",
    viewProbeSurfaceBias:
      "Metres, from 0.0001 to 1: how far off the surface a probe's scene ray starts (along the surface's normal and along the ray), and, twice, how far back from where the screen lost the ray the trace begins.",
  }) satisfies Partial<Record<ViewProbeField, string>>)()

/** The interpolation, the history, the disocclusion and the screen trace. */
const HISTORY_AND_SCREEN_TRACE_MEANINGS = /* @__PURE__ */ (() =>
  ({
    viewProbeInterpolationDepthWeight:
      'The weight the plane distance of a probe, over its depth, gives in the interpolation a pixel makes between the probes round it: larger, the probes on other planes weigh nothing sooner (the exponent is this times minus ten thousand).',
    viewProbeInterpolationDepthWeightForFoliage:
      'viewProbeInterpolationDepthWeight for the pixels with backface diffuse light (thin double-sided sheets that transmit light and subsurface materials) alone: foliage has many edges, so a gentler distance test spawns fewer adaptive probes, and light leaking is less visible on it. It applies whether or not viewProbeTwoSidedFoliageBackfaceDiffuse gathers their backface light.',
    viewProbeInterpolationDepthWeightFallback:
      'The same weight for the probes a pixel falls back to where the first weights left none.',
    viewProbeHistoryDistanceThreshold:
      "The relative depth difference past which a pixel's history is another surface's and is dropped (raised at the grazing angles of the surface): lower removes ghosting, raises flicker.",
    viewProbeHistoryDistanceThresholdForFoliage:
      "viewProbeHistoryDistanceThreshold for the pixels with backface diffuse light (thin double-sided sheets that transmit light and subsurface materials) alone: foliage has many edges and discontinuities, so a larger threshold keeps more of its history. A history texel of the other kind (a sheet's against a solid surface's) is dropped whatever the threshold.",
    viewProbeNormalThreshold:
      "The angle, in degrees, past which a history texel's normal is another surface's: its history is dropped, so a moving object leaves no streak of light on the ground under it.",
    viewProbeRelativeSpeedThreshold:
      "The speed difference, over the probe's depth (a metre at least), from which the end of a ray counts as moving against its probe.",
    viewProbeFastUpdateFraction:
      "The share of a pixel's light that must move (rays ending on moving surfaces) for the histories it keeps beside its light — its near occlusion where no clamp holds it, its short-range illumination — to give way entirely (taken as 0.001 at least).",
    viewProbeMaxFastUpdate:
      'The most those histories give way by where the light moves, from 0 to 1: nearer 1, faster to follow the change and noisier.',
    viewProbeImportanceIncomingLighting:
      "Whether the importance sampling also follows the light that reaches the probe: each direction's probability is the cosine lobes' times the light's; false, the cosine lobes alone (with viewProbeImportanceSampling on).",
    viewProbeRadianceHistory:
      "Whether the light the importance sampling follows is the last image's filtered probes (reprojected to where this probe stood); false, the world's bounce probes alone.",
    viewProbeMinPdfToTrace:
      'The least share of the cosine lobes, from 0 to 1, for which a ray is traced: a direction under it gives its ray to a more probable one, which is traced as four. Larger darkens corners, smaller noises them.',
    viewProbeAmortizedTracing:
      "Whether each image traces a share of the view probes alone (off by default): a probe is traced once in viewProbeAmortizedTracingPeriod images, the tiles taking their turns in an ordered dither, and between its turns its rays read the light the last image's filtered probes hold where its surface stood (the four round it on its plane, by their bilinear weights) in place of tracing. A probe is traced at once where the last image holds no such light for it, or where a pixel it stands for has a history younger than the period: uncovered, or cut where its light moved. Every probe is traced where the last image left no history.",
    viewProbeAmortizedTracingPeriod:
      "The images over which every view probe is traced once with viewProbeAmortizedTracing on: 4, the default, traces a quarter of them an image. No more than the images a pixel's light is held over (viewProbeMaxFramesAccumulated) count.",
    viewProbeGuidedRays:
      "Whether the view probes trace fewer rays, drawn where the light comes from (off by default; with viewProbeImportanceSampling on): viewProbeGuidedRayShare of a probe's rays, drawn in strata over the importance sampling's probabilities — the cosine lobes of its pixels times the light the last image gathered there, three quarters, and an even share of the directions its pixels ask, one quarter — each weighed by one over its probability times the rays, so that on average a probe gathers the light every texel's ray would; a second ray in a texel is traced through one of its four quarters. The images a pixel's history holds are multiplied by the rays over those traced, so the noise does not rise.",
    viewProbeGuidedRayShare:
      "The share of a probe's rays traced with viewProbeGuidedRays on, one ray at least: 0.5, the default, traces 32 of the 64 rays of eight rays a side.",
    viewProbeSpatialFilterPositionWeightScale:
      "The scale of the weight a neighbouring probe's depth gives its light in the spatial filter: larger, the probes on other surfaces weigh nothing sooner.",
    viewProbeSpatialFilterMaxHitAngle:
      "Degrees: the angle past which a neighbouring probe's ray, seen from this probe, no longer weighs in the spatial filter.",
    viewProbeDisocclusionMaxFrames:
      "The frames the history of a probe's pixels holds under which a pixel counts as disoccluded; 0 turns the disocclusion filtering off.",
    viewProbeDisocclusionFraction:
      "The share, from 0 to 1, of a probe's pixels that must be disoccluded for the probe to be, which relaxes its spatial filter's angle test.",
    viewProbeHistoryDepthTestThickness:
      "How far apart, in device depth, a screen trace's hit and the last image's depth may be for the last image's lit colour to answer the ray, times the projection's depth scale (1 under a perspective); larger keeps more hits and ghosts more.",
    viewProbeRelativeDepthThickness:
      "The thickness, relative to its depth, the screen trace gives a surface it crosses (0.02 by default), times the projection's depth scale (1 under a perspective): larger finds hits behind thin edges.",
    viewProbeMaxIterations:
      "The most steps the screen trace's march takes through the depth pyramid.",
    viewProbeFixedJitterIndex:
      "From 0 on, the temporal index of the directions of the probes' rays is this index held, for debugging and to inspect the sampling patterns (-1 by default: it moves with the image; the probes' places are held whatever it is). When -1, randomLightingFrozenFrame holds it if that is set, else viewProbeFixedStateFrameIndex.",
    viewProbeFixedStateFrameIndex:
      "From 0 on, the frame index the noise of the probes' screen trace, of the near occlusion and of the rounding of the light a pixel keeps is drawn at is this index held, for debugging (-1 by default: it moves with the image; randomLightingFrozenFrame wins over it). It also holds the directions of the probes' rays while viewProbeFixedJitterIndex and randomLightingFrozenFrame are -1.",
    randomLightingFrozenFrame:
      "From 0 on, the frame index the noise of the stochastic lighting is drawn at is this index held, for debugging (-1 by default: it moves with the image): the pixels' history test and the texel of the occlusion each pixel reads. It also holds the noise viewProbeFixedStateFrameIndex holds, and the directions of the probes' rays while viewProbeFixedJitterIndex is -1.",
  }) satisfies Partial<Record<ViewProbeField, string>>)()

/** The probe cache of the world's probes, the thickness of the surfaces and the foliage. */
const PROBE_CACHE_AND_FOLIAGE_MEANINGS = /* @__PURE__ */ (() =>
  ({
    viewProbeCache:
      "Whether the light a probe's ray finds beyond the screen and the near scene is read from the world's probes' radiance maps — every world probe holds the light it sees by direction, traced over its own octahedron, filtered with its neighbours and read by the eight probes round the point, as a level's row sets the map's side and the probes traced an image; false, such a ray sees the sky alone.",
    viewProbeCacheReprojectionRadiusScale:
      "How far, as a multiple of the probes' nearest ray start (the diagonal of their cell), the direction a ray reads a probe by is moved onto a sphere round the probe: larger, the probes read more as if their light came from far away.",
    viewProbeCacheFramesToKeepProbes:
      'The frames a world probe that no pixel reads any more stays in the probe cache before it is given back (8 by default): larger, more probes are reused from one image to the next, but a pixel may filter from probes whose light is stale; 0, a probe is kept only while it is read.',
    viewProbeCacheTemporaryAtlasDownsampleFactor:
      "The factor, from 1 to 1024 (6 by default), the probe cache's atlas is divided by for the temporary atlas the world probes one image updates are traced into: the pool over it is the most probes an image queues at a small budget (four times the budget past it). Larger, less transient memory, but a queue that may overflow and show artifacts.",
    viewProbeMarkDownsampleFactor:
      'Where the image casts no view probe (the diffuse grid or the light of the screen itself gathers it, the level is off, or it is the first image), the cells of the probe cache it reads are marked from one pixel in this many along each side of the image already downsampled by viewProbeInterpolateDownsampleFactor (2 by default, from 1 to 8; the pixel turns with the frame): larger marks fewer pixels, but small geometry may flicker black.',
    viewProbeInterpolateDownsampleFactor:
      'The downsampling, from 1 to 2 (2 by default), of the image that the cells of the probe cache are marked from where the image casts no view probe, before viewProbeMarkDownsampleFactor: one pixel in this many along each side, turning with the frame.',
    viewProbeTranslucencyReflectionsProbeCache:
      'Whether the translucent surfaces mark the cells of the probe cache they read: their meshes are drawn once more, at the image downsampled by viewProbeTranslucencyReflectionsMarkDownsampleFactor, and each fragment marks the cells round its point, so that a pane in front of a cell no opaque pixel reads still finds its probes; false, only the opaque surfaces mark and a translucent surface may read probes that were never traced.',
    viewProbeTranslucencyReflectionsMarkDownsampleFactor:
      'The factor, from 1 to 64 (4 by default; a power of two advised), the image is downsampled by for the translucent surfaces to mark the probe cache from: larger marks fewer fragments but leaves cells of small panes unmarked; smaller costs more fragments. The depth pyramid level of the occlusion test follows it.',
    viewProbeTranslucencyReflectionsHizOcclusionTest:
      'Whether a translucent fragment hidden behind the opaque surfaces, by the depth pyramid, marks nothing in the probe cache; false, it marks the cells even behind a wall.',
    viewProbeTranslucencyReflectionsClipmapFadeSize:
      'Probes, from 0.001 to 16 (4 by default): the width of the dithered transition at the edge of a level of the probe cache over which a translucent surface moves its mark from the level to the next coarser one.',
    viewProbeCacheSpatialFilter:
      "Whether a world probe's radiance is averaged, texel by texel, with its six neighbours' — each weighed by the angle its ray makes and by whether a surface stands between the two probes — when it is traced; false, as traced.",
    viewProbeCacheFilterHitAngle:
      "Radians: the angle past which a neighbouring world probe's ray, seen from this probe, no longer weighs in the radiance filter; larger filters nearby features and leaks more.",
    viewProbeCacheTraceTiles:
      "How densely a world probe's radiance map is traced: automatic (the default), tile by tile at the resolution the view probes' pixels ask for in that direction (a tile whose direction their cosine lobes weigh above viewProbeCacheSupersampleTileBrdfThreshold is traced at twice the resolution, and again at four times within the supersample distance), half the side where no view probe's pixels reach the probe; full, the whole side for every probe; half, half the side; supersampled, twice the side, averaged down. Whichever it is, a probe past the downsample distance, or one first traced where the budget had no room, is traced at half a side, and one within the supersample distance at twice it.",
    viewProbeCacheSupersampleTileBrdfThreshold:
      "From 0 (the default is 0.1): the value of the view probes' cosine lobes in a direction (0 to 1) above which a tile of a world probe's radiance map is traced at twice the resolution, so that the directions the pixels read most are the best sampled; read only with viewProbeCacheTraceTiles automatic.",
    viewProbeCacheDownsampleDistance:
      'Metres: the probes further than this from the eye are always traced at half a side.',
    viewProbeCacheSupersampleDistance:
      'Metres: only the probes nearer the eye than this may be supersampled; zero or less, none.',
    viewProbeCacheMipmaps:
      "The levels of detail of the probe cache's maps, from 1 to 3: a ray's cone wider than a texel of the map reads a coarser level (each half the side of the one before), so that the maps' texels are not aliased; 1 keeps the whole side alone.",
  }) satisfies Partial<Record<ViewProbeField, string>>)()

/** The rest of the probe cache's. */
const PROBE_CACHE_MEANINGS_REST = /* @__PURE__ */ (() =>
  ({
    viewProbeCacheSkyVisibility:
      'Whether the probe cache keeps the sky apart from the light: each texel holds, beside the light the rays found on surfaces, the share of its ray that left the scene, which the reader fills with the sky itself in that direction (the sky then follows the current sun without the maps being traced again); false, the sky is in the light.',
    viewProbeCacheHardwareRayTracing:
      "Whether a world probe's rays are cast through the scene's triangles (where the scene has acceleration structures, once the program is compiled) instead of marched through the world field: from the nearest a ray starts at, to the probes' reach less hardwareTraceBackoffBias, passing the translucent primitives and culling no face; the light of a hit is the surface atlas's, read at its point from the imprints of the placement it met with surfaceAtlasHardwareRayTracingSurfaceAtlasSamplingDepthBias, the back of a one-sided primitive bringing none; a ray that hits nothing leaves the scene, and one that stopped after surfaceAtlasHardwareRayTracingMaxIterations triangles without a hit is a black hit.",
    hardwareTraceBackoffBias:
      "Metres: the pull-back bias every ray cast through the scene's triangles shares (0.08 by default, 8 centimetres): how far short of the probes' reach a world probe's ray ends (with viewProbeCacheHardwareRayTracing), and how far nearer than where the screen lost it a view probe's ray resumes (with viewProbeHardwareRayTracing).",
    viewProbeHardwareRayTracing:
      "Whether the rays the screen left are cast through the scene's triangles (where the scene has acceleration structures, once the program is compiled) instead of marched through the world field (with viewProbeSceneTraces on): from where the screen lost the ray, pulled back by hardwareTraceBackoffBias, to the reach of the probe's cell, off the probe's surface along its normal by viewProbeHardwareRayTracingNormalBias (the normal turned toward the ray on a thin double-sided sheet) and no nearer along the ray than viewProbeHardwareRayTracingBias (viewProbeHardwareRayTracingHairBias for a hair pixel), passing the translucent primitives and avoiding the geometry the ray starts on as surfaceAtlasHardwareRayTracingAvoidSelfIntersections says; the light of a hit is the surface atlas's, read at its point from the imprints of the placement it met with surfaceAtlasHardwareRayTracingSurfaceAtlasSamplingDepthBias, nothing from a hit nearer than surfaceAtlasHardwareRayTracingMinTraceDistanceToSampleSurfaceAtlas nor from the back of a one-sided primitive, dithered into the ray's word; a ray that stopped after surfaceAtlasHardwareRayTracingMaxIterations triangles without a hit is a black hit; the rays that hit nothing are answered by the probe cache.",
    viewProbeHardwareRayTracingBias:
      "Metres: the nearest along its direction a view probe's ray through the scene's triangles starts (0.001 by default, a tenth of a centimetre); used only with viewProbeHardwareRayTracing.",
    viewProbeHardwareRayTracingNormalBias:
      "Metres: how far off its surface, along the probe's normal, a view probe's ray through the scene's triangles starts (0.001 by default); used only with viewProbeHardwareRayTracing.",
    viewProbeNearOcclusionHardwareRayTracing:
      "Whether the near occlusion (and its bent normal) is cast through the scene's triangles, where the scene has acceleration structures and once the program is compiled, in place of the horizon search or the screen's rays (false by default): a pixel casts four rays, eight from a view probe quality of 2, sixteen from 6, cosine distributed over its hemisphere as far as two tiles of pixels of the image's width at its depth, the first hit of any opaque surface blocking one; the short-range global illumination is then not gathered.",
    viewProbeNearOcclusionHardwareRayTracingNormalBias:
      "Metres: how far off its surface, along the pixel's normal, a ray of the near occlusion through the scene's triangles starts (0.001 by default, a tenth of a centimetre); used only with viewProbeNearOcclusionHardwareRayTracing.",
    viewProbeHardwareRayTracingHairBias:
      "Metres: the nearest along its direction a ray through the scene's triangles starts from a hair pixel (0.02 by default), where the triangles heavily mismatch the surface drawn; used only with viewProbeHardwareRayTracing.",
    viewProbeThicknessScaleWithoutField:
      "The scale of the thickness the screen trace gives the depth buffer's surfaces at a pixel whose surface has no distance field to resume a ray behind it (2 by default; 1 where it has one): larger treats those surfaces as thicker; used only where the image's rays are not cast through the scene's triangles (viewProbeHardwareRayTracing off, or the scene without acceleration structures or its program not yet compiled), which make it 1 for every pixel.",
    viewProbeThicknessCertaintySteps:
      'The linear steps taken along the ray past a screen hit, from 0 to 64 (4 by default), that look for a thin feature in front of it and drop the hit if one is found; used only where foliage hits are not skipped (viewProbeSkipFoliageHits off), else 0.',
    viewProbeSkipFoliageHits:
      "Whether a screen trace's hit on a thin double-sided sheet that transmits light (a leaf, a curtain: a material with a subsurface colour) is dropped, so the ray goes on to the next stage; true by default, which avoids the aliasing of high-frequency foliage. The probes' march reads the half-resolution level of the depth pyramid or the full-resolution depth by hizFullResDepth.",
    viewProbeSkipHairHits:
      "Whether a screen trace's hit on a hair pixel is dropped, so the ray goes on to the next stage; false by default. True also keeps the pixels of hair from tracing the screen at all, their rays going on to the next stage whole: a way to avoid the aliasing of high-frequency hair cards.",
    viewProbeSkipUnlitHits:
      "Whether a screen trace's hit on an unlit surface is dropped, so the ray goes on to the next stage; false by default. A way to avoid the noise of strong emissives.",
    viewProbeScreenTracesHairBias:
      "Metres: how far along its direction a view probe's ray from a hair pixel starts (0.02 by default, two centimetres), where hair is complex geometry that needs a bias of its own; used only with viewProbeScreenTraces.",
    viewProbeSkylightLeakingRoughness:
      "The roughness the sky light is read at for the light that leaks onto the surfaces a probe's ray finds (0.3 by default): 0 gives the sky unfiltered, larger values hide its features in the leaking. The leaking itself is the sky light's share reflectionSkylightLeaking names, tinted by reflectionSkylightLeakingTintRed, …Green and …Blue, which both the reflections and the probes' rays take (none by default).",
    viewProbeFullSkylightLeakingDistance:
      "Metres: the distance of a probe's ray hit at which the sky light leaks onto it whole (10 by default; the share grows linearly from the probe's surface), held to the furthest a ray looks (viewProbeMaxTraceDistance); used only where reflectionSkylightLeaking is above 0.",
    viewProbeHeightFogOnGI:
      "Whether the height fog is laid over the light the probes' rays bring back from the scene, as it is over the reflections' rays (false by default: the effect is usually less noticeable than on the reflections, and in a heavily fogged scene it mismatches the direct lighting, the sky lighting being removed). A ray a hit found is fogged along the distance it hit at, from the point it started at; a ray that found nothing, and was answered by the probe cache or the sky, from the probe's own point over at least reflectionMinDistanceForFoggingSky; the fog is laid on the light where it is written, with no pass of its own; the rays the screen answered already hold the fog the image drew. It needs reflectionHeightFog on, and is used only at a level that casts probes.",
  }) satisfies Partial<Record<ViewProbeField, string>>)()

/** The foliage and the roughness limits. */
const FOLIAGE_MEANINGS = /* @__PURE__ */ (() =>
  ({
    viewProbeTwoSidedFoliageBackfaceDiffuse:
      "Whether the pixels of a thin double-sided sheet that transmits light (a leaf, a curtain: a material with a subsurface colour) gather the light along their backface from the probes, accumulated like the front's and lit on the subsurface colour, over a level that allows it (ultra and cinematic do; high does not); false, or at a level that does not, the back of the sheet reads the sky light's irradiance.",
    viewProbeMaxRoughnessToEvaluateRoughSpecular:
      "The roughness past which a pixel's rough specular reflection is the diffuse light over pi instead of four samples of its GGX lobe in the probes' radiance (blended over the 0.2 below it); a pixel whose reflection is traced whole takes the diffuse light too. Lower values save cost and lose rough specular.",
    viewProbeMaxRoughnessToEvaluateRoughSpecularForFoliage:
      "The same roughness for the pixels of a thin double-sided sheet that transmits light (a leaf, a curtain). Negative, the default, is the row of the reflections' level (reflectionQuality): 0.4 at high, 0.8 at ultra and cinematic and where the reflections are off.",
  }) satisfies Partial<Record<ViewProbeField, string>>)()

/** The resampled gather (`finalGatherAlgorithm` 'reservoirs'). */
const RESERVOIR_MEANINGS = /* @__PURE__ */ (() =>
  ({
    resampledGatherDownsampleFactor:
      'The reduction from the image at which a ray is traced and a reservoir made and resampled, from 1 to 8 (2 by default): the main cost of the resampled gather.',
    resampledGatherFixedJitterIndex:
      'When 0 or more, the frame index every random number of the resampled gather is drawn with, to debug (-1 by default: the image number).',
    resampledGatherTemporalResampling:
      'Whether each reservoir is merged with the reservoirs of the last image round where its surface stood (true by default).',
    resampledGatherValidateTemporalReservoirsEveryNFrames:
      "Every this many images (0, the default, never) the last image's reservoirs are validated: their rays are traced again, and a reservoir whose hit moved is dropped, one whose light changed is weighed down. Quicker to follow a change of the lighting, noisier.",
    resampledGatherTemporalResamplingResetHistory:
      'Whether the reservoirs of the last image are discarded, once, at the image it is turned on (false by default).',
    resampledGatherSpatialResampling:
      'Whether each reservoir is merged with the reservoirs round it (true by default).',
    resampledGatherSpatialResamplingNumPasses:
      'The passes of the spatial resampling, 0 to 16 (2 by default).',
    resampledGatherSpatialResamplingNumSamples:
      'The neighbours each reservoir takes in a spatial pass (4 by default).',
    resampledGatherSpatialResamplingKernelRadius:
      "The radius of the spatial resampling, as a fraction of the reservoir view's width (0.05 by default).",
    resampledGatherResamplingAngleThreshold:
      'The largest angle in degrees between the normals of two reservoirs that are merged (25 by default).',
    resampledGatherResamplingDepthErrorThreshold:
      'The largest relative depth difference between two reservoirs that are merged (0.01 by default).',
    resampledGatherSpatialResamplingOcclusionScreenTraceDistance:
      "The length, as a fraction of the screen, of the screen trace that checks the hit of a neighbour's reservoir is not hidden from the pixel before it is merged (0.2 by default); 0 checks nothing.",
    resampledGatherMaxRayIntensity:
      'The most light a ray brings back, in the pre-exposed units of the image (100 by default); a brighter one is scaled down to it, which keeps fireflies away.',
    resampledGatherUpsampleMethod:
      "How a pixel reads the reservoirs: 'spiral' (the default) takes samples along a spiral of them, 'jitteredBilinear' a bilinear read at a jittered place that falls back to the unjittered one, 'passthrough' the nearest reservoir alone (for debugging; it computes no variance, so the bilateral filter blurs only the disocclusions the accumulation finds).",
    resampledGatherUpsampleKernelSize:
      'The radius of the upsampling, in reservoir texels (3 by default).',
    resampledGatherUpsampleNumSamples:
      "The reservoirs the 'spiral' upsampling takes, from 1 (16 by default).",
    resampledGatherTemporal:
      "Whether the pixels' light is accumulated over the images (true by default).",
    resampledGatherClearHistoryEveryFrame:
      "Whether the pixels' accumulated light is discarded at every image, for debugging (false by default).",
    resampledGatherTemporalDistanceThreshold:
      "The relative depth difference past which the last image's light is not taken for the pixel's (0.005 by default): lower follows moving objects closely, higher flickers less.",
    resampledGatherTemporalMaxFramesAccumulated:
      "The images a pixel's light accumulates over at most (10 by default, scaled by the global illumination update speed): lower follows a change of the lighting faster, higher is steadier.",
    resampledGatherBilateralFilter:
      'Whether a bilateral filter blurs the accumulated light where it is still noisy, the last step of the resampled gather (true by default).',
    resampledGatherBilateralFilterSpatialKernelRadius:
      "The radius of the bilateral filter, as a fraction of the view's width (0.002 by default).",
    resampledGatherBilateralFilterNumSamples:
      'The samples the bilateral filter takes, 1 to 16 (8 by default; twice as many where the pixel is very noisy).',
    resampledGatherBilateralFilterDepthWeightScale:
      "The scale of the filter's weight on the distance of a sample's surface from the pixel's plane (10000 by default).",
    resampledGatherBilateralFilterNormalAngleThresholdScale:
      'The scale of the angle between two normals at which the filter stops weighing a sample (0.2 by default).',
    resampledGatherBilateralFilterStrongBlurVarianceThreshold:
      'The variance of the upsampled light above which a pixel is blurred twice as wide (0.5 by default).',
    resampledGatherNearOcclusion:
      'Whether the resampled gather adds a short-range, full-resolution occlusion (the contact shadows its spatial filtering lacks) to its light (true by default; it needs the near occlusion viewProbeNearOcclusion on, and follows its reduction and strength).',
    resampledGatherNearOcclusionMaxScreenTraceFraction:
      'The reach of that near occlusion, as a fraction of the screen width, 0 to 1 (0.02 by default).',
  }) satisfies Partial<Record<ViewProbeField, string>>)()

/** What each setting of the view probes means (`../bounce/viewProbeOptions.ts`); they apply where the
 *  bounce is on and the scene has a lit surface. The defaults and the ranges are the schema's own. */
export const VIEW_PROBE_MEANINGS: Readonly<Record<ViewProbeField, string>> =
  /* @__PURE__ */ (() => ({
    ...PLACEMENT_AND_FILTER_MEANINGS,
    ...FILTER_MEANINGS,
    ...FILTER_MEANINGS_REST,
    ...OCCLUSION_AND_TRACE_MEANINGS,
    ...HISTORY_AND_SCREEN_TRACE_MEANINGS,
    ...PROBE_CACHE_AND_FOLIAGE_MEANINGS,
    ...PROBE_CACHE_MEANINGS_REST,
    ...FOLIAGE_MEANINGS,
    ...RESERVOIR_MEANINGS,
  }))()
