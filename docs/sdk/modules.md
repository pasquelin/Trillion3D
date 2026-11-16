# Modules

The engine's whole features are modules, each off until a source switches it on — but a feature a
page used before it was one, on by default (the terrain, the particles, the audio, the
animation, the effects, the benchmark, the guides, the compiler, the volumes, the decals, the
subsurface scattering, the water, the deformation, the ambient occlusion, the hair, the fog, the
light profiles, the light functions) —,
and free while off.
`world.modules` is the page's word on them; it holds over the quality preset's and the scene's,
under the editor's. Internals: [engine/modules.md](../engine/modules.md).

```js
world.modules.set('physics', true) // the same word as world.physics.enabled = true
world.modules.set('sky', { clouds: false }) // on, with a part switched off
world.modules.state('physics') // { enabled: true, by: 'page', parts: {} }
world.modules.clear('physics') // the word back to the scene, the quality and the default
for (const { name, summary, state } of world.modules.list()) console.log(name, state.enabled, summary)
```

| Member | What it does |
| - | - |
| `set(name, value)` | Writes the page's word: `true` (every part at its default), `false`, or an object of parts, each `true`, `false` or its settings. Applied at once; a refused value (`INVALID_MODULE_OPTION`, a part's own refusal) changes nothing. |
| `clear(name)` | Takes the page's word back: a weaker source's word, or the module's default, holds again. |
| `state(name)` | Whether the module runs (`enabled`), who decided (`by`: `'editor'`, `'page'`, `'quality'`, `'scene'`, `'default'`, or `{ requiredBy }`), and each part off (`false`) or its merged fields. |
| `editor.set(name, value)` | Writes the editor's word, the same values as `set`: written by an editor hosting the world, never by a game. It holds over every other source's for the whole project; the page's word stays beneath it. |
| `editor.clear(name)` | Takes the editor's word back: the page's, the quality's or the scene's word, or the default, holds again. |
| `list()` | Every module of the engine, in its order, as a frozen snapshot (`ModuleInfo`): `name`, `summary`, `parts`, `requires`, `enabledByDefault` and its `state` now. What an editor's module manager lists. |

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
each with the modules that ask it; a file it does not list is one any world may ask. A host
serving the engine leaves a file out when every module listed for it is off in EVERY world it
serves and no module that is on requires it (`requires`), and the file's source map (`<file>.map`)
with it. A module off by default (the sky, the stats, the physics, the path tracing, the sampled lighting) is off while no word — the
editor's, the page's, the quality's, the scene's — turns it on. A module ON by default (the
terrain, the particles, the audio, the animation, the effects, the benchmark, the guides, the compiler, the
volumes, the decals, the subsurface scattering, the water, the deformation, the ambient occlusion,
the hair, the fog) is off only where a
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
`singleLayerWater` is on: a page whose worlds hold none, or switch the water off, never asks it. The deformation's family is asked
only by a world whose models deform — a skeleton, morph weights, waves, a soft body, a bank's
track — while its module runs: a page whose worlds switch it off never asks it. The ambient
occlusion's family is asked only by an image whose module runs and whose settings draw it — no
bounce, a lit view —: a page whose worlds switch it off, or whose settings turn it off, never asks
it. A chunk two
modules
share alone lists both, and stays while either may run.

```js
// trillion3d.module.js.modules.json (chunk hashes shortened)
{ "benchmarkWorker.js": ["benchmark"], "cloudNoise.bin": ["sky"], "cloudPattern.bin": ["sky"],
  "compilerHostWorker.js": ["compiler"], "compilerThreadWorker.js": ["compiler"],
  "joltPhysics.wasm": ["physics"], "joltPhysicsThreads.wasm": ["physics"],
  "physicsWorker.js": ["physics"], "trillion3d-audioCode-X.js": ["audio"],
  "trillion3d-compiler.wasm": ["compiler"], "trillion3d-decalCode-X.js": ["decals"],
  "trillion3d-aoCode-X.js": ["ambientOcclusion"],
  "trillion3d-deformationCode-X.js": ["deformation"],
  "trillion3d-effectCode-X.js": ["effects"], "trillion3d-grassCode-X.js": ["terrain"],
  "trillion3d-fogCode-X.js": ["fog"],
  "trillion3d-guideCode-X.js": ["guides"], "trillion3d-hairCode-X.js": ["hair"],
  "trillion3d-hardwareBenchmark-X.js": ["benchmark"],
  "trillion3d-pageCompile-X.js": ["compiler"],
  "trillion3d-panel-X.js": ["stats"], "trillion3d-particleCode-X.js": ["particles"],
  "trillion3d-pathTracingCode-X.js": ["pathTracing"],
  "trillion3d-sampledLightsCode-X.js": ["sampledLights"],
  "trillion3d-session-X.js": ["physics"], "trillion3d-subsurfaceCode-X.js": ["subsurface"],
  "trillion3d-terrainCode-X.js": ["terrain"],
  "trillion3d-transformCode-X.js": ["guides"], "trillion3d-volumesCode-X.js": ["volumes"],
  "trillion3d-waterCode-X.js": ["water"] }
```

A page that turns on a module whose files were left out gets what an absent file gives: its code
family is asked twice, then refused with `FAMILY_LOAD_FAILED` (`T3D-E090`, naming the family) on
`world.diagnostic.error`, and the next ask tries again. What asked for it gets what a family that
does not come gives: a call that awaits it (`terrain.create`, `terrain.grass`,
`world.quality.benchmark()`, `prepareInBrowser`, `listNodesInBrowser`, `ragdoll.refit`,
`ragdoll.fitPart`) rejects with that refusal; `'auto'` with nothing kept for the
adapter draws every group at `max`; a sound plays nothing; the frames that wait for it (an
emitter added to a world, a pass of the effect chain that can draw, a guide every view shows) stay
held; a world's volumes, its decals, its subsurface scattering, its sampled lighting, its water,
its ambient occlusion, its hair strands and its fog volumes are drawn without it — a surface of a
subsurface model lit as a plain one, the lights walked, a water surface shaded by no pass of its
own, no occlusion applied, no strand drawn, the height fog's analytic law alone —, the preparation that waited for it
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
([engine/modules.md](../engine/modules.md), "Files"), and hides a setting whose family acts
through a module that is off: `WORLD_SETTINGS_SCHEMA[name].module` (`trillion3d/llm`).

| Module | What it is | Parts | Default |
| - | - | - | - |
| `sky` | The air, the sun, the sky light, the height fog, the clouds and a backdrop ([Sky module](lights/sky-module.md)). | `atmosphere`, `sun`, `skyLight`, `heightFog`, `clouds`, `backdrop` | off |
| `stats` | The profiler overlay and the report behind it. | `page`, `gpu`, `cpu`, `shadows`, `memory`, `scene`, `why`, `panel` | off |
| `physics` | The simulation of bodies, joints, vehicles, ragdolls and water, in a worker ([PHYSICS.md](../PHYSICS.md)). `world.physics.enabled` is the page's word on it; `createWorld`'s `physics` writes it at creation. Off, nothing is fetched and nothing runs; what was declared stays and is simulated again when it is back on. After a fatal error `enabled` reads false while the module stays on: written `true` again, it starts again. | none | off |
| `terrain` | The height-field landscapes `terrain.create` makes, their levels, painted layers and collision, and the grass `terrain.grass` grows on them ([Terrain](terrain.md)). Off, `terrain.create` and `terrain.grass` are refused (`MODULE_OFF`) and nothing is fetched; every terrain made lets go of all it built and stays in the scene, built again as it was when the module is back on; a saved scene's terrain is kept as read. The part `grass` off refuses `terrain.grass` and lets the grass alone go. | `grass` | on |
| `particles` | The particle emitters `world.particles.add` makes, their pools stepped and drawn on the GPU ([Particles](canvas-camera-and-teardown/particles-emitters-spawning-with-the-worlds-frames.md)). Off, `world.particles.add` still checks its spec and returns a handle, held declared: no pool steps or draws, no frame is asked and nothing is fetched; a handle takes its updates and `alive` reads 0. While the particles module is off, a `burst`, an `advance` or a `restart` is checked and dropped: its start begins the effect from 0. Switched off, every emitter lets go of its particles and of all the GPU held for them; back on, each starts again from its beginning — its warm-up asked —, in the order added. | none | on |
| `audio` | The sounds `object.sound` places, the audio volumes, the world's listener and their mix on the page's one audio context ([Sound](sound.md)). Off, the world plays nothing, as a headless world: nothing is fetched, no context is made and nothing runs at its frames; its sounds, volumes and `world.listener`'s fields stay as written, and a sound asked to play holds its start (`playing` reads true). No call is refused. Switched off, each sound playing is kept as a start where it stands (`playing` stays true), every voice stops and the world lets go of its sound, the page's context closed once what stopped faded out, where no world's sound holds it (a context made again outside a gesture may start suspended until the next one); back on, the scene's sounds are heard as if each entered the world then: what played goes on from where it stood, one asked to play meanwhile starts where it was asked, what had ended stays ended. | none | on |
| `animation` | What a world's step advances of the animation: the mixers' clips, with the graphs and montages they play, and, a part of its own, the playing sequences ([Animation graph](animation-graph.md), [Sequencer](sequencer.md)). Off, the step advances no mixer and moves no sequence, each holding its pose, and no frame waits for the graph's code; switched back on, each goes on from where it stood — no time it did not live is caught up. No call is refused: the clips, mixers and their calls are made at once, and `animation.graph`, `animation.sequence`, `animation.curve` and `camera.cine` name no world, so they fetch their family whatever a world says; a call on a mixer under the scene of a world whose animation is off fetches nothing — that world, switched back on, asks the graph's code for its mixers that play and need it, any other mixer at its next call or update —, a mixer under no world's scene or one that animates at once. A ragdoll's get-up in a world whose animation is off rises as one with no get-up clip. The deformation's animation banks advance whatever it says. The part `cinematics` off holds the sequences alone. | `cinematics` | on |
| `effects` | The passes of the world's effect chain, `world.effects`: the bloom, the depth of field, the motion blur and the outline, each kind a part ([Effect chain](canvas-camera-and-teardown/effect-chain-bloom-and-film-effects.md)). Off, or a part off, a pass of those kinds is a declaration: `effect.*`, `world.effects.add` and a pass's fields are taken and kept in the chain in their place, nothing is drawn, made or fetched, and what the GPU held of them is given back; back on, the chain draws as declared. Its code is fetched only when a pass can draw — its kind on, not idle, its quality not `off`. An editor that keeps its selection outline under a project's "off" writes `world.modules.editor.set('effects', { bloom: false, depthOfField: false, motionBlur: false })`. The post-process materials the chain holds are no part of it. The motion blur's, the depth of field's and the bloom's settings families are its own (`WORLD_SETTINGS_SCHEMA[name].module`). | `bloom`, `depthOfField`, `motionBlur`, `outline` | on |
| `benchmark` | The engine's own measure of the machine — processor tests in a worker, graphics tests on the world's device —, whose result gives each quality group its level under the preset `'auto'` and is kept for the adapter in the page's storage ([Quality](lights/sky-module.md)). On, a world under `'auto'` with nothing kept runs it once, before its first image. Off, the machine is never measured: nothing is fetched, no worker starts, the device is given no work; `'auto'` reads the result kept for the adapter, else draws every group at `max`, and `world.quality.benchmark()` is refused (`MODULE_OFF`). Switched off, a run under way is refused at once and keeps nothing, its worker terminated unless another world of the page waits on the same measure; back on, nothing runs until a run is asked, which measures anew, or joins the measure another world of the page drawing on the same device still waits on. | none | on |
| `guides` | What a host draws over a world's image to work on it: the lines, dots and helpers of `world.guides` ([Guides](canvas-camera-and-teardown/guides-lines-points-and-helpers-over-the-image.md)) and, a part of its own, the transform controls' handles (`controls.transform`, [Transform handles](canvas-camera-and-teardown/picking-moving-and-saving.md#transform-handles)). Off, every guide stays as the page made it and none is drawn — no pass, no target, no pipeline, no code fetched, no frame asked —, `world.raycast` meets none, and what the GPU held of them is given back; back on, they are drawn as they stand then. No call is refused: `world.guides.add`, `lines`, `points`, the handles' calls and `controls.transform` are synchronous declarations, taken as when it runs. The part `transform` off lets each control's body go — its handles off the image and the pointer, a drag under way ended with `dragEnd` — and fetches none, the control still made and set; back on, its handles are built again as the control stands. An editor keeps its viewport's guides with `world.modules.editor.set('guides', true)`. | `transform` | on |
| `pathTracing` | The path tracer: a world's views drawn by tracing the scene's triangles bounce after bounce, the samples added while the view stands still, and its denoiser ([Path tracer](path-tracer-and-its-denoiser.md)). The `pathTracing` setting the page writes (`createWorld`'s `pathTracing`, `world.pathTracing`) is the page's word on it, as `world.modules.set('pathTracing', on)` is. Off, no view is traced and nothing is fetched or made; the other `pathTracing…` settings stay as written. Switched off, every view lets go of its accumulation, targets and tables; back on, it traces from nothing. `world.pathTracing.pathTracing` reads the setting as written, `world.modules.state('pathTracing').enabled` whether the views are traced. Its settings family is its own (`WORLD_SETTINGS_SCHEMA[name].module`). | none | off |
| `compiler` | The model compiler run in the page — the native compiler in WebAssembly, its threads in workers, its GPU steps on a device of its own — behind `prepareInBrowser`, `listNodesInBrowser` and a ragdoll's fit (`ragdoll.refit`, `ragdoll.fitPart`) ([In a browser](../compiler/in-a-browser.md)), its code, about 17.6 MB, fetched by the first of them. A world holds of it only its fits under way; the page keeps the compiler's module once compiled, whatever a world says. Off, a ragdoll's fit on a root under that world's scene is refused (`MODULE_OFF`) before anything is fetched; switched off while a fit's code arrives, its WebAssembly is fetched or its workers run, the fit is refused at once with the same refusal, its run stopped; a fit under no world's scene is not. `prepareInBrowser` and `listNodesInBrowser` name no world, so no world's switch refuses them: a host that leaves the compiler's files out makes both fail with `FAMILY_LOAD_FAILED`. | none | on |
| `volumes` | The heterogeneous volumes a world's session declares — smoke, fire, a medium a sparse volume texture holds —, the shadows they cast and their composition over the image ([Heterogeneous volumes](lights/heterogeneous-volumes-voxel-grids-and-the-volumetric-shadow.md)). Their code is fetched only by an image whose session holds a volume. The word governs a world's own sessions; a measured world opened alone has none and draws them. Off, the volumes stay declared and none is drawn — no pass, no program, no per-view state, no file read, no code fetched —, the lit passes read none of their shadows, and what the GPU held of them is given back; back on, they are drawn as they stand, their file read again. No call is refused: a volume's add, set and remove are synchronous declarations. Their settings family (`heterogeneousVolumeRendering`) is its own (`WORLD_SETTINGS_SCHEMA[name].module`). | none | on |
| `decals` | The decals projected on the opaque surfaces: the meshes that wear `material.deferredDecal` and the decals a world's session declares ([Decals](material-graph/decals.md)). Their code is fetched only by an image whose session's scene holds a decal. Off, every decal stays declared — the meshes, their materials and the session's store as written — and none is laid nor adds its emission: nothing is fetched, no program is made, and what the GPU held of them is given back; back on, they are drawn as they stand then. No call is refused. A decal added after the world's first image is drawn without waiting: the images go on without it while its code is on its way, and draw it from the image after the code arrived. | none | on |
| `subsurface` | The screen-space scattering of the light under skin and the other subsurface-profile surfaces ([Subsurface profile](lights/the-scattering-of-the-light-under-a-surface-subsurface-profi.md)). Its code is fetched only by an image whose surfaces may carry the model while its settings leave the pass on. Off, a material of a subsurface model and its profile are taken as declared and lit as a plain surface — the image `subsurfaceScattering: false` draws —: no pass, no texture, no code fetched, and what the GPU held of it is given back; back on, the next image scatters again, a view at rest included. No call is refused: a material is a synchronous declaration. Its settings (`world.subsurfaceScattering`) are no switch of it: they say how the passes draw, and `subsurfaceColorTransmittanceDistance` sets the thin subsurface model's hue shift whatever it says. | none | on |
| `sampledLights` | The sampled lighting: for every pixel, a few lights among the many that reach it, a shadow ray for each and the result denoised, at a fixed cost however many lights cast shadows — over the surfaces, the nearest translucent layer, the fog, the translucency volume and the hair strands ([Debug views](sampled-lighting-debug-views.md), [Guide filter](sampled-lighting-guide-filter.md)). The `sampledLights` setting the page writes (`createWorld`'s options, `world.sampledLights`) is the page's word on it, as `world.modules.set('sampledLights', on)` is; no quality preset writes it. Off, the lights are walked by the lit passes and nothing is fetched or made; the other `sampledLights…` settings stay as written. Switched off, every view lets go of its histories, targets and samples; back on, the first image lights from nothing. `world.sampledLights.sampledLights` reads the setting as written, `world.modules.state('sampledLights').enabled` whether the views are lit by it. | none | off |
| `deformation` | The skinned, morphed, wave-carried and soft geometry moved on the GPU — a skeleton's pose, morph weights, waves, a compiled model's soft body and the animation banks' tracks ([GPU deformation](gpu-deformation.md)). Its code is fetched only by a world whose models deform. Off, every deformed model is drawn at its rest pose: nothing is fetched, nothing is made, no pass runs; skeletons, morph weights, waves and soft bodies stay as the page writes them — a soft body is simulated all the same, a compiled model's drawn at rest, a page's own drawn as the physics writes its geometry —, and what the GPU held of them is given back; back on, the models are drawn deformed again from the image after their code arrived, the images meanwhile at rest. No call is refused. The animation is another module: its clips advance while the deformation is off, drawn at rest, and while the animation is off the pose a page writes by hand is drawn. The animation's run-time settings (`animationMinScreenSize`, `animationBankInterpolation`, `animationBankTimeScale`) are its own (`WORLD_SETTINGS_SCHEMA[name].module`). | none | on |
| `water` | The single-layer water: the surfaces whose material wires a water output, shaded over the scene seen through them — volume, refraction, sun and reflection ([Single-layer water](lights/single-layer-water.md)). Its code is fetched only by an image whose scene holds a water surface. The module is a switch over the `singleLayerWater` setting, not the setting itself: while it runs, the setting decides as before — a saved scene, `createWorld`'s options, `world.singleLayerWater` or the explorer that writes it off draws no water. Off, a water surface is taken as declared and drawn by no pass of its own — the scene behind seen where it lies —, the front layer and the translucent shadows still draw and cast it, nothing is fetched or made; the other `singleLayerWater…` settings stay as written. Switched off, every view lets go of the water's targets and masks, its programs kept; back on, the first image makes them again. | none | on |
| `ambientOcclusion` | The screen-space ambient occlusion — the disc search, the horizon search and the ray-traced occlusion —, one byte a pixel the lighting multiplies the emission and the sky light's diffuse by ([Ambient occlusion](canvas-camera-and-teardown/ambient-occlusion.md)). Its code is fetched only by an image that may draw it. The module is a switch over its settings (`ambientOcclusion…`, `rayTracedAmbientOcclusion…`), not the settings themselves: while it runs they decide as before — a saved scene, a quality level or the page that turns the occlusion off draws none. Off, no view draws it, the ray-traced occlusion included: nothing is fetched or made, the lighting applies none — the image `ambientOcclusion: false` draws with the ray-traced occlusion off —, and its settings stay as written. Switched off, every view lets go of its occlusion's textures and history; back on, the next image draws it again, the horizon search's history from nothing. Its settings family is its own (`WORLD_SETTINGS_SCHEMA[name].module`). | none | on |
| `hair` | The hair strands: the grooms of a compiled scene drawn strand by strand — their visibility, light, shadows, composition and debug views ([Hair strands: debug views](hair-strands-debug-views.md)). Their code is fetched only by an image of a scene that carries strands. The module is a switch over the `hairStrands` setting, not the setting itself: while it runs, the setting decides as before — a saved scene, `createWorld`'s options or the page that writes it off draws no strand. Off, no strand is drawn, shadowed nor laid and nothing stands in their place — the strands are no stand-in mesh —, their file is not read, nothing is fetched or made, and the `hairStrands…` settings stay as written. Switched off, every view lets go of the strands' groups, targets and samples, and the session of their file; back on, the next image reads their file again and makes them. The strands follow no deformation: with the `deformation` module off they are drawn where the compiler laid them, as with it on. Its settings family is its own (`WORLD_SETTINGS_SCHEMA[name].module`). | none | on |
| `fog` | The volumetric fog and the local fog volumes: the volume of the scene's height fog — lit by the lights, the sky light, the baked light and the sun's light function, the objects of the volume material domain in it — and the fog volumes placed in the scene ([Fog](../engine/fog.md)). Its code is fetched only by an image of a scene whose height fog builds a volume or that holds a local fog volume. The module is a switch over the fog's settings and the scene's fog, not in their place: while it runs, they decide as before — a saved scene, a quality level or the page that sets `volumetricFogQuality` to `off` or `localFogVolumes` off draws no volume nor local volume. Off, no volume is built and no local fog volume is drawn whatever they say: the image is the one `volumetricFogQuality: 'off'` with `localFogVolumes` off draws, nothing is fetched or made, and the settings stay as written. The height fog itself is no part of it: its analytic law, its cubemap and the fog drawn into textures of its own are the scene's fog — the sky's `heightFog` part, a scene's environment —, drawn whatever the module says, so one switch stops one thing. Switched off, every view lets go of its volume, its history, the sun's light function drawn for it and the local volumes' lists, and the light buffer holds no local volume; back on, the next image makes them again from the scene's fog and its fog volumes, which stay declared. Its settings family is no module's: its rows also shape the height fog's law. | none | on |
| `lightProfiles` | The light profiles: the shapes of the lamps' light as IES files measure them (`iesProfile`), kept in one atlas the lit programs read ([Declared lights](lights/declared-lights.md)). Off, every lamp shines as one with no profile — the image a scene that names none draws, its intensity as its record says —: no profile file is asked of the cache, no atlas is made, and the lit programs are those of a scene with no profiled light. Nothing is refused: `iesProfile` stays as written and `loader.lightProfile`, which names no world, reads a file whatever a world says. Switched off, the view lets go of the atlas and the profiles it read; back on, the next image asks the files again and the lamps wear their profiles once read. Its settings family is its own (`WORLD_SETTINGS_SCHEMA[name].module`). | none | on |
| `lightFunctions` | The light functions: the materials a lamp wears to shape and colour its light (`lamp.lightFunction`), drawn into one atlas the lit passes, the fog, the bounce and the translucent layers read ([Light functions](lights/light-functions.md)). The module is a switch over their settings (`lightFunction…`) and beside a view's own switch, not in their place: while it runs they decide as before. Off, every lamp shines as one that wears none — the image a view that draws no light function shows —: no atlas is drawn and no material program asked, and no function is evaluated for the surface cache nor for the fog's sun. Nothing is refused: `lightFunction` and the other fields stay as written. Switched off, the view lets go of the atlas; back on, the next image draws it again. Its settings family is no module's: `lightFunctionFormat` is also the format of the surface cache's shadow masks. | none | on |
