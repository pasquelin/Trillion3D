# How path tracing, volumes, decals, subsurface, sampled lighting, water, deformation and ambient occlusion keep it

Part of [Modules](../modules.md).

The path tracing keeps it so (`modules/pathTracing/world/`, the world's `SlotGate` and its
`createSlotLife`): a render mode of the world's views, off by default. Its one switch is the
module's word: the `pathTracing` setting the page writes (`createWorld`'s `pathTracing`,
`world.pathTracing`, the settings by name) is the page's word on it (`followSettingWord`, at each
change of the setting's value), as `world.modules.set('pathTracing', on)` is, and the editor's word
holds over it. The gate is one record for the world's life, held with its switches and handed by
reference to every session it opens (`EngineContext.pathTracingGate`); the frame reads it alone
(`pathTracingOn`) — a session no world opened, a measurement's, reads its own setting. Read, the
setting is as the page wrote it; whether the views are traced is the module's state. No call is
refused: the `pathTracing…` settings are declarations, kept as written while it is off and read
again at its start. Off, its row of the pass slots wants no image: the `pathTracing` family is never
asked, nothing is made, the views are lit as without it. The stop writes the gate and gives back,
through the open session (`Engine.releasePassSlot`, the row's `PassSlotCode.release`), every view's
accumulation, targets, tables and denoiser and the tracer's own scene trace — destroyed at once,
held back only where an image being encoded may still name them — and lets go of the pipelines its
session's device made of it (a pipeline the device keeps for the engine, `pipelineCache.ts`, is
found made by the next start, never compiled again); every view is drawn again where it held any,
and the life asks an image then. The start writes the gate and asks an image: a view's frame entry
asks the code where it is absent, and the first image after it arrived traces from nothing. A
session's preparation asks the code of a view that wants it and makes nothing of the tracer — the
first image that traces makes a view's state. A session opened while the tracer is off is told so
(`opened`), as the other slot modules' are, and gives back nothing, having made nothing of it. Its
doors: `world/engine.ts` is the core's (the gate; the setting is followed by the world's one
binding, `followSettingWord`), `engine.ts` the renderer's (its row, `PATH_TRACING_SLOT`).

The volumes keep it so (`modules/volumes/`, the world's `SlotGate` and its `createSlotLife`): the
density volumes are declarations of a session's store (`addDensityVolume`, the measured
world's API: no world method makes one), drawn behind a row of the renderer's pass slots
(`VOLUMES_SLOT`, at the `preLight`, `underTransparents` and `overTransparents` points, the hold's
`densityVolumesPlaying` term its code's answer). The module's word governs a world's own
sessions: the gate is one record for the world's life, held with its switches and handed by
reference to every session it opens (`EngineContext.volumesGate`); a session no world opened, a
measured world opened alone, has none and draws them. Off (`drawn` false), a session draws none:
the row wants no image (`volumesWanted`), so their code is never asked, and arrived it makes no
state and reads no file (`heldStateOf`); the lit passes hold no read of their shadows
(`volumeShadowsOn`) and the translucent light volume is not made for them (`drawsVolumes`). No call is
refused: a volume's add, set and remove are synchronous declarations, taken as while it runs, and
nothing of the volumes is made by code a call fetches. The stop gives back at once, through the
open session (`Engine.releasePassSlot`, the row's `PassSlotCode.release`), all their code holds —
each view's state, the scene's part with its uploads, stand-ins and programs, retired with the
image that may still name them — and lets the session's read of their sparse volumes file go
(`SparseVolumesReader.forget`), asking an image where it held some; a session opened after the
stop is told so as it opens (`SlotLife.opened`), its preparation having drawn before the word
reached it; a world being disposed leaves them to its session's close. The start turns the gate on
and asks an image, which draws the volumes as they stand, their file read and their programs
compiled again. A view parked or let go gives back its share (`releaseSlotViews`). Its doors:
`world/engine.ts` is the core's (the gate), `engine.ts` the renderer's (its row and the
read side the renderer's programs bind: the camera's beer map, the shadows' buffer, their shader
text), `file/engine.ts` a session's (the reader of their file).

The decals keep it so (`modules/decals/`, the world's `SlotGate` and its `createSlotLife`): a
decal is a declaration — a mesh that wears `material.deferredDecal`, which the world writes into its
session's store of decals (`session/world/decals.ts`), or one a session declares (`addDecal`) —,
held in the store whatever the module says, and drawn behind a row of the renderer's pass slots
(`DECALS_SLOT`: laid at the `writtenSurfaces` point, their emissions added at `overLitImage` ahead
of a traced image, the hold's `decals` term their code's answer). The gate is one record for the
world's life, held with its switches and handed by reference to every session it opens
(`EngineContext.decalsGate`); a session no world opened has none and draws them. Off (`drawn`
false), no decal is laid nor adds its emission and no program is asked (`drawnDecals`), and the row
wants no image (`decalsWanted`), so their code is never fetched — fetched only by a session whose
scene holds a decal in a lit view while the module runs; once it arrived, the frame's entry asks
the programs of every decal of the scene (`PassSlotCode.ask`). No call is refused: the store's
writes and the decal materials are synchronous declarations, checked as while it runs, and no maker
of the decals awaits code. The stop gives back at once, through the open session
(`Engine.releasePassSlot`, the code's `releaseDecals`), all their code holds — each decal's uniform
and group, the programs and their pipelines, the view's uniform, retired with the image that may
still name them, and each view's record of its last image —, asking an image where it held some; a
session opened after the stop is told so as it opens (`SlotLife.opened`), its preparation having
asked their programs before the word reached it; a world being disposed leaves them to its
session's close. The start turns the gate on and asks an image, which draws the decals as they
stand, their programs compiled again. A saved scene's decals are its meshes and their materials:
read, kept and written back as nodes whatever the module says. Its doors: `world/engine.ts` is the
core's (the gate), `engine.ts` the renderer's (its row), `kit.fixture.ts` the tests' and the shader
texts' (a decal's program).

The subsurface scattering keeps it so (`modules/subsurface/`, the world's `SlotGate` and its
`createSlotLife`): what it governs is the passes that spread the diffuse light of a
subsurface-profile pixel over its neighbours and their debug views, drawn behind a row of the
renderer's pass slots (`SUBSURFACE_SLOT`: the passes at the `beforeSky` point, the debug views at
`overImage`). A material of a subsurface model and its profile are the page's declarations: the
profile holds its row of the table (`lighting/subsurfaceProfile/registry.ts`) and the lights read
the profiles' rows (`litRows.ts`) whatever the module says, so no call is refused. The gate is one
record for the world's life, handed by reference to every session it opens
(`EngineContext.subsurfaceGate`); a session no world opened has none and scatters. Off (`drawn`
false), the row wants no image (`subsurfaceWanted`), so its code is never fetched, and a code that
arrived before draws nothing and turns none of the lit program's switches of the scattering on
(`PassSlotCode.switches`, `slotSwitches`): a pixel of the model is lit as a plain surface — its base
colour multiplied in, its alpha none —, the image the settings' `subsurfaceScattering` off draws,
by the same lit programs. The stop gives back at once, through the open session
(`Engine.releasePassSlot`, the code's `releaseSubsurface`), each view's textures, buffers, profile
table and pixel reading, the debug views' text and the passes' programs with their stand-ins,
retired with the image that may still name them, asking an image where it held some; a view let
go gives back its own share (`PassSlotCode.releaseView`); a session opened after the stop is told
so as it opens (`SlotLife.opened`); a world being disposed leaves them to its session's close. The
start turns the gate on and has the open session draw its views again once
(`Engine.passSlotStarted`, as every slot module's start does: the gate is no revision a view's hold
reads, so a view at rest draws the passes again without the camera moving), their code fetched
where the image wants it. The settings (`subsurfaceScattering`) are no switch of the module: they
say how the passes draw — a scale of 0 leaves them off as the switch does —, the quality presets
write them, and the lighting reads two of them whatever the module says ("Settings families");
the row and the code decide by one rule (`subsurfaceRuns`). Its doors: `world/engine.ts` is the
core's (the gate), `engine.ts` the renderer's (its row), `kit.fixture.ts` the tests' and the shader
texts' (the passes' and debug views' programs, its frame's source).

The sampled lighting keeps it so (`modules/sampledLights/`, the world's `SlotGate` and its
`createSlotLife`): the lighting that draws, for every pixel, a few lights among the many that reach
it, traces a shadow ray for each and denoises the result, over the surfaces, the nearest translucent
layer, the fog's and the translucent light volume's cells and the hair strands, drawn behind a row of the
renderer's pass slots (`SAMPLED_LIGHTS_SLOT`: the lights' power at `lightingHead`, the samples at
`beforeMarking`, the fog's volume at `beforeFog`, the surfaces and the nearest translucent layer at
`litPass`, the debug views at `overImage`), off by default. Its one switch is the module's word: the
`sampledLights` setting the page writes (`createWorld`'s options, `world.sampledLights`, the
settings by name) is the page's word on it (`followSettingWord`), as
`world.modules.set('sampledLights', on)` is, and the editor's word holds over it; no quality level
writes it. The gate is one record for the world's life, handed by reference to every session it
opens (`EngineContext.sampledLightsGate`); the frame reads it alone, through one reader its row and
its code share (`followSampledLights`) — a session no world opened reads its own setting. Off
(`drawn` false), the row wants no image (`sampledLightsWanted`), so its code is never fetched, and
the lit passes walk the lights: the lit contract's sampled cuts are on only once its code lit a
pass (`sampledLightsKey`), so an image never binds a sampled light its code did not leave. No call
is refused: the lights and the `sampledLights…` settings are declarations, kept as written while it
is off and read again at its start. The stop gives back at once, through the open session
(`Engine.releasePassSlot`, the code's `releaseSampledLights`), what it holds of every view — the
lights' power and ranks, both layers' kits, histories and targets, the light it left the nearest
translucent layer (`FrontLayer.releaseLit`), the volumes —, the debug views, the device's kits, the
volumes' programs and the hair strands' draws, retired with the image that may still name them, and
forgets what it left the other owners (`forgetSampled`), so the first image after a start reads
nothing of before the stop; a view let go gives back its own share (`PassSlotCode.releaseView`); a
session opened after the stop is told so as it opens (`SlotLife.opened`); a world being disposed
leaves it to its session's close (`releaseSlotsHeld`). The start turns the gate on and has the open
session draw its views again once (`Engine.passSlotStarted`). What other owners compile of it whatever
the module says — the samples' bindings, layout and words, the texts the shadow maps' marking, the
fog's, the translucent light volume's and the blend's programs read — is the lighting's
(`lighting/lightSampling/`). Its doors: `world/engine.ts` is the core's (the gate), `engine.ts` the
renderer's (its row and its read side: the settings as the frame decides from them, the samples the
shadow maps' marking reads, the fog's volume, and the translucent light volume's cells and the hair
strands' draws its code lends as it loads), `kit.fixture.ts` the tests' and the shader texts' (its
passes' programs, its code as its family loads it).

The water keeps it so (`modules/water/`, the world's `SlotGate` and its `createSlotLife`): the
thin water's passes — its depth among the layers the sun's page marking reads, its copies,
tiles, shading, sun and composite within the transparents — and their own programs, drawn behind a
row of the renderer's pass slots (`WATER_SLOT`: `markedLayers`, `inTransparents`), on by default.
The module is a switch over the setting `thinWater`, not the setting itself: a world that
says nothing draws exactly as before the module, and a saved scene, the page (`createWorld`'s
options, `world.thinWater`), the explorer (`setThinWater`) or the editor that writes
the setting off still turns the water off while the module runs. The gate is one record for the
world's life, handed by reference to every session it opens (`EngineContext.waterGate`); one reader
the row, the code and the reflections' front layer share (`waterRuns`) reads the gate and the
setting as every layer resolves it — the module off, nothing of the water is asked nor drawn; on, or
in a session no world opened, the setting decides. A water surface is the page's declaration — a
material whose graph wires a water output —, so no call is refused. Off (`drawn` false), the row
wants no image (`waterWanted`), so its code is never fetched, and a code that arrived before draws
nothing: a water surface is drawn by no pass of its own, the scene seen where it lies, the image the
switch off drew before the module. What other owners hold of it whatever the module says stays
theirs: the blend program compiles the water's stage and pipelines on the scene's materials (its key
the scene's, not the word's: a turn of the word builds no program again), the front layer draws the
surface and the translucent shadows cast it, both cutting it by the session's exclusion table
(`blendState.waterTable`), which no target of the water holds. The stop gives back at once, through
the open session (`Engine.releasePassSlot`, the code's `releaseWater`), each view's mask of the
sun's field shadow on the water, the water's targets, the mask of the sun projected onto
the water and the separated sun's stand-in, retired with the image that may still name them, asking
an image where it held some — the passes' own programs stay, which the device keeps for its life
whatever drops them (`cachedBuild`), so a start draws with them at once —; a session opened after
the stop is told so as it opens (`SlotLife.opened`); a world being disposed leaves it to its
session's close (`releaseSlotsHeld`). While the module runs, the last water that leaves the world, or
the setting `thinWater` turned off, gives the same back a second later (`followWater`), with no image
asked for it; a water back within the second keeps all. The start turns the gate on and has the open session draw its
views again once (`Engine.passSlotStarted`). The passes' own programs and the blend program's water
pipelines are made where the image wants the water, as one set swapped in (`waterProgramsLanded`,
`compiledOrSwapped`): asked at the session's preparation, its first image waiting for them, and
after it started with no frame held — a world that turns the water on later draws on without it, and
the set's landing draws the view again once. A program the device refused for good leaves the set
never landed: no water is drawn and the subgroup tile list is never started. The front layer's stage
and the suns' projection over the water are swapped in the same way. Its doors: `world/engine.ts` is
the core's (the gate), `engine.ts` the renderer's (its row and its read side: the predicates the
frame decides by, the camera's place against the water, the surface it shaded, the blend program's
water pipelines, the exclusion volumes and their table, the bytes and close of its targets),
`stage/engine.ts` the blend pipelines' (the water's stage of the blend program, built of that
program's parts, which read the lane and the table through `engine.ts`: behind that door it would
close a ring), `kit.fixture.ts` the tests' and the shader texts' (its passes' programs, its code as
its family loads it).

The deformation keeps it so (`modules/deformation/`, the world's gate and its
`createDeformationLife`): the skinned, morphed, wave-carried and soft geometry moved on the GPU, its
stage the `deformation` family ([GPU deformation](../gpu-deformation.md)). What it moves is the page's
declaration — a skeleton and the pose a page or a mixer writes into it, morph weights, waves, a
soft body's source, a bank's track — and no call makes or awaits anything of it, so no call is
refused. The gate is one record for the world's life, handed by reference to every session it
opens (`EngineContext.deformationGate`); a session no world opened has none and deforms. A session
reads it as it is prepared and as a source joins it (`deformationOn`), not at each frame: a
deformation is laid out in the session's float pool — the records, the result blocks behind them,
the rows and spans that name them —, so a turn is followed by the session as it is told
(`Engine.followDeformation`, `followDeformationGate`), between two images. Off, the session's
deformation is made at rest (`remakeDeformation`, `SessionDeformation.still`): every root joins it
with no record, no track and no result, so its rows and its transparent items name none and its
pages are read as they lie, at the rest pose the compiler wrote them in; the stage's pipelines are
not asked ahead (`deformationAhead`), its code is not fetched at the preparation nor as a source
joins, and a world's manifest read starts none of it ahead (`manifestFamilies`). A geometry the host
or the physics rewrites on the processor — a page's own soft body — is drawn as written, which needs
none of it; a compiled model's soft body, whose simulated vertices only the deformation's record
carries to the GPU (`soft/engine.ts`), is drawn at rest, its simulation unchanged. The stop gives
back at once, through the open session, all the stage holds of it (`restDeformation`, the code's):
the compute — its dispatch record, the banks' table and buffers — and the transparent clusters'
rows retired with the image that may still name them, every root's reach back to its rest box and
its shadows staled where it moved, the deformation made at rest and the float pool's tail laid out
again over none — the float-pool blocks' table freed, the placements' records, the transparent
spans and items pointed at their pages' own vertices —, and the code dropped; a session whose code
never arrived holds none of it and is only made at rest. The pool keeps the room its tail took: no
record or result lies there. The start deforms the session's models again: at once where none of
its roots deforms; else the frames draw on at rest while the code and the compute are made — its
fetch held where a page's read waits for it (`trackSwapped`) —, and its deformation is then made
anew over every root it holds, as its preparation makes it, the tail laid out again for it
(`restartDeformation`): the next image deforms. A source that joins at rest while the module runs —
its growth prepared while it was off — makes the session's deformation again the same way. A
session opened while a turn reached none follows the word as it opens (`DeformationLife.opened`);
a world being disposed leaves the rest to its session's close. The animation is another module:
its clips advance on the processor whatever the deformation says and are drawn at rest while it
is off, the banks' clocks advancing by the time scale the deformation last wrote; while the
animation is off, the pose a page writes into a skeleton by hand is drawn deformed. Its doors:
`world/engine.ts` is the core's (the gate and its life), `engine.ts` the renderer's,
`labels/engine.ts` the core's pass table's, `soft/engine.ts` the physics' soft bodies',
`kit.fixture.ts` the tests' and the GPU proofs'.

The ambient occlusion keeps it so (`modules/ambientOcclusion/`, the world's `SlotGate` and its
`createSlotLife`): the screen-space occlusion of the ambient light — the disc search, the horizon
search and the ray-traced occlusion, one byte a pixel the lit passes multiply the emission, the sky
light's diffuse and, where asked, the view probes' light by ([Ambient occlusion](../ambient-occlusion.md))
—, drawn behind the first row of the renderer's pass slots (`AMBIENT_OCCLUSION_SLOT`: the
`occlusion` point, the lighting's texture its to fill, the `occlusion` settling and its metric), on
by default. The module is a switch over the occlusion's settings (`ambientOcclusion…`,
`rayTracedAmbientOcclusion…`), not in their place: a world that says nothing draws exactly as
before the module, and a saved scene, a quality level, the page or the editor that turns the
occlusion off still turns it off while the module runs. The gate is one record for the world's
life, handed by reference to every session it opens (`EngineContext.ambientOcclusionGate`); one
reader the row, the code and the lighting's keep of the scene trace share (`occlusionRuns`) reads
it — off, nothing of it is drawn whatever the settings say, the ray-traced method's included; on, or
in a session no world opened, the settings decide. No call is refused: the settings are
declarations, kept as written while it is off and read again at its start. Off (`drawn` false), the
row wants no image (`occlusionWanted`, its settings unread), so its code is never fetched; a code
that arrived before returns at its head (`drawOff`) — no record of a view kept nor its settings
read, a state a view still held given back — and tells the lighting none
(`setAmbientOcclusion(0, 0)`), its stand-in bound in
place of the texture — the pixel lit as `ambientOcclusion: false` lights it with the ray-traced
occlusion off —, and the surface atlas's
lighting keeps no scene trace for its rays (`rayTracedAoTraced`). What the lighting reads of it
whatever the module says stays the lighting's: the texture's format and its stand-in, its read and
its application in the lit passes (`lighting/deferred/ambientOcclusionWgsl.ts`, `setup.ts`). The
stop gives back at once, through the open session (`Engine.releasePassSlot`, the code's
`releaseOcclusion`), each view's state — its textures, uniforms and bind groups, the horizon
search's history —, its ray-traced method's uniforms, groups and denoiser history, and the hair
strands' sky occlusion its code laid on the view (`releaseHairSkyAo`: their texture at the
occlusion's size, its parameters and group), retired with
the image that may still name them, asking an image where it held some; a view parked or let go
gives back its own share (`PassSlotCode.releaseView`); a session opened after the stop is told so
as it opens (`SlotLife.opened`); a world being disposed leaves it to its session's close. The
programs made once on the session's handle of the device stay with it, as before the module, and
so does the ray-traced method's kit, whose stage the scene trace's held programs keep under the
pass's name. The start turns the gate on and has the open session draw its views again once
(`Engine.passSlotStarted`). Its doors: `world/engine.ts` is the core's (the gate), `engine.ts` the
renderer's (its row and whether an image casts its ray-traced rays), `kit.fixture.ts` the tests'
and the shader texts' (its programs, its frame's state, its code as its family loads it),
`device/kit.fixture.ts` the runtime its tests draw it in.
