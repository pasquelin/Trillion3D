import type { FamilyName } from '../runtime/settingFamilies.ts'
import type { EngineModuleName } from './table.ts'

/**
 * THE SETTINGS FAMILIES THAT ACT THROUGH ONE MODULE ALONE (`SETTING_FAMILIES`), each with that
 * module: while it is off, nothing the family holds changes an image or a frame, so an editor may
 * hide it. The sky's quality settings (`skyQuality`) are read by the sky's passes alone — its air,
 * light, fog and clouds —, and their switches read at a session's opening choose only how the
 * clouds' shadows reach the see-through surfaces. The volumetric fog's family (`volumetricFog`)
 * is no module's, though most of its rows act through the fog module's passes alone — the volume's
 * quality, history, lights and samples (`volumetricFog…`), the fog spheres' drawing, count,
 * tiles and depth (`fogSphere…` but its project switch): a family is one module's whole or
 * none, and its other rows act whatever the fog module says — the height fog's analytic law reads
 * `fogEnabled`, `fogReadsAtmosphere`, `fogMatchesVolume`, `fogOrthoHeightAdjustment` and
 * `fogReadsSkyLight`, the fog drawn into textures of its own `fogOwnComposite` and
 * `fogScatterInScreenSpace…`, and a session reads `fogSphereSupport` at its opening, which
 * shapes the text of every program that lays the fog. The motion blur's, the depth of field's and the bloom's
 * are the effects': only the passes of their kind read them, and what reads them beside the image —
 * the temporal pass's flattened motion, the shadows' bias and the translucency's split by the depth
 * of field — reads them through the passes that draw. The path tracer's (`pathTracing`) is the path
 * tracing module's: a world's views read none of it while the module is off, and its field
 * `pathTracing` is the page's word on the module. The density volumes'
 * (`densityVolumeRendering`) are the volumes': only their passes, and the lit passes' read of
 * the shadows they cast, read them. The Gaussian blur's is no module's: the local exposure blurs by
 * it too. The subsurface scattering's (`subsurfaceScattering`) is no module's: the lighting reads its
 * transmittance distance — the thin subsurface model's hue shift — and its sampling channel — the
 * profiles' rows the lights read — whatever the subsurface module says. The thin water's
 * (`thinWater`) is no module's: its two switches read when a session opens (the separated
 * sun's and the sun's full trace, `thinWaterShadersSupport…`) shape the blend program's water
 * stage, compiled on the scene's materials whatever the water module says, which is a switch over
 * the setting `thinWater`, not that setting. The animation's run-time
 * settings (`animation`: `animationMinScreenSize`, `animationBankInterpolation`,
 * `animationBankTimeScale`) are the deformation's, the family whole: the screen size under which an
 * instanced skinned object rests is read by the banks' tracks as they choose a root's state, the
 * keys' blend by the bank pass that poses the tracks, and the time scale is written into the banks'
 * clocks by the session's deformation alone — the clocks advance by the scale it last wrote —; while
 * the deformation is off no track is played nor posed and every model is drawn at rest, whatever the
 * animation module says. The ambient occlusion's (`ambientOcclusion`, its ray-traced method's
 * settings with it) are the ambient occlusion module's: only its passes read them, and the
 * lighting's keep of the scene trace for its rays reads them through the module's word; while it
 * is off the lighting applies none. The hair strands' (`hairStrands`, the family whole: their
 * visibility, light, voxels, deep shadows, curve raster, composition and debug views) are the hair
 * module's: only the strands' passes read them, the passes of other owners over the strands — the
 * shadow maps', the bounce's, the sky light's trace, the sampled lighting's, the temporal pass's,
 * the ambient occlusion's pass over them — read the view the strands' code drew, none while the
 * module is off; its field `hairStrands` stays the strands' own switch beneath the module's word.
 * The light profiles' (`lightProfile`, the family whole) are the light profiles module's: the
 * atlas's side, its most profiles and its forced writes are read by the sync that fills it, and its
 * debug view draws the atlas's figures, none while no atlas is made; while it is off no atlas is made.
 * The light patterns' (`lightPattern`) are no module's: `lightPatternFormat` is also the format
 * of the surface atlas's shadow masks, which its lighting makes whatever the light patterns module
 * says.
 * The exposure's (`exposure`) is no module's: the automatic exposure module is a switch over its
 * `exposureMethod` and the scene's exposure, and while it is off the manual method's camera, the
 * bias, the compensation curve, the local exposure and the pre-exposure in the family are read all
 * the same — the exposure is held from them —, so an editor may hide none of it.
 * The rectangle lights' pictures' (`rectLightAtlas`) is no module's: its row
 * `sampledLightsTexturedRectLights` chooses the sampled lighting's sampling program — the one that
 * reads the pictures or the one of plain rectangles — whatever the rect light pictures module says;
 * the atlas's side, filter, ratio, format, forced writes and debug view act through the module's
 * atlas alone, none made while it is off.
 * The tessellation's (`tessellation`, the family whole) are the displacement module's: its switch
 * `tessellation` is read through the module's word alone (`displacementOn`), by the rule of its
 * row and by the material table's wait for the displaced shading variants; its dicing rate, its
 * patches per group and its capacities by the instance its code holds and the image's input to it,
 * its shadows' two switches by the shadow maps' chain, each only while the image tessellates; while
 * it is off nothing tessellates and no row of the family changes an image.
 * The texture filtering's (`textureFiltering`) is no module's: the streamed textures' anisotropy
 * (`virtualTextureMaxAnisotropy`, `virtualTextureAnisotropicFiltering`) writes the headers every
 * textured program reads its tiles by, and `textureMaxAnisotropy` filters the textures read whole,
 * whatever the virtual textures module says, which governs which tiles are streamed, never how
 * they are read.
 * The baked light volume's (`bakedLightVolume`, the family whole) are the baked light module's:
 * its switch, the loading range and the bricks' memory are read by the lightmap's frame step, and
 * the samples' debug view by the spheres drawn over the lightmap, each only while a lightmap is
 * read; while it is off none is read nor made, and no row of the family changes an image.
 * The translucent light volume's (`translucentLightVolume`) is no module's: its row
 * `translucentLightVolumeMarkVoxels` keys the blend programs' radiance mark stage (`contractLight.ts`)
 * and its row `translucentLightVolumeDebug` asks the debug views' family whatever the translucent light volume module says — as they do while the setting `translucentLightVolume` is off, the image the
 * module off draws —, though its other rows act through the volume's passes alone, none made while
 * it is off; the module is a switch over that setting, not that setting.
 * The cube captures' (`cubeCapture`, the family whole) are the cube captures
 * module's: their switch, their cubes' side, supersampling and near plane, the lights' functions in
 * them and their diffuse light are read by the captures' code alone as it makes them and writes
 * their records — the lighting reads only the records written —; while it is off no capture is made
 * and no row of the family changes an image; its field `cubeCaptures` stays the captures' own
 * switch beneath the module's word.
 * The tyre marks' (`marks`, the family whole) are the marks module's: the ring's capacity and a
 * strip's segment and turn shape the ring the vehicles lay their marks in, the lifetime, fade,
 * rubber's look, opacity, thickness and surface angle are read by the marks' frame alone; while it
 * is off no mark is laid nor drawn and no row of the family changes an image.
 * The vehicles' sounds' (`vehicleSounds`, the family whole) are the vehicle sounds module's: the
 * levels, the knocks' speeds, the distance and the Doppler are read by the vehicles' voicing alone,
 * after each physics tick; while it is off no vehicle is heard and no row of the family changes a
 * sound.
 * The instruments have no family of their own: the debug settings their views read
 * (`shadowShowStats`, `lightGridHeatmap`, `oitDebug`, `cloudShadowMapDebug`,
 * `translucentLightVolumeDebug`, `worldFieldDebugShowStats`, the atlases' and the surface
 * atlas's and probes' debug rows…) are rows of the families of what they show, whose other rows act
 * whatever the instruments module says — a family is one module's whole or none.
 * The avatar has no family of its own: the arm camera's, the character's and the controllers' settings
 * are `world.controls`' own (`world.controls.arm…`, an avatar's `arm`), no world settings' family, and
 * the controls keep them while the module is off.
 * The foliage's (`foliage`) is no module's: its `grassDensityScale` grows a terrain's grass, the
 * terrain module's part `grass`, whatever the foliage module says; its `foliageDensityScale` is
 * read by the copies that scale with it while the foliage module runs, kept as written while it is
 * off.
 * The world streaming's (`worldStreaming`) is no module's: the camera streams a partitioned scene's
 * cells by its rows whatever the world grid module says — the streaming is the engine's, the
 * module the page's control of it —, and its `hlodEnabled`, over which the module's part `hlod` is
 * a switch, still turns the HLOD actors off while the part runs.
 * The sorted translucency's (`orderIndependentTranslucency`) is no module's: its row `oitDebug`
 * asks the debug views' family whatever the sorted translucency module says, as it does while
 * `sortedTranslucentPixels` is off, the image the module off draws; its other rows act through the stage
 * that collects and the sorting's passes alone, none while it is off — `sortedTranslucentPixels` shapes the
 * blend programs only while it runs —; the module is a switch over that setting, not that setting.
 * The reflections' (`reflections`) is no module's: the traced reflections module is a switch over its
 * `reflectionQuality`, and while it is off the look of the light a surface reflects
 * (`reflectionContrast`, `reflectionSpecularScale`), the lobes the lighting resolves and the rows the
 * view probes share are read all the same, as they are at `reflectionQuality: 'off'`, the image
 * the module off draws.
 * The bounce's (`indirectLight`: the view probes, the final gather's method, the probe cache,
 * the reservoirs and the diffuse grid) is no module's: the bounce module is a switch over the
 * `bounce` switch and these settings, and while it is off the rows the reflections share with the
 * view probes (the scene trace's switch, the bias, the longest ray) and the near occlusion
 * the ambient occlusion reads are read all the same. The translucent light volume's light
 * (`translucentBounce`, the family whole) is the bounce module's: the volume, its own probe cache,
 * its trace, filter and format are made by the bounce's code alone, only where the bounce lights the
 * image, and the see-through surfaces read the volume's stand-in where none is made; while it is
 * off none is made and no row of the family changes an image.
 * The shadows' (`shadows`) is no module's: the shadows module is a switch over its `shadowQuality`,
 * and while it is off rows of the family are read all the same — the classic maps' and the project
 * switch of the volumetric translucent shadow (`shadowVirtualEnable`, `translucentObjectShadows`)
 * choose the blend programs' variant, the lights' grid (`clusteredDeferredShading`) lights every
 * local light —, as they are at `shadowQuality: 0`, the image the module off draws.
 * Read by the LLM kit (`WORLD_SETTINGS_SCHEMA`, `module`), never by a page:
 * the CDN bundle holds none of it.
 */
export const MODULE_SETTING_FAMILIES: Readonly<Partial<Record<FamilyName, EngineModuleName>>> = {
  skyQuality: 'sky',
  motionBlur: 'effects',
  depthOfField: 'effects',
  bloom: 'effects',
  pathTracing: 'pathTracing',
  densityVolumeRendering: 'volumes',
  animation: 'deformation',
  ambientOcclusion: 'ambientOcclusion',
  hairStrands: 'hair',
  lightProfile: 'lightProfiles',
  tessellation: 'displacement',
  bakedLightVolume: 'bakedLight',
  cubeCapture: 'cubeCaptures',
  translucentBounce: 'bounce',
  marks: 'marks',
  vehicleSounds: 'vehicleSounds',
}
