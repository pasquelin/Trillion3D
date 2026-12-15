# Settings families

Part of [Modules](../modules.md).

**Settings families.** A family of `SETTING_FAMILIES` that acts through one module alone is that
module's in `sdk-core/modules/settingFamilies.ts` (`MODULE_SETTING_FAMILIES`), which no bundle
holds: while the module is off nothing the family holds changes an image or a frame, and an
editor may hide it. The sky's quality settings (`skyQuality`) are the sky's. The volumetric fog's
(`volumetricFog`) are no module's, though most of its rows act through the fog module's passes
alone — the volume's (`volumetricFog…`) and the fog spheres' (`fogSphere…`): a family is
one module's whole or none, and its other rows act whatever the fog module says — the height fog's
analytic law reads `fogEnabled`, `fogReadsAtmosphere`, `fogMatchesVolume`,
`fogOrthoHeightAdjustment` and `fogReadsSkyLight`, the fog drawn into textures of its own
`fogOwnComposite` and `fogScatterInScreenSpace…`, and a session reads
`fogSphereSupport` at its opening, which shapes the text of every program that lays the fog.
The translucent light volume's (`translucentLightVolume`) is no module's either: its row
`translucentLightVolumeMarkVoxels` keys the blend programs' radiance mark stage and its row
`translucentLightVolumeDebug` asks the debug views' family whatever the translucent light volume module
says, as they do while the setting `translucentLightVolume` is off. The motion blur's, the depth of field's and the
bloom's (`motionBlur`, `depthOfField`, `bloom`) are the effects': only the passes of their kind read
them, and what reads them beside the image — the temporal pass's flattened motion, the shadows'
bias and the translucency's split by the depth of field — reads them through the passes that draw.
The path tracer's (`pathTracing`) are the path tracing module's: a world's views read none of them
while it is off. The density volumes' (`densityVolumeRendering`) are the volumes': only
their passes, and the lit passes' read of the shadows they cast, read them.
The Gaussian blur's are no module's: the local exposure blurs by them too. The subsurface
scattering's (`subsurfaceScattering`) are no module's: the lighting reads its transmittance
distance — the thin subsurface model's hue shift — and its sampling channel — the profiles' rows
the lights read — whatever the module says. The sampled lighting's (`sampledLights`) are no
module's either: the subsurface scattering's debug views read its cursor (`sampledLightsDebugCursorX`,
`sampledLightsDebugCursorY`, `lighting/lightSampling/cursor.ts`) whatever the module says; its
switch is the module's word, and the rest only say how its passes draw. The thin water's
(`thinWater`) are no module's either: its two switches read when a session opens
(`thinWaterShadersSupportFieldShadow`, `thinWaterShadersSupportPagedShadowFiltering`)
shape the blend program's water stage — the sun kept apart, its full trace —, which the blend
program compiles on the scene's materials whatever the water module says; the module is a switch
over `thinWater`, not that setting, and the rest say how its passes draw. The animation's
run-time settings (`animation`: `animationMinScreenSize`, `animationBankInterpolation`,
`animationBankTimeScale`) are the deformation's, the family whole: the banks' tracks read the
screen size as they choose a root's state, the bank pass the keys' blend, and the session's
deformation alone writes the time scale into the banks' clocks; while it is off no track is played
nor posed. The tyre marks' (`marks`, the family whole) are the marks module's: the ring's
capacity and a strip's segment and turn shape the ring the vehicles lay their marks in, the marks'
frame alone reads the rest; while it is off no mark is laid nor drawn. The vehicles' sounds'
(`vehicleSounds`, the family whole) are the vehicle sounds module's: only the vehicles' voicing
reads them, after each tick; while it is off no vehicle is heard. The ambient occlusion's
(`ambientOcclusion`, its ray-traced method's settings with it) are the ambient occlusion
module's: only its passes read them, and the lighting's keep of the scene trace for its rays reads them through the module's word; while it is off the lighting applies none.
The hair strands' (`hairStrands`, the family whole) are the hair module's: only the strands' passes
read them, and the passes of other owners over the strands — the shadow maps', the bounce's, the sky
light's trace, the sampled lighting's, the temporal pass's, the ambient occlusion's pass over them —
read the view the strands' code drew, none while the module is off.
The light profiles' (`lightProfile`, the family whole) are the light profiles module's: the
atlas's side, its most profiles and its forced writes are read by the sync that fills it, and its
debug view draws the atlas's figures, none while no atlas is made; while it is off no atlas is made.
The light patterns' (`lightPattern`) are no module's: `lightPatternFormat` is also the format
of the surface atlas's shadow masks, which its lighting makes whatever the light patterns module
says. The exposure's (`exposure`) is no module's: the automatic exposure module is a switch over
its `exposureMethod` and the scene's exposure, and while it is off the manual method's camera, the
bias, the compensation curve, the local exposure and the pre-exposure are read all the same.
The rectangle lights' pictures' (`rectLightAtlas`) is no module's: `sampledLightsTexturedRectLights`
chooses the sampled lighting's sampling program — the one that reads the pictures or the one of
plain rectangles — whatever the rect light pictures module says; the atlas's other settings act
through its atlas alone, none made while it is off.
The tessellation's (`tessellation`, the family whole) is the displacement module's: its switch is
read through the module's word alone (`displacementOn`), its dicing rate, patches per group and
capacities by the instance the code holds and the image's input to it, its shadows' two switches by
the shadow maps' chain, each only while the image tessellates; while it is off no row of it changes
an image.
The texture filtering's (`textureFiltering`) is no module's: the streamed textures' anisotropy writes
the headers every textured program reads its tiles by, and `textureMaxAnisotropy` filters the
textures read whole, whatever the virtual textures module says, which chooses which tiles stream,
never how a tile is read.
The baked light volume's (`bakedLightVolume`, the family whole) are the baked light module's:
its switch, its loading range and its bricks' memory are read by the lightmap's frame step, and the
samples' debug view by the spheres drawn over the lightmap, each only while a lightmap is read;
while it is off none is read nor made, and no row of it changes an image.
The cube captures' (`cubeCapture`, the family whole) are the cube captures
module's: their switch, their cubes' side, supersampling and near plane, the lights' functions in
them and their diffuse light are read by the captures' code alone as it makes them and writes their
records; while it is off no capture is made and no row of it changes an image, and its field
`cubeCaptures` stays the captures' own switch beneath the module's word.
The planar reflections have no family: each mirror's settings are fields of its own object in
the scene's store (`ScenePlanarReflection`), kept declared while their module is off.
The sorted translucency's (`orderIndependentTranslucency`) is no module's: its row `oitDebug` asks
the debug views' family whatever the sorted translucency module says, as it does while
`sortedTranslucentPixels` is off — the image the module off draws —, though its other rows act through the
stage that collects and the sorting's passes alone, none while it is off; the module is a switch over
`sortedTranslucentPixels`, not that setting.
The reflections' (`reflections`) is no module's: the traced reflections module is a switch over its
`reflectionQuality`, and while it is off the look of the light a surface reflects
(`reflectionContrast`, `reflectionSpecularScale`), the lobes the lighting resolves and the rows the
view probes share are read all the same, as at `reflectionQuality: 'off'`, the image the module off
draws.
The bounce's (`indirectLight`: the view probes, the final gather's method, the probe cache, the
reservoirs, the diffuse grid) is no module's: the bounce module is a switch over the `bounce`
switch and these settings, and while it is off the rows the reflections share with the view probes
and the near occlusion the ambient occlusion reads are read all the same. The translucent light volume's light (`translucentBounce`, the family whole) is the bounce module's: the volume, its own
probe cache, its trace, filter and format are made by the bounce's code alone, and the
see-through surfaces read the volume's stand-in where none is made.
The instruments have no family of their own: the debug settings their views read
(`shadowShowStats`, `lightGridHeatmap`, `oitDebug`, `cloudShadowMapDebug`, `translucentLightVolumeDebug`,
`worldFieldDebugShowStats`, the atlases', the surface atlas's and the probes' debug rows…)
are rows of the families of what they show, whose other rows act whatever the instruments say.
The world streaming's (`worldStreaming`) is no module's: the camera streams a partitioned scene's
cells by its rows whatever the world grid module says, and its `hlodEnabled` still turns the
HLOD actors off while the module's part `hlod` runs.
The physical camera's
exposure (`exposureApplyPhysicalCamera`, reading a depth of field's aperture where the chain holds
one, drawn or not) is the exposure's, and the light shafts' own glow (`shaftBloom*`) the sky's. The
LLM kit publishes it as each setting's `module`
(`WORLD_SETTINGS_SCHEMA`).
