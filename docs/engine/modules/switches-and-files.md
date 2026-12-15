# One switch per feature, and the files a host may leave out

Part of [Modules](../modules.md).

**One switch per feature.** A feature's own switch is the page's word on its module, never a
second mechanism beside it. `world.physics.enabled = on` is `world.modules.set('physics', on)`:
the physics module's `start` and `stop` (`PhysicsLife`, `physics/worldPhysics.ts`) are the only
callers of `enable` (`physics/worldPhysicsState.ts`) for a switch, and `createWorld`'s `physics`
writes the page's word at creation. `enabled` reads the simulation itself: false under a stronger
"off" (the editor's), and false after a fatal failure, which ends the session while the module
stays on; switched on again, it starts again. `dispose()` ends the session directly; the module's
stop that follows with the world's modules is harmless. A headless world's physics starts no
session, its module on or off. The path tracer's `pathTracing` setting is the page's word on its
module the same way (`followSettingWord`, `session/world/settingWord.ts`), and so is the sampled
lighting's `sampledLights`; the frame reads the module's word alone. The water module is a switch
over its setting instead (`thinWater`): a saved scene, the page and the explorer turned the
water off by it before the module, and still do while the module runs; so is the ambient occlusion
module over its settings (`ambientOcclusion…`), which a saved scene, a quality level and the page
wrote before the module, the hair module over the strands' `hairStrands`, which a saved scene,
the page and the editor wrote before it, and the fog module over the fog's settings
(`volumetricFogQuality`, `fogSpheres`, `fogEnabled`…) and the scene's fog, which a saved
scene, a quality level and the page wrote before it, and the translucent light volume module over the
volume's `translucentLightVolume`, which a saved scene, a quality level and the page wrote before it, and the
cube captures module over their `cubeCaptures`, which a saved scene and the page wrote before it, and the
sorted translucency module over the project switch `sortedTranslucentPixels`, which a saved scene and the page wrote before it. The light profiles had no switch before
their module: its word is their one switch, over the atlas's settings (`lightProfileAtlas…`). The
planar reflections had none either: its word is their one switch, each mirror's own settings
(`screenPercentage`, `hidden`…) staying the page's words on how it is drawn. The
light patterns module is a switch over their settings (`lightPattern…`, `lightPatternAtlas` among
them) and beside a view's own word (`ViewOverrides.lightPatterns`), never in their place. The
automatic exposure module is a switch over the scene's exposure (`'auto'`) and `exposureMethod`,
which a saved scene, the page and the editor wrote before it, and the displacement module over
the `tessellation` setting and the scene's displaced materials. The rect light pictures had no
switch before their module: its word is their one switch, over the atlas's settings
(`rectLightAtlas…`). The virtual textures had no switch before their module: its word is their
one switch, the memory budgets and the texture filtering's settings staying the page's words on the
pools' room and on how a tile is read. The baked light module is a switch over the
`bakedLightVolume` setting, which a saved scene and the page wrote before it. The foliage module
is a switch over the copies' `foliageDensityScale`, which a quality level and the page wrote before
it, never in its place. The instruments module is a switch over the diagnostic mode
(`world.diagnostic`) and the debug settings, which the page and the editor wrote before it. The
glTF export had no switch before its module: its word is its one switch, and so is the avatar's: a
page's `world.controls.kind` and `possess` say what it drives, the module whether it is driven.
The world grid
module's page control had none either; its part `hlod` is a switch over the `hlodEnabled` setting,
which a saved scene, a quality level and the page wrote before it, and still turn the HLOD actors off
while it runs.

**Files.** A module that is off asks for none of its files, so a host may leave them out — an
editor's export of a project that switched it off, a site whose every world leaves it off (a
module on by default, the terrain, the particles, the audio, the animation, the effects, the
benchmark, the guides, the compiler, the volumes, the decals, the subsurface scattering, the
water, the deformation, the ambient occlusion, the hair, the fog, the translucent light volume, the cube captures, the planar reflections, the light profiles, the light patterns, the automatic exposure, the rect light pictures, the
displacement, the virtual textures, the baked light, the foliage, the instruments, the glTF export, the avatar, the world grid, the sorted translucency, the traced reflections, the light that bounces, the shadows or the vehicles' sounds, is off only where a word switches it off: a site that says nothing of it keeps its files).
`scripts/build/module-files.ts` says which, once, build-side (no bundle holds a byte of it):
`MODULE_FILES` gives each module of `ENGINE_MODULES` the families (`FAMILY_MODULES`), workers
(`WORKERS`) and resources (`RESOURCES`, `build-bundle.ts`) it alone asks, named as those lists
name them. The physics: the `physics` family, `physicsWorker.js`, `joltPhysics.wasm` and
`joltPhysicsThreads.wasm`; the stats: the `statsPanel` family; the sky: the `sky` family, `cloudPattern.bin` and
`cloudNoise.bin`, which only its code reads; the terrain: the `terrain` and `terrainGrass` families; the particles: the
`particles` family; the audio: the `audio` family, its alone — `loader.sound` decodes through
the page's audio, a family no module declares; the vehicles' sounds: none, their voicing riding
with the physics and their loops drawn from no file; the animation: none, as the graph's and the
cinematics' families are fetched by the page's own `animation.graph`, `animation.sequence`,
`animation.curve` and `camera.cine`, which name no world, whatever the module says, and the mixers'
rich update by a mixer no world holds or by the ragdolls' family; the effects: the `effects` family, which a frame asks only when its chain holds
a pass that can draw (`chainMayDraw`: its kind on, not idle, its quality not `off`, read live), and
the post-process materials draw without; the benchmark: the `benchmark` family and
`benchmarkWorker.js`, which that family alone starts; the guides: the `guides` family (the guide
pass, its packer and their pick), asked only for a guide held while the module runs, and the
`transformControls` family, asked only while its part `transform` runs; the path tracing: the
`pathTracing` family, which a frame asks only while the module's word draws a view (its row's
`wanted`); the compiler: the `browserCompiler` family, `compilerHostWorker.js`,
`compilerThreadWorker.js` and `trillion3d-compiler.wasm` (about 17.6 MB), which a world asks only
through a ragdoll's fit, refused while its module is off — `prepareInBrowser` and
`listNodesInBrowser`, which name no world, ask them whatever a world says, the module's whole work,
which a project that switches it off does not ask; the volumes: the `volumes` family, asked only by
an image whose session's store holds a volume its module draws (`volumesWanted`); the decals: the
`decals` family, asked only by an image whose session's scene holds a decal in a lit view while the
module runs (`decalsWanted`), which no frame after the session's preparation waits for; the
subsurface scattering: the `subsurface` family — its passes, their programs and debug views —,
asked only by an image whose module runs, whose surfaces may carry a subsurface model and whose
settings leave the pass on (`subsurfaceWanted`); the sampled lighting: the `sampledLights` family —
its passes, their programs, the views' histories and debug views —, asked only by an image whose
module, or whose session's own setting where no world opened it, lights it (`sampledLightsWanted`);
the water: the `water` family — its passes and their own programs —, asked only by an image whose
scene holds a water surface while its module runs and its `thinWater` is on
(`waterWanted`); the deformation: the `deformation` family — its stage, the
bank pass, their records' encoding and its stop —, asked only by a session whose models deform
while its module runs (`deformationOn`): as it is prepared, as a source joins it, as a world's
manifest is read, and at the module's start; the ambient occlusion: the `ambientOcclusion` family —
its passes, their programs and the views' state, with the sky occlusion of the hair strands its
passes alone draw —, asked only by an image whose module runs and whose settings, bounce and view
draw it (`occlusionWanted`); the hair: the `hair` family — the strands' scene, views, visibility,
lighting, composition, shadow over the surfaces, debug views and their programs —, asked only by
an image of a session whose cache carries strands while its module runs and its `hairStrands` is on
(`hairWanted`), which alone reads the strands' file; the fog: the `fog` family — the volume, its
lights, static and traced terms, voxelisation and sun light pattern, the local volumes' plan,
lists and sky term, and their programs —, asked only by an image of a session whose scene's fog
builds a volume or that holds a fog sphere while its module runs (`fogWanted`); the
translucent light volume: the `translucentLightVolume` family — the volume's GPU work, its injection, filters
and marks' passes, the cascades' placement, the spheres of its debug view, and their programs —,
asked only by an image of a session whose blend programs read the volume while its setting makes it
and its module runs (`translucentLightVolumeWanted`), or by blended layers lit from it as they join
(`translucentLightVolumeAhead`); the cube captures: the `cubeCaptures` family — the captures
made and kept, their schedule, records, targets and programs —, asked only by an image of a session
whose scene holds a capture while their setting makes them and their module runs
(`cubeCapturesWanted`); the planar reflections: the `planarReflections` family — the
mirrored views, their prefilter and composite, their images and programs —, asked only by an image
of a session whose scene holds a planar reflection while their module runs
(`planarReflectionsWanted`); the sorted translucency: the `sortedTranslucency` family — the buffers a
pixel's layers are collected in, their grants, the combination and its programs, the frame's asks —,
asked only by an image of a session whose blend programs collect the layers a pixel sorts while its
module runs (`sortedTranslucencyWanted`); the traced reflections: the `reflections` family — the
trace's kernels, encode, groups and stages, the see-through surfaces drawn by rays —, asked as the
preparation of every session starts while its module runs (`reflectionsAhead`, `REFLECTIONS_SLOT`); the light
that bounces: the `bounce` family — the probes and their pool, the probe cache, the view
probes, the diffuse grid, the resampled gather and the translucent light volume's making —, asked as
the preparation of a session starts while its module runs and its host asks the bounce
(`bounceAhead`, `BOUNCE_SLOT`); the shadows: the `shadows` family — the shadow maps, the classic atlas and
the field shadows, the capsule, contact, first-person, per-object and ray-traced shadows —, asked as the
preparation of a session where a light takes a shadow starts while its module runs
(`shadowsAhead`, `SHADOWS_SLOT`); the light
profiles: none, as the frame fills their atlas inside the renderer and the cache's profile files
are no build's, the IES reader — the `lightProfile` family — fetched by the page's
`loader.lightProfile`, which names no world, whatever the module says; the light patterns: none,
as the frame draws their atlas inside the renderer, whose chunk holds their code; the automatic
exposure: the `autoExposure` family — the measure's programs, setup, texts, pass, buffers and
readback —, asked only by an image whose exposure is measured while its module runs
(`exposureMeasured`); the rect light pictures: none, as the frame draws their atlas inside the
lights' step of the renderer, whose chunk holds their code, the pictures being the page's own images;
the displacement: the `displacement` family — the tessellation's instance, programs, kernels and
patterns' table and the shadow maps' chain over it —, asked only by an image of a session whose
scene holds a displaced surface while its module runs and its `tessellation` setting is on
(`displacementWanted`); the virtual textures: none, as every textured scene's first image streams through the
renderer, whose chunk holds their code, and the cooked levels and tails are the scene's own files;
the baked light: none, as the frame reads the lightmap inside the renderer, whose chunk holds its
code, and the cache's lightmap file is no build's; the foliage: the `modelSurface` family, as a
surface read is refused before it is fetched while the module is off, the copies' data staying the
`modelCopies` family's, no module's; the instruments: the `debugViews` family — the views drawn
over the composed image, their programs, texts, lines and readbacks —, asked only by an image that
asks one of them while the module runs (`debugViewsWanted`); the glTF export: the `gltfExport`
family, as an export of a scene whose world holds the module off is refused before it is fetched;
the avatar: the `avatar` family — the controllers of the character and of a possessed avatar, the arm
camera and the controls' part the family makes —, asked only by controls of the character or an avatar
while the module runs, a session opening while they wait for it loading it with its scene;
the world grid: the `partition` family, as `world.partition()` is refused before it is fetched
while the module is off, the streaming of a partitioned scene being the renderer's own whatever it
says.
A file is declared only when a world whose module is off never asks
for it, and a test says so (the physics' `physicsModule.test.ts` and the installed package's
browser proof, the stats' `startStats.test.ts`, the sky's `cloudTextureFiles.test.ts`, the
terrain's `terrainModuleSwitch.test.ts`, the particles' `particlesModule.test.ts`, the audio's
`audioModule.test.ts`, the animation's `animationModule.test.ts`, the effects'
`effectsModule.test.ts`, the benchmark's `benchmarkModule.test.ts` and `benchmarkWorld.test.ts`,
the guides' `guidesModule.test.ts`, the path tracing's `pathTracingModule.test.ts`, the compiler's `compilerModule.test.ts`, the volumes' `volumesModule.test.ts` and
`volumesArrival.test.ts`, the decals' `decalsModule.test.ts` and `decalsArrival.test.ts`, the
subsurface scattering's `subsurfaceArrival.test.ts`, the sampled lighting's
`sampledLightsModule.test.ts` and `sampledLightsArrival.test.ts`, the water's `waterModule.test.ts`
and `waterArrival.test.ts`, the deformation's `deformationModule.test.ts` and
`deformationTurn.test.ts`, the ambient occlusion's `ambientOcclusionModule.test.ts` and
`passSlotArrival.test.ts`, the hair's `hairModule.test.ts` and `hairArrival.test.ts`, the fog's
`fogModule.test.ts` and `fogArrival.test.ts`, the translucent light volume's
`translucentLightVolumeModule.test.ts` and `translucentLightVolumeArrival.test.ts`, the cube captures'
`cubeCapturesModule.test.ts` and `cubeCapturesArrival.test.ts`, the planar reflections'
`planarReflectionsModule.test.ts` and `planarReflectionsArrival.test.ts`, the sorted translucency's
`sortedTranslucencyModule.test.ts`, the light profiles' `lightProfilesModule.test.ts`, the light patterns' `lightPatternsModule.test.ts`, the automatic exposure's `autoExposureModule.test.ts`, the rect light pictures' `rectLightPicturesModule.test.ts`, the displacement's
`displacementModule.test.ts` and `displacementArrival.test.ts`, the virtual textures'
`virtualTexturesModule.test.ts`, `virtualTexturesSeat.test.ts` and `virtualTexturesSession.test.ts`,
the baked light's `bakedLightModule.test.ts`, the foliage's `foliageModule.test.ts`, the instruments' `instrumentsModule.test.ts` and
`debugViewsArrival.test.ts`, the glTF export's `gltfExportModule.test.ts`, the avatar's
`avatarModuleOff.test.ts` and `avatarModuleStop.test.ts`, the world grid's
`worldGridModule.test.ts` and `worldGridHlod.test.ts`, the traced reflections'
`reflectionsModule.test.ts`, the light that bounces' `bounceModule.test.ts`);
the ragdolls' families
are not the physics', as `model.ragdoll()`, `ragdoll.catalogue()` and the ragdoll tools fetch them whether it runs or not,
the material graph's compiler is the `materialGraph` family, no module's — a session fetches it as
its scene first holds a graph, whatever module draws the graph, and a page whose scene holds none
never does ([Outputs and compile](../material-graph/outputs-and-compile.md)) —,
and the core holds of the sky only what a world reads at once (the sky's group of
`scripts/build/not-in-core-modules.ts`). A module without a row, or a
family the build
does not list, fails the type check; a worker or a resource it does not list, or a name two modules
declare, fails `module-files.test.ts`. `moduleRoots` names a build's roots from it — always asked:
the page's entry and every family and worker no module declares; each module's: its own — and
`filesOfModules`, over the outputs of an esbuild metafile, lists every file the always-asked roots
do not reach with the modules whose roots reach it: a host leaves a file out when every module
listed for it is off (and required by no module on), and a source map with its file. The file
imports only `node:` modules, the build's lists and product types, so another repository's build
script imports it under Node's type stripping and runs both on its own build. This repository's
build writes the result for its `dist/` (`trillion3d.module.js.modules.json`,
[sdk/modules.md](../../sdk/modules.md)).
