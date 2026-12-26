# Switching a module and the files a host may leave out

Part of [Modules](../modules.md).

```js
world.modules.set('physics', true) // the same word as world.physics.enabled = true
world.modules.set('sky', { clouds: false }) // on, with a part switched off
world.modules.state('physics') // { enabled: true, by: 'page', parts: {} }
world.modules.clear('physics') // the word back to the scene, the quality and the default
for (const { name, summary, state } of world.modules.list())
  console.log(name, state.enabled, summary)
```

| Member                    | What it does                                                                                                                                                                                                                        |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `set(name, value)`        | Writes the page's word: `true` (every part at its default), `false`, or an object of parts, each `true`, `false` or its settings. Applied at once; a refused value (`INVALID_MODULE_OPTION`, a part's own refusal) changes nothing. |
| `clear(name)`             | Takes the page's word back: a weaker source's word, or the module's default, holds again.                                                                                                                                           |
| `state(name)`             | Whether the module runs (`enabled`), who decided (`by`: `'editor'`, `'page'`, `'quality'`, `'scene'`, `'default'`, or `{ requiredBy }`), and each part off (`false`) or its merged fields.                                          |
| `word(name)`              | The page's own word as it wrote it: `false`, `true`, its parts, or `undefined` where it wrote none — never the editor's, the quality's or the scene's. What a tool that writes at the page's priority keeps to give it back.        |
| `editor.set(name, value)` | Writes the editor's word, the same values as `set`: written by an editor hosting the world, never by a game. It holds over every other source's for the whole project; the page's word stays beneath it.                            |
| `editor.clear(name)`      | Takes the editor's word back: the page's, the quality's or the scene's word, or the default, holds again.                                                                                                                           |
| `list()`                  | Every module of the engine, in its order, as a frozen snapshot (`ModuleInfo`): `name`, `summary`, `parts`, `requires`, `enabledByDefault` and its `state` now. What an editor's module manager lists.                               |

A stronger source wins: under the editor's "off", `world.modules.set('physics', true)` (or
`world.physics.enabled = true`) is kept as the page's word, reads off, starts nothing and fetches
nothing; the editor's word cleared, the page's holds again and the simulation starts.

```js
// An editor hosting a game's world: the physics off for the whole project, whatever the game says.
world.modules.editor.set('physics', false)
world.physics.enabled = true // the game's word, kept: still off
world.modules.state('physics') // { enabled: false, by: 'editor', parts: {} }
world.modules.editor.clear('physics') // the game's word holds again: the simulation starts
```

**Files a host may leave out.** A module that is off fetches none of its files. Beside the CDN
module, `dist/trillion3d.module.js.modules.json` lists every file of `dist/` that only modules ask,
each with the modules that ask it, by its path under `dist/`; a file it does not list is one any
world may ask. The workers and the chunks sit beside the module; the WebAssembly modules and the
data files sit where the module tree ships their one copy (`sdk-browser/src/…`), where the bundle
fetches them too. A host serving the bundle itself copies `dist/` whole, keeping every path. A host
serving the engine leaves a file out when every module listed for it is off in EVERY world it
serves and no module that is on requires it (`requires`), and the file's source map (`<file>.map`)
with it. A module off by default (the sky, the stats, the physics, the path tracing, the sampled lighting) is off while no word — the
editor's, the page's, the quality's, the scene's — turns it on. Every other module is on by default and off only where a
word switches it off, world by world: an editor's export of a project that switched it off, a page
that writes
`world.modules.set('terrain', false)` for each world it makes — a site that says nothing of it
keeps its files. The audio's family is the module's alone: `loader.sound` decodes through the
page's audio, a small family no module declares, so a host that left the audio out still decodes
sound files. The animation publishes no file: its graph's and cinematics' families are fetched by
`animation.graph`, `animation.sequence`, `animation.curve` and `camera.cine`, which name no world,
whatever the module says, so a host keeps them. The effects' family is asked only by a world whose chain holds a pass that can draw:
a page whose every world switches the effects off, or draws no pass, never asks it. The guides'
families — the guide pass and its pick, the transform controls' body — are asked only by a world
that holds a guide, or makes a control, while its guides module (and, for the controls, its part
`transform`) runs: a page whose every world switches the guides off never asks them. The path
tracer's family is asked only by a world whose path tracing module draws a view: a page whose worlds
leave it off — every page that writes no `pathTracing` — never asks it. The compiler's
files — its family, its two workers and its WebAssembly, about 17.6 MB — are asked by a ragdoll's
fit only where the world holding its root lets the compiler run, and by `prepareInBrowser` and
`listNodesInBrowser` whatever any world says: a host leaves them out only for a project that
compiles nothing in the page. The volumes' family is asked only by an image whose session's store
holds a volume its module draws: a page whose worlds hold none, or switch the volumes off, never asks
it. The decals' family is asked only by an image whose session's scene holds a decal while its decals
module runs: a page whose worlds hold none, or switch the decals off, never asks it. The subsurface
scattering's family is asked only by an image whose surfaces may carry a subsurface model while its
module runs and its settings leave the pass on: a page whose worlds hold none, or switch it off,
never asks it. The sampled lighting's family is asked only by an image its module lights: a page
whose worlds leave it off — every page that writes no `sampledLights` — never asks it. The water's
family is asked only by an image whose scene holds a water surface while its module runs and its
`thinWater` is on: a page whose worlds hold none, or switch the water off, never asks it. The deformation's family is asked
only by a world whose models deform — a skeleton, morph weights, waves, a soft body, a bank's
track — while its module runs: a page whose worlds switch it off never asks it. The ambient
occlusion's family is asked only by an image whose module runs and whose settings draw it — no
bounce, a lit view —: a page whose worlds switch it off, or whose settings turn it off, never asks
it. The world grid's family is asked only by `world.partition()` while its module runs: a page
whose worlds never ask their partition, or switch it off, never asks it. The bounce's family is
asked only by a session whose module runs and whose host asks the bounce, as its preparation
starts (the reservoirs gather none without the bounce): a page whose worlds switch it off, or that switches
the bounce off, never asks it. The shadows' family is asked only by a session whose module runs, whose
`shadowQuality` is above 0 and whose view draws the lit image, as its preparation starts: a page
whose worlds switch them off, or whose lights take no shadow, never asks it. The avatar's family is asked
only by controls of the character or an avatar while its module runs: a page whose worlds drive
neither, or switch it off, never asks it. The sky's family and its two cloud tables are asked only by a world whose sky runs with a part its code draws (a sky light, clouds, a backdrop). The families of the stats' panel,
the physics, the terrain (and its grass), the particles and the benchmark are asked only while their module runs. The loading indicator's family is no module's: every world on a canvas of a document asks it while a person waits on that canvas, unless its page writes `loadingIndicator: false` ([Create a world](../create-a-world/preparing-and-waiting.md#what-a-person-waits-for)), so a host keeps it. The water sight's family (`waterSight`, whether a view shows a world's water move) is no module's either: a world asks it at its first frame whose water moves, by waves under a sheet of any material or by a thin water's ripples, so a host keeps it, even where every world switches the `water` module off. The hair
strands' family is asked only by an image of a scene that carries strands while its module runs and `hairStrands` is on. The
fog's family is asked only by an image of a scene whose height fog builds a volume or that holds a fog sphere. The translucent light volume's family
is asked only by an image whose blended surfaces are lit from it, or by blended layers lit from it as they join. The cube captures'
family is asked only by an image of a scene that holds a capture, the planar reflections' only by an image of a scene that holds
a planar reflection, the sorted translucency's only by an image whose programs collect the layers, the automatic exposure's only by an
image whose exposure is measured, the displacement's only by an image of a scene that holds a displaced surface while `tessellation` is on, and the
instruments' only by an image that asks a debug view. The traced reflections' family is asked as every session's preparation
starts while its module runs. The foliage's family is asked by the first `model.surface()`, and the glTF export's by the
first export. The light profiles, the light patterns, the rect light pictures, the virtual textures and the baked light
have no family: their code rides with the renderer, so no file of theirs can be left out. A module behind a row of the
renderer's pass slots, turned on after the first image, draws as with it off until its code arrived. A chunk two
modules
share alone lists both, and stays while either may run.

```js
// trillion3d.module.js.modules.json (chunk hashes shortened)
{ "benchmarkWorker.js": ["benchmark"],
  "sdk-browser/src/modules/sky/clouds/cloudNoise.bin": ["sky"],
  "sdk-browser/src/modules/sky/clouds/cloudPattern.bin": ["sky"],
  "compilerHostWorker.js": ["compiler"], "compilerThreadWorker.js": ["compiler"],
  "sdk-browser/src/physics/joltPhysics.wasm": ["physics"],
  "sdk-browser/src/physics/joltPhysicsThreads.wasm": ["physics"],
  "physicsWorker.js": ["physics"], "trillion3d-audioCode-X.js": ["audio"],
  "sdk-browser/src/compiler/trillion3d-compiler.wasm": ["compiler"],
  "trillion3d-decalCode-X.js": ["decals"],
  "trillion3d-markCode-X.js": ["marks"],
  "trillion3d-aoCode-X.js": ["ambientOcclusion"],
  "trillion3d-autoExposureCode-X.js": ["autoExposure"],
  "trillion3d-bounceCode-X.js": ["bounce"],
  "trillion3d-debugViewsCode-X.js": ["instruments"],
  "trillion3d-deformationCode-X.js": ["deformation"],
  "trillion3d-displacementCode-X.js": ["displacement"],
  "trillion3d-effectCode-X.js": ["effects"], "trillion3d-grassCode-X.js": ["terrain"],
  "trillion3d-export-X.js": ["gltfExport"],
  "trillion3d-fogCode-X.js": ["fog"],
  "trillion3d-guideCode-X.js": ["guides"], "trillion3d-hairCode-X.js": ["hair"],
  "trillion3d-hardwareBenchmark-X.js": ["benchmark"],
  "trillion3d-pageCompile-X.js": ["compiler"],
  "trillion3d-partitionCode-X.js": ["worldGrid"],
  "trillion3d-panel-X.js": ["stats"], "trillion3d-particleCode-X.js": ["particles"],
  "trillion3d-pathTracingCode-X.js": ["pathTracing"], "trillion3d-avatarCode-X.js": ["avatar"],
  "trillion3d-planarReflectionsCode-X.js": ["planarReflections"],
  "trillion3d-cubeCapturesCode-X.js": ["cubeCaptures"],
  "trillion3d-reflectionsCode-X.js": ["reflections"],
  "trillion3d-sampledLightsCode-X.js": ["sampledLights"],
  "trillion3d-session-X.js": ["physics"],
  "trillion3d-shadowsCode-X.js": ["shadows"],
  "trillion3d-skyCode-X.js": ["sky"],
  "trillion3d-sortedTranslucencyCode-X.js": ["sortedTranslucency"],
  "trillion3d-subsurfaceCode-X.js": ["subsurface"],
  "trillion3d-surfaceCode-X.js": ["foliage"],
  "trillion3d-terrainCode-X.js": ["terrain"],
  "trillion3d-transformCode-X.js": ["guides"],
  "trillion3d-translucentLightVolumeCode-X.js": ["translucentLightVolume"],
  "trillion3d-volumesCode-X.js": ["volumes"],
  "trillion3d-waterCode-X.js": ["water"] }
```

A page that turns on a module whose files were left out gets what an absent file gives: its code
family's import fails while its origin answers, is asked once more, and failing again is refused
with `FAMILY_LOAD_FAILED` (`T3D-E090`, naming the family) on `world.diagnostic.error`, and the
next ask tries again. What asked for it gets what a family that
does not come gives: a call that awaits it (`terrain.create`, `terrain.grass`,
`world.quality.benchmark()`, `prepareInBrowser`, `listNodesInBrowser`, `ragdoll.refit`,
`ragdoll.fitPart`) rejects with that refusal; `'auto'` with nothing kept for the
adapter draws every group at `max`; a sound plays nothing; the frames that wait for it (an
emitter added to a world, a pass of the effect chain that can draw, a guide every view shows) stay
held; a world's volumes, its decals, its subsurface scattering, its sampled lighting, its water,
its ambient occlusion, its hair strands, its fog volumes, its translucent light volume and its cube
captures are drawn without it — a surface of a subsurface model lit as a plain one, the lights walked, a water surface
shaded by no pass of its own, no occlusion applied, no strand drawn, the height fog's analytic law
alone, a surface lit from the translucent light volume reading black, no capture read —, the preparation that waited for it
ended by the refusal; a world's deformation turned on keeps its models at rest, and a session
whose models deform fails its opening, as a family its preparation awaits does; a
transform control builds no handles; a module that
cannot start without it fails — the physics' session ends in a fatal failure and `world.physics.enabled`
reads false, the stats' `ready` rejects. A worker or a resource left out fails as a file that does
not answer does: the physics' worker or its WebAssembly fails the session's start; the
benchmark's worker leaves the processor index out of what a run finds (`cpuIndex` `null`); the compiler's workers fail a compilation
(`COMPILER_EXIT`) and its WebAssembly left out refuses it (`COMPILER_EXECUTABLE_MISSING`); a cloud table
left out leaves the clouds undrawn, told by the `cloud-material-failed` diagnostic. An editor
reads the same split for its own build from `scripts/build/module-files.ts`
([engine/modules.md](../../engine/modules.md), "Files"), and hides a setting whose family acts
through a module that is off: `WORLD_SETTINGS_SCHEMA[name].module` (`trillion3d/llm`).

Each module's descriptor (`ModuleDescriptor`, read from the engine's table `ENGINE_MODULES`) also
names the settings it is a switch over (`switches`), each with the value at which the module,
running, draws what it draws while off — an editor shows them beside the module's switch, which
stays the one switch —, and the diagnostic modes whose views its own code draws (`views`). The
switches: `shadows` `shadowQuality: 0`; `reflections` `reflectionQuality: 'off'`; `bounce`
`bounce: false`; `ambientOcclusion` `ambientOcclusion: false` with `rayTracedAmbientOcclusion:
'off'`; `autoExposure` `exposureMethod: 'manual'`; `fog` `volumetricFogQuality: 'off'` with
`fogSpheres: false`; `translucentLightVolume` `translucentLightVolume: false`; `sortedTranslucency`
`sortedTranslucentPixels: false`; `water` `thinWater: false`; `subsurface` `subsurfaceScattering:
false`; `hair` `hairStrands: false`; `displacement` `tessellation: false`; `cubeCaptures`
`cubeCaptures: false`; `volumes` `densityVolumes: false`; `bakedLight`
`bakedLightVolume: false`; `worldGrid` `hlodEnabled: false`, its part `hlod`'s; `pathTracing`
`pathTracing: false` and `sampledLights` `sampledLights: false`, each the page's word on its module.
The other modules name none. The views: the instruments' debug views drawn over the image, each
by its mode — the shadow maps' casters and clipmap in virtual space, the rect lights' and the light
profiles' atlases, the surface atlas's tables and boxes, the world's and the view probes' views,
the reflection's traces, the scene's and the material's views (`INSTRUMENTS_MODULE.views`).
