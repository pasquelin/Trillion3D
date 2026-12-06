# Modules

A module is a whole feature a scene, a quality preset, the page or the editor switches on or off:
the sky, the stats overlay, the physics, the terrain, the particles, the audio, the animation, the
post effects, the hardware benchmark, the guides, the path tracing, the browser compiler, the
density volumes, the decals, the subsurface scattering, the sampled lighting, the
thin water, the GPU deformation, the ambient occlusion, the hair strands, the fog, the
translucent light volume, the cube captures, the planar reflections, the light profiles, the light patterns, the automatic exposure, the rect light pictures, the
displaced relief, the virtual textures' streaming, the baked light, the foliage, the instruments, the glTF export, the avatar, the world
grid's page control, the sorted translucency, the traced reflections, the light that bounces, the shadows, the vehicles' sounds. Each
engine feature becomes one, the physics first. The page's side is [sdk/modules.md](../sdk/modules.md).

**A descriptor, declared once.** A module is its descriptor (`sdk-core/modules/descriptor.ts`,
`ModuleDescriptor`), in its own folder under `sdk-core/modules/<name>/descriptor.ts`: its `name`,
its `summary` (one sentence, what an editor's list and the API reference show), `enabledByDefault`,
the modules it `requires`, its `parts` (sub-features, each switched alone), the fields it reads
by identity (`data`), the settings it is a switch over (`switches`: each with the value at which
the module, running, draws what it draws while off, typed by the settings families' fields so a renamed
setting or a value it cannot take fails the type check) and the diagnostic modes whose views its
own code draws (`views`, the instruments' debug views). An editor reads both from the table to
show a module's settings beside its switch and to follow its views; neither is a second switch:
the module's word stays the one. `defineModule` freezes it, its switches and views with it, and
refuses (`TypeError`) a blank summary, a part named twice, a module that requires itself and data
in no field of its parts. `session/world/moduleSwitches.test.ts` reads each module's switches
where the engine decides what it draws — its row of the pass slots, or the one reader of its word
with its setting — and proves them there: drawn while it runs, nothing at the switches' off
values, nothing while it is off; `modules/instruments/debugViewsWanted.test.ts` proves the
instruments' views are exactly the modes their row wants.

**The table.** `sdk-core/modules/table.ts` holds `ENGINE_MODULES`, every descriptor in order (sky,
stats, physics, terrain, particles, audio, animation, effects, benchmark, guides, pathTracing, compiler, volumes, decals, marks, subsurface, sampledLights, deformation, water, ambientOcclusion, hair, fog, translucentLightVolume, cubeCaptures, planarReflections, lightProfiles, lightPatterns, autoExposure, rectLightPictures, displacement, virtualTextures, bakedLight, foliage, instruments, gltfExport, avatar, worldGrid, sortedTranslucency, reflections, bounce, shadows, vehicleSounds), and `EngineModuleName`. It is the one list: a world's
manager is built from it, `world.modules.list()` reads it, and so do this page and an editor's
module manager. It imports descriptors only, each held module's through its `engine.ts` door: a
descriptor draws in nothing past the core.

**The manager and its hooks.** `sdk-core/modules/manager.ts` holds one decision per source and runs
what is on. A module starts after the modules it requires, otherwise in the table's order; stops
are the reverse. Each module gives three hooks: `start` (it became enabled: made with its merged
parts), `stop` (it became disabled, or the manager is disposed), `update` (its merged parts changed
while it runs). A module without `update` takes its parts at its start alone — the stats, whose
collector is made for the tabs switched on —: it is stopped and started again on them, so a change
is never dropped. `apply` returns the modules it stopped, started or updated; a world asks its
lights to be written again only when one of them is drawn (the sky, the stats: `DRAWN`). A manager
disposed runs nothing more: a word written after it starts no module, and each reads off.
`word(source, name)` reads one source's decision as written, none where it said nothing: what a
word written over it for a while gives back (the stats' panel, below).
A world builds its manager in `session/world/worldModules.ts`; the hooks reach the
world's parts through a context bound once those parts exist (`bind` for the stats' world,
`bindPhysics` for the physics' life), or made with the manager (the world's terrains,
`WorldTerrains`), or given to it as it is made (the particles' life, `ParticlesLife`, made with the
world's particle set ahead of the modules; the listener's, `AudioLife`, made with the world's
listener ahead of them; the world's animation, `WorldAnimation`, made with the world's parts; the
life of the world's effect chain, `EffectsLife`, made with the world's parts over its chain; the
life of the world's hardware benchmark, `BenchmarkLife`, made with its device; the life of the
world's guides, `GuidesLife`, made with the world's parts over its guide set; the life of the
world's path tracer, the life of its density volumes, the life of its decals, the life of its
subsurface scattering, the life of its sampled lighting, the life of its thin water, the
life of its ambient occlusion, the life of its hair strands, the life of its fog, the life of its
translucent light volume, the life of its cube captures, the life of its planar reflections, the life of its sorted translucency, the life of its traced reflections, the life of its light that bounces, the life of its light profiles, the life of its light patterns, the life of its automatic exposure, the life of its rect light pictures, the life of its displaced relief, the life of its virtual textures' streaming, the life of its baked light and the life of its instruments, each a `SlotLife` made from one table, `SLOT_MODULES` (`session/world/slotModules.ts`: each module's gate at its default, and its row or its follow; the world's gates, `slotGates`, and its slot lives, `worldSlotLivesOf`, made from it, each gate read through `slotGateRuns`) (`createSlotLife`, the one
life of a module behind a row of the pass slots, and of the light profiles, the light
patterns, the rect light pictures, the virtual textures' streaming and the baked light, which have no row: their turn has the open session follow the word,
`Engine.followModule`, through `followTurned`, each the one follow of `frame/slots/moduleFollow.ts`, `followAtlasModule`: on, whether something is worn again; off, the module's own stop, what it retired destroyed at once outside a frame; the settings written, and an image asked, only where the image may change), made with the world's parts over its gate; the life of the world's deformation, `DeformationLife`
(`createDeformationLife`), made with the world's parts over its gate; the life of the world's
partition, `PartitionLife` (`createPartitionLife`), made with the world's parts over the feed its
sessions read; the stop of the world's ragdoll fits, `CompilerLife` (`createCompilerLife`), made
with its modules; the avatar's word on the world's controls, `AvatarLife` (`createAvatarLife`), made with
its modules and bound to its controls once they are made, `bindAvatar`).
The manager applies once as it is made, before any word: a module on by default (the terrain, the
particles, the audio, the animation, the effects, the benchmark, the guides, the compiler, the
volumes, the decals, the subsurface scattering, the water, the deformation, the ambient occlusion,
the hair, the fog, the translucent light volume, the cube captures, the planar reflections, the light profiles, the light patterns, the automatic exposure, the rect light pictures, the displacement, the virtual textures, the baked light, the foliage, the instruments, the glTF export, the avatar, the world grid, the sorted translucency, the traced reflections, the light that bounces, the shadows, the vehicles' sounds) runs from the world's creation, its start building and fetching nothing then, so a word
that switches it off stops it. A stop written while a session opens is honoured as it opens: no
session was open to give back through, and the session's preparation made what the module held
then. The
lives the hooks switch are held together in the context (`Lives`), and a session the world opened
tells each that hears it (`ModuleLife.opened`, from `openedIn` in `worldRuntime.ts` through
`WorldModules.opened`, which walks them): the particles', the effects', the guides', the volumes',
the decals', the subsurface scattering's, the sampled lighting's, the water's, the ambient
occlusion's, the hair strands', the fog's, the translucent light volume's, the cube captures', the planar reflections', the sorted translucency's, the traced reflections', the light that bounces', the light profiles', the light patterns', the automatic exposure's, the rect light pictures', the displaced relief's, the virtual textures', the baked light's and the instruments' give back what that session holds of
their module while it is off — every effect kind off —, through their own release, and do nothing while it runs. The
deformation's is told only after
a turn no session heard: a session reads its word as it is prepared, not at each frame, so the one
the world opens next follows the word as it stands then (`Engine.followDeformation`), a start as a
stop.

**Layered sources.** A module's value is the strongest source's that holds one, `editor > page >
quality > scene`, else its default; per part and per field the strongest word wins
(`mergeModuleParts`). A module another one requires runs, whatever a source says of it.
`state(name)` says whether it runs and who decided (`by`: a source, `'default'`, or
`{ requiredBy }`); `word(name)` gives the page's own word as it wrote it (`false`, `true`, its
parts, or none), whatever the other sources say: what a tool that writes at the page's priority
keeps, to give it back (the stats panel's systems). The editor's word is `world.modules.editor` (`editorWords`), written with
source `'editor'` through the same `write` as the page's: an editor hosting the world switches a
module for its whole project; the page's word stays beneath it and holds again once it is cleared.
The restart after a fatal failure is the page's word alone.

**A module that is off holds nothing.** Its start is the only place its resources are made: the sky
has no lights and no parts off, the stats no collector, the physics no session, no worker, no
WebAssembly and no code fetched, the terrain no component built, the audio no voice, no audio
context and no code fetched, the vehicles' sounds no sound on any vehicle and no knock listened
for, the animation nothing advanced and nothing waited for, the effects no
pass drawn, nothing of theirs on the GPU and no code fetched, the benchmark no run, no worker and
no code fetched, the guides nothing drawn nor picked, no guide pass and no code fetched, the path
tracing no view traced, no accumulation, target, table or pipeline of it and no code fetched, the compiler no fit under way — the page keeps the compiler's module once compiled —, the volumes no pass, program
nor per-view state, no file read and no code fetched, the decals none laid nor added, no program,
no uniform and no code fetched, the subsurface scattering no pass, nothing of it on the GPU and no
code fetched, the sampled lighting no pass, no history, no program and no code fetched, the lights
walked by the lit passes, the water no pass, no target nor mask of its passes and no code
fetched (its passes' programs, once made, kept for a start),
the deformation no record, no result, no pass and no code fetched, every deformed model
drawn at its rest pose, the ambient occlusion no pass, no target, no history and no code fetched, the
lighting applying none, the hair no strand drawn, shadowed nor laid, nothing in their place, their
file unread, nothing of theirs on the GPU and no code fetched, the fog no volume built, no fog sphere drawn — the light buffer holding none —, nothing of theirs on the GPU and no code fetched,
the height fog's analytic law drawn all the same, the translucent light volume no volume made, nothing
of it on the GPU and no code fetched, the surfaces lit from it reading black, the cube captures no
capture made, nothing of them on the GPU and no code fetched, the lighting reading none, the planar reflections no mirrored view drawn nor laid, nothing of them on the GPU and no code fetched, the image a scene holding none draws, the sorted translucency no layer sorted, nothing of it on the GPU and no code fetched, every layer blended in drawing order, the traced reflections no ray traced through the scene, nothing of them on the GPU and no code fetched, the image `reflectionQuality: 'off'` draws — the screen reflections in its place where they run, else the probes' field —, the light that bounces no probe rigged, nothing of it on the GPU and no code fetched, the image `bounce: false` draws, the light profiles no atlas, no profile file
asked and no profile read held, every lamp shining as one with none, the light patterns no atlas
drawn, no program asked and no function evaluated, every lamp shining as one that wears none, the automatic exposure nothing measured, no measure, buffer nor readback held and no code fetched, an automatic exposure held as the manual method holds it, the rect light pictures no atlas made nor drawn and none of its programs asked, every rectangle shining as one that names no picture, the displacement nothing tessellated, no raster holding an instance and no code fetched, the displaced surfaces drawn flat and cast flat, the virtual textures no feedback written, read back nor heard, no tile read nor copied, no warm-up asked and no pool grown, every texture drawn from what its pages hold, the baked light no lightmap read from the cache nor made and none held, every reader of it answering black, the foliage no copy that scales with the density drawn, no surface held nor read and no query at once answered, its code never fetched, the instruments no debug view drawn over the image, nothing copied, kept nor marked for one and no code fetched, the glTF export no export written and its writer never fetched, the avatar no controller of the character nor of an avatar made, the camera standing where it stood, and its code neither fetched nor waited for, the world grid none of the page's sources, grids' ranges nor cells' listeners held, no HLOD cell held, read nor drawn and its code never fetched. What a page declared for it stays
declared (the physics' bodies, joints and settings, the terrains' nodes and what was written into
them, the sounds and what was asked of them,
the density volumes a session's store holds, the decals of the world's meshes and of a session's store, the subsurface materials and their profiles, the lights the sampled lighting would sample and its settings, the water's surfaces and its settings, the ambient occlusion's settings, the grooms of a compiled scene and the strands' settings, the scene's fog, its fog spheres and the fog's settings, the surfaces lit from the translucent light volume and its settings, the scene's cube captures and their settings, the scene's planar reflections, the sorted translucency's settings, the reflections' settings, the lamps' profiles and the atlas's settings, the scene's exposure and the exposure's settings, the rectangles' pictures, the pictures the host registered and the atlas's settings, the displaced materials and the tessellation's settings, the textures the materials wear, the memory budgets and the texture filtering's settings, the cache's lightmap and its settings, the diagnostic mode and the debug settings, the controls' kind, the avatar in hand and the arm camera's settings, the skeletons, morph weights, waves and soft bodies the
deformation moves) and is read again when it starts. The rule, the same for every module:

- A synchronous declaration is accepted while it is off — a field on a node, a scene's data, a
  synchronous add that returns a handle —: checked as when it runs, held declared, and built at its
  start in the order declared; nothing is fetched, heard or allocated for it meanwhile.
- A call that needs its code or its running state — an asynchronous maker whose object fetched
  code makes, a query of what runs — is refused while it is off, before any fetch: `MODULE_OFF`
  (`moduleOff`, `sdk-core/src/contracts/errorCodes.ts`), naming the module, or its part, and the
  `world.modules.set` that switches it on. The physics keeps its own `PHYSICS_OFF`. Every such
  call is refused by one function (`refuseModuleOff`, `session/world/liveModuleState.ts`): the
  terrain's makers, the glTF export, the foliage's surfaces and queries at once, a ragdoll's fit,
  the world grid's calls. A world disposed refuses them for every module (`moduleOfWorldGone`,
  `MODULE_OFF` naming no switch: none turns its modules on again), so nothing is bound to a world
  gone; a scene whose world was disposed names no world (`worldOfScene`), and a call on it answers
  as for a scene of no world. A call that fetches its module's family loads it by one function
  (`loadModuleFamily`), which refuses it before the family is asked and again once it arrived, the
  module switched off or the world disposed meanwhile. A call a page makes at every frame or
  pointer move hands the refusal the module's own word its life writes, read allocation-free, and
  the manager is asked only to word the refusal.
- Its stop releases all it holds in the world — GPU resources, buffers, pools, hooks, clocks,
  workers — and leaves its objects in the scene, declared; its start builds them again, in the same
  order, as if made then. A world that never used it holds nothing of it, on or off: its start
  fetches and allocates nothing.
- A saved scene's data of a module that is off is kept: read without fetching its code, written
  back as read, built at its start.
- One switch, its word (`world.modules`); a feature's existing switch becomes the page's word on
  it (below). A feature that worked before without being switched on is a module on by default, so
  a page that says nothing is unchanged.

The stats keep it so (`modules/stats/startStats.ts`, `startStats`): off by default, the module is the
profiler overlay and the report behind it, each tab's numbers (`page`, `gpu`, `cpu`, `shadows`, `memory`,
`scene`, `why`) and the `panel` a part, each switched alone (`statsParts`). Its start files the world's
frames at once (`fileStats`) and, with the part `panel` on and a parent to mount in, loads the `statsPanel` family
in the background; a page with no panel never downloads it. The module has no `update`: it is stopped and
started again on a change of its parts. Its stop takes off the frame hook, the panel and the CPU step
window, and a panel still loading is not mounted; `ready` settles once the panel is mounted and rejects
when its family failed to load. Without a world or a panel nothing could read what it files, so nothing is filed.
A panel a page opens itself (`startStats(world, options)`: the site's kit, an editor's view) goes
through the switch, so `world.modules.state('stats')` tells what shows: the page's word becomes the
panel's parts, the word before kept (`ModuleManager.word`), and the module's run (`runStats`) is
mounted in the panel's parent with its corner, tab, words and worlds, where the module's own stands
in the canvas' parent (`statsPanels` in `session/world/worldModules.ts`, reached through the world's
parts, `worldPartsOf`). Its `stop` gives the page's word back to the one before — none, off, or the
parts it held: a module the page had switched on stays on and shows its own panel again — unless the
page wrote its own word meanwhile, which holds. The module switched off while the panel shows, by
any source, closes it for good, the word before given back. A panel opened over another takes its
place and the word before the first; a source no world made has no switch, and the panel runs on it
alone.

The physics keeps it so (`physics/worldPhysics.ts`, `PhysicsLife`): off by default, its word is the page's
`world.physics.enabled` (below). Its code is the `physics` family, the physics worker and the two
WebAssembly files (`joltPhysics.wasm`, `joltPhysicsThreads.wasm`), fetched only while it runs. Off, no session,
worker or WebAssembly exists and nothing is fetched; what the page declared stays and is simulated again at the start.
The calls that need the running simulation are refused with the physics' own `PHYSICS_OFF`, not `MODULE_OFF`. A
fatal failure ends the session while the module stays on, and `enabled` reads false until it is written true again.

The terrain keeps it so (`modules/terrain/worldTerrains.ts`, `WorldTerrains`): each terrain and
grass its family makes holds itself among the world's terrains, and forgets itself once disposed.
Off, `terrain.create` and `terrain.grass` are refused, and `terrain.grass` alone while the part
`grass` is off; the stop lets every grass's copies go, then every terrain's components, meshes,
textures, collision, frame steps and budget (`releaseTerrain`), each node staying with its samples
and its writes; the start binds every terrain again — its components loaded, levels and collision
as made then — and grows its grass. A saved scene read while it is off holds each terrain as a
`DeclaredTerrain` (`saved/declared.ts`), checked as a read while it runs checks it and written
back as read; the start fetches the family and builds the terrain in its place, under its parent, before
its next sibling, wearing its pose, its body and its children, and the read's water exclusion
volumes that named it name the terrain. The page's own references to the declared node do not
follow: it is a placeholder until the start, looked up again after it.

The particles keep it so (`modules/particles/emitterSet.ts`, `createParticleSet`): every emitter
`world.particles.add` makes, and every pool of its own the measurement attaches
(`attachParticles`), is declared in the world's particle set, in the order it came. Off, `add`
checks its spec and returns its handle, the pool held declared: no pool among the world's held
pools, no frame hook, no frame asked, the `particles` family never asked, no translucency target
opened; the handle takes its updates and `alive` reads 0. While the particles module is off, a
`burst`, an `advance` or a `restart` is checked and dropped: its start begins the effect from 0.
The stop detaches every pool and gives back, through the open session (`Engine.releaseParticles`),
what the GPU holds of them — the renderer's particles, their pools' states, arenas, pipelines,
sort and counts, every buffer retired with the image that may still name it —, and asks the next
image only where the session held them; a world being disposed leaves them to its session's
close, which drops its held image first. The start attaches the declared pools again in their
order, each restarted as if made then (its warm-up asked, no count of before), so a draw that
ties on the order they came draws as before. While the module runs, the last pool let go keeps
the renderer's particles: a page that plays short effects one after another does not pay their
pipelines again. After the module starts again, an effect a sequence drives by its desired age
(`ageUpdate: 'desiredAge'`) is stepped back to the playhead's age at the sequence's next write:
the track reads the handle's restarts (`ParticleHandle.restarts`) and takes one it did not ask as
a jump.

The audio keeps it so (`modules/audio/listener.ts`, `WorldListener._life`): off is the silence a
headless world always keeps (`ListenerNeeds.silent`), one path for both. Off, the world's sounds,
audio volumes, listener's fields and classes' mixes are held as written; a sound asked to play
holds its start (`playing` reads true, `time` its offset, a seek moves it), one taken out of the
scene drops it as it does while the module runs (`SoundPlayer.left`), and `world.listener.time`
reads where the sound clock stood at the stop (0 before any sound), the next
world's sound going on from there (`AudioNeeds.since`), never back; no family is fetched, no
context made, no frame hooked. No call is
refused: none needs the audio's code or a world's running sound — `loader.sound` decodes for the
page whatever its worlds say, through the page's audio (`api/pageAudioCode.ts`, the `pageAudio`
family, no module's: the page's one context and the decoding on it, which the audio's code reads
too), and `world.listener.trace` asks the physics or what is drawn. The
stop keeps each voice playing declared as its sound's start where it stands, at its fader's level,
the rest of a fade under way with it (`SoundStart.from`, `Fader.rest`), so the start carries the
fade on to its level (`WorldAudio.keepStarts`: one its buffer ran out of, or a fade out stops, is
let end), then stops every voice and disposes the world's sound — its mix, rooms, frame and clock hooks —
and lets go of its hold on the page's one context (`heldPageContext`, `api/pageAudioCode.ts`;
the world's sound holds it, `AudioNeeds.hold`, and `WorldAudio.dispose` lets it go);
an ask on its way leaves the family to arrive unused. The last hold a stop lets go closes the
context once what the stop stopped faded out (`EDGE_END`, the seconds the stop's
`WorldAudio.dispose` gives its hold: closed at once, the fades would never be heard, a click) — unless a world's sound held it
again meanwhile, and after the decodes under way (`decodeSound`), which hold it too —, stops
listening for the gestures that wake it and lets the reverb tails go; the next sound or file
decoded makes a new one. The context is closed by that alone: the stop of the last world's sound
that held it. A world disposed lets go of its hold and leaves the context open, as it always did,
and `loader.sound` makes one when none is open; so a page whose every world's audio is off holds
no `AudioContext` only where the last world's sound to let go of it was stopped, not disposed, and
no file was decoded since. A context made when the audio comes back outside a person's gesture
may start suspended, as the page's first one does, until the next gesture wakes it. The
start walks the world's scene, each sound filed with the world entering it again: one holding a
start — kept by the stop, or asked while off — plays from it, so what played goes on from where
it stood, an `autoplay` sound too; one to autoplay that holds none starts from its beginning;
what had ended stays ended. One rule for every sound, as the animation's clips hold their pose. A
sequence's audio track drives a sound while off as a page does — its plays and seeks held —,
never an error, and a section playing across the stop is heard again where its head stands. A saved scene writes a sound as a plain node, none
of its samples or fields, so it holds no audio data to keep.

The vehicles' sounds keep it so (`modules/vehicleSounds/world/life.ts`, `createVehicleSoundsLife`):
the stop turns the world's vehicle sounds off (`VehicleSoundsStore.on`), which takes every
vehicle's sounds off it at once — their voices stopped by the audio module as any sound taken out
of the scene — and stops listening for its knocks; the loops drawn are kept by the page
(`voicing/buffers.ts`). The start makes nothing: each vehicle is voiced again from its next tick,
its sounds made anew. No call is refused ([engine/vehicle-sounds.md](vehicle-sounds.md)).

The animation keeps it so (`modules/animation/worldAnimation.ts`, `createWorldAnimation`): what it
governs is what a world does — its step and what its frames wait for —, as the clips, mixers,
graphs, sequences and film cameras are the page's, made by calls that name no world. Off, the
world's step advances no mixer and moves no sequence (`advanceAnimation`), each holding its pose;
the clocks of the deformation's animation banks advance all the same. No call is refused:
`animation.createMixer`, `clip`, the track makers, `skeleton`, `twoBoneIK`, `windClip` and an
action's calls are synchronous declarations, and `animation.graph`, `animation.sequence`,
`animation.curve` and `camera.cine` name no world — no world's switch can refuse them, and no
switch of the page's stands beside the worlds' —: they fetch their family as ever. A world's switch
governs the rich update for the mixers of its own scene alone: the ask of a mixer (a layer, a mask,
a fade, a listener, root motion) whose root hangs under the scene of a world whose animation is off
is held by that world (`richUpdate.held`, `holdsRich`) — nothing fetched, no frame waiting —, and
any other mixer's, under no world's scene or under one that animates, fetches at once; no frame of
a world whose module is off waits for it (`waitsForRich`). The world keeps no mixer for it: a held
mixer asks again at its next call or update, wherever it stands then, and the world's start asks
ahead of its first step for the mixers playing under its scene that need it (`askRichUnder`, read
from the playing mixers, held weakly by their roots) — one the page dropped or took out meanwhile
is not asked for. The stop has nothing to release: the mixers and the sequences are the page's,
held where they stand. The start lets them go on from there — no time the world did not live is
caught up —, asks the rich update its playing mixers need, and asks a
frame where a mixer or a sequence still plays; a world that never played one asks nothing. The
part `cinematics` off stops the sequences alone. A ragdoll's get-up in a world whose animation is
off plays no clip and rises as one with none does, and a clip the module stops under it is let go
of once its blend is done (`RagdollSessionLink.animates`): the physics does not require the
animation.

The effects keep it so (`modules/effects/world/`, the world's `EffectsGate` and `EffectsLife`): the
passes of the chain (`world.effects`) are the page's declarations, the module's word decides which
kinds draw, one part a kind — `bloom`, `depthOfField`, `motionBlur`, `outline`. The gate is one
record for the world's life, held with its chain and handed by reference to every session it
opens (`EngineContext.effectsGate`): its hooks write in place each kind its part lets draw, every
kind off while the module is off, and the frame passes a pass of a kind off by as an idle one
(`KindSettings.drawn`: no pass, no target, no program); the chain keeps it in its place, and a
kind on again draws its passes in the chain's order. No call is refused: `effect.*`,
`world.effects.add`, `remove`, `clear` and a pass's fields are synchronous declarations, and the
film camera's hand-over of its lens to a depth of field writes that pass's fields as a page does;
the public API has no asynchronous call that needs the passes' code. A kind turned off is given
back at once through the open session (`Engine.releaseEffects`): in each view, what its kind
made — its images, programs and histories, a load still on its way freed as it lands —, the
chain's pass targets once no kind before tone mapping is left, and the view's chain itself once
the module lets no kind draw; a world being disposed leaves them to its session's close. Its
start fetches and makes nothing: the next image that draws a pass of a kind makes it again, as at
its first. The quality levels' `off` (`bloomQuality`, `depthOfFieldQuality`, `motionBlurQuality`)
are no switch of the module: they are how a kind draws on a machine, as the sky's `cloudsOn`
beside its part `clouds`, and both decide by one rule (`passDraws`, `KIND_SWITCHES`). The
post-process materials the chain holds (`blendables`) are no part of it: each view holds them
apart (`WebgpuGpuState.postMaterials`) and draws them without the passes' code. The world names
the outline's objects one by one whatever the module says, as it does for an idle outline. Its
doors: `world/engine.ts` is the core's (the gate, the life, whether a chain can draw, the bytes the
memory budget reserves for the chain's targets), `engine.ts` the renderer's, `motionBlur/engine.ts`
the temporal pass's (the blur's flattened motion), `depthOfField/engine.ts` the shadows' (its
circle of confusion).

The benchmark keeps it so (`modules/benchmark/benchmarkSource.ts`, `benchmarkLife`): it is on by
default because a page that says nothing measures today — the preset `'auto'` (the default) with no
result kept for the adapter runs the benchmark once the world's first image and its page are shown
(`worldBenchmark`, `whenFirstImageShown`); the compiles asked after that image and the streaming's
fills may still run beside it. The world opens at once with every group at `balanced`, the run ends
within 3 s (`BENCHMARK_MILLISECONDS`), and its levels are drawn as any quality change is, the image
never held for it. Its result is
data, kept in the page's local storage (`trillion3d.hardwareBenchmark`, one record, its version
and adapter with it), else in the page's memory, and read while the module is off. Off, `'auto'`
reads the result kept for the adapter, else draws every group at `max`, the level it holds today
until one is known; the run it would make and `world.quality.benchmark()` — a call of a world —
are refused (`MODULE_OFF`) as they are asked, before the device is waited for and before the
`benchmark` family is fetched: no code, no worker, no work given the device. The life reads the
module's state at each run asked, so its start starts nothing; its stop refuses every run of its
world under way with that refusal at once, wherever the measure stands — the device being
granted, the family on its way, the processor tests running, a graphics round the device already
runs —, and keeps nothing. A run a stop ended is never resumed: the page asks it again, and
measures anew. The measure on a device is one read the worlds of a page drawing on it share
(`SharedRead`, `waitShared`, `runtime/sharedRead.ts`) — a world on another device of the same
adapter joins none, as the measure runs on its first asker's device, which a page may destroy
once that world is gone: it measures on its own device after it, where the page asks it, and
takes what that measure found, measuring nothing, where its `'auto'` asks it —: each world waits on it under its own stop — its module's,
its disposal's —, and the measure runs on a stop of its own, which the last world to leave aborts:
then it fetches no family, starts no worker, its worker is terminated at once, and a graphics
round, which the device cannot recall, is kept for none once it ends; it leaves the table at that
abort, so a run asked after it never joins it, but the measure that run starts waits for it to
end before it empties the device's queue: one measure at a time on an adapter, a stopped one's
round on the device never timed with the next one's work. One world switched off leaves the measure going on
for another that waits on it. A world disposed ends its runs with its own end, as before the
module: its modules' stop, which its disposal runs, leaves them to the world's signal, and a run
asked of a world already disposed is refused with it before the module's state is read.

The guides keep it so (`modules/guides/guideSet.ts`, the world's guide set and its `GuidesGate`;
`guidesLife.ts`, `createGuidesLife`): what a host draws over the image — `world.guides`' lines,
dots and helpers, an arm camera's lag markers — and, the part `transform`, the transform controls'
handles. The gate is held by the world's guide set, which every session it opens draws, and read
live by every reader: off (`drawn` false) the set shows no guide to a view (`visibleInstances`
reads 0, so the frame waits for no family, draws no pass and composes as with no guide), asks no
frame for a change, follows no node, and its revision a view compares stands still; the pass is
not made (`askGuidePass`), a pick meets none (`world.raycast`'s `guideAt`, as with no guide), and
the guides' code is never fetched. While it runs, a set that holds a guide, shown or hidden, has
the code asked ahead and its pass made, no frame waiting for a hidden one, so a guide shown later
is drawn at once; a pick with none shown (`anyGuideShown`) picks none and asks nothing. No call is
refused: `world.guides.add`, `lines`,
`points`, the handles' calls and `controls.transform` are synchronous declarations, checked and
counted against the ceiling as while it runs; no asynchronous maker of the guides names a world.
The stop lets every group's packing go and gives back through the open session
(`Engine.releaseGuides`, `releaseGuidePass`) the guide pass whole — its programs, each packing's
buffers and uniform, each view's depth of the foreground —, retired with the image that may still
name them; a world being disposed leaves it to its session's close. A turn of the word moves the
set's revision and asks a frame where the set holds a guide, so a view held on its image draws it
again, with its guides or without them; a set that holds none asks nothing. The start draws them
as they stand then: the next image that shows one makes the pass again. The part: each transform
control registers its life with the gate of the guides its host draws them as
(`GuidesGate.controls`); the part's stop lets its body go — a drag under way ended with `dragEnd`
(what the page's listener throws is said and gone past, `reportUncaught`), its listeners off the
canvas, its handles' guides taken off and its group emptied — and keeps what the page set; while
the part is off no body is asked nor its family fetched; its start asks one again, built on the
object, mode, space and size the control holds then. The other guides draw on while the part
alone is off.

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
session's close (`releaseSlotsHeld`). The start turns the gate on and has the open session draw its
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
stage the `deformation` family ([GPU deformation](gpu-deformation.md)). What it moves is the page's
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
light's diffuse and, where asked, the view probes' light by ([Ambient occlusion](ambient-occlusion.md))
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

The hair strands keep it so (`modules/hair/`, the world's `SlotGate` and its `createSlotLife`): the
grooms of a compiled scene drawn strand by strand — their visibility, light, shadows, composition
and debug views, drawn behind their row of the renderer's pass slots (`HAIR_SLOT`, below) —, on by
default. The module is a switch over the setting `hairStrands`, not the setting itself: a world
that says nothing draws exactly as before the module, and a saved scene, the page or the editor
that writes the setting off still turns the strands off while the module runs (no quality level
writes it). The
gate is one record for the world's life, handed by reference to every session it opens
(`EngineContext.hairGate`); the one reader the row and the code share (`hairWanted`) reads it — off,
no strand is drawn whatever the setting says; on, or in a session no world opened, the setting
decides. No call is refused: a groom is the compiled scene's (its cache's `hairStrands.bin`, read by
the session's reader, `file/engine.ts`), no page call makes one, and the settings are declarations,
kept as written while it is off and read again at its start. Off (`drawn` false), the row wants no
image, so its code is never fetched and the strands' file is not read; a code that arrived before
draws none — its visibility gives back what a view may still hold and returns, its other points
find no drawn view, its ask asks nothing of the temporal pass's patch of their velocity. Nothing is
drawn in their place: the compiler writes no imprint nor mesh beside the curves, so the image is the
one `hairStrands: false` draws. The stop gives back at once, through the open session
(`Engine.releasePassSlot`, the code's `stopHairStrands`), the scene's groups, every view's
strands — their targets, samples, nodes, sets, scattering table and the sky occlusion the ambient
occlusion laid on them — and the debug views' passes, retired with the image that may still name
them, and lets go of the file the session's reader read (`HairStrandsReader.forget`, the parsed
groups being views into the whole file), a download under way aborted and telling no failure; a
view parked or let go gives back its own share (`PassSlotCode.releaseView`); a session opened after the stop is told so as it opens
(`SlotLife.opened`); a world being disposed leaves it to its session's close. What stays: the
strands' coverage table and the stand-in of their draws, made once on the device as the programs
are. An image that may draw none while the module runs — the setting off — gives back the buffers
alone, the file kept read for the setting's return. The start turns the gate on
and has the open session draw its views again once (`Engine.passSlotStarted`): the next image reads
and verifies the file again and makes the scene from it. The strands follow no deformation: the compiler lays them in
the scene's space, each group placed by the identity, bound to no skeleton, so the deformation
module off — the head they grow on drawn at rest — draws them where it draws them on. What other
owners read of them whatever the module says stays where it is: the hair shading model's text every
lit program carries (`lighting/direct/hairBsdfWgsl.ts`); behind the module's light doors, the words
of their visibility the temporal pass and the shadow maps lay their work by (`visibility/engine.ts`)
and the read side of a drawn view (`view/engine.ts`), whose passes bind none while it is off; and
the ambient occlusion's pass over them (`skyAo/engine.ts`), which finds no drawn view. Its doors:
`world/engine.ts` is the core's (the gate), `engine.ts` the renderer's (its row, its rule and the
lent shadow over the surfaces), the parts' doors as below, `kit.fixture.ts` the tests' and the
shader texts'.

The compiler keeps it so (`compiler/fitGate.ts`, `refuseFitOff`, `compilerForFit` and
`createCompilerLife`): the model compiler run in the page — the `browserCompiler` family, its host
and thread workers, `trillion3d-compiler.wasm` —, fetched by the first `prepareInBrowser`,
`listNodesInBrowser` or ragdoll's fit (`ragdoll.refit`, `ragdoll.fitPart`). A world holds of it
only the stop of its fits under way (`CompilerLife`): the compiled module is the page's, kept by
its address once compiled (`pageCompile.ts`) whatever any world's module says, and each run's
workers are its call's, ended with it; its start makes a new stop and fetches nothing. The one
call that names a world's object is the ragdoll's fit: on a root under the scene of a world whose
module is off (`worldOfScene`), it is refused (`MODULE_OFF`) before the ragdolls' family is asked,
and again as the ragdolls' code and the compiler's arrive; then it runs under a signal of its own
following the world's stop and the page's own signal, both let go as it ends, so the module
switched off while the compiler's WebAssembly is fetched and compiled, or while its workers run,
refuses it at once with a refusal of its own — no host started, or the host told to stop and ended
in the background, past its grace at most —, never told as a cancelled fit; a fit the page stopped
first keeps its own end. A world
disposed stops none: its scene names no world from then on, and a fit under way ends as one under
no world's scene. A root under no world's scene, or under one whose module runs, is fitted.
`prepareInBrowser` and `listNodesInBrowser` name no world: no world's switch refuses them, and no
switch of the page's stands beside the worlds' — a host that left the module's files out, for a
project that switched it off, makes them fail with `FAMILY_LOAD_FAILED`, as a family that does not
come. Its folder stays where the native build writes
its WebAssembly (`sdk-browser/src/compiler/`); its doors: `index.ts` the page's names, `engine.ts`
the fit's gate, its life and the types a fit takes, `kit.fixture.ts` a world of its own modules for tests.

The light profiles keep it so (`modules/lightProfiles/frame.ts`): what they govern is the atlas the
renderer's frame fills before the light buffer goes up — the cache's profile files the lamps name
asked, the atlas made and written, each lamp handed its slice — and the lit programs' ask, which
counts a profiled lamp only while the module runs (`profiledLights`); they draw no pass of their
own, so they have no row of the pass slots and their code rides with the renderer (some five
kilobytes once minified: a family of its own would cost a request and a first image drawn without
them). Their word is one gate per world (`EngineContext.lightProfilesGate`, `lightProfilesOn` its
one reading), turned by a `SlotLife` whose turn has the open session follow it
(`Engine.followModule('lightProfiles')`). Off, every lamp shines as one with no profile, the image a scene
that names none draws — its intensity as its record says, a lamp that takes its profile's
brightness keeping it —: no file asked, no atlas, the lit programs those of a scene with no
profiled lamp, the stand-in bound where a rectangle's picture asks the group. No call is refused:
a lamp's `iesProfile` is a field of its node, held as written, and `loader.lightProfile` names no
world, its IES reader (the `lightProfile` family) fetched by the page whatever a world says. The
stop sets every lamp's slice to none, retires the atlas — destroyed at once outside a frame, where
no encoder names it — and lets go of the profiles read from the cache with the frame's record; a
read under way ends into the record let go. The start draws the views again, the next image asking
the files anew and making the atlas as a session's first does; a session opened while the module
is off is told so and makes nothing. A saved scene's lamps keep their `iesProfile` as a field of their
nodes, read whatever the module says: nothing of the module to keep. Their doors: `engine.ts` the renderer's, `file/engine.ts` a
session's reader of the cache's profile files, `atlas/engine.ts` the atlas's format and figures
the lighting's stand-in and the debug views read — a door of its own, the frame's step binding that
stand-in —, `world/engine.ts` the world's gate, `kit.fixture.ts` the atlas for tests. The read
side every lit program binds stays the lighting's (`lighting/lightProfile/`: the bindings, the
texts, the coordinates, the stand-in), and the atlas's debug view the debug views' row's.

The light patterns keep it so (`modules/lightPatterns/frame.ts`): what they govern is what a
lamp's function material does to its light — the atlas the renderer's frame draws inside the
lights' step, the materials' programs asked at the frame's entry and each lamp handed its entry
before the light buffer goes up, the lamps the surface atlas evaluates apart from the atlas
(`standaloneLightPatterns`) and the sun's function the fog module draws for its volume
(`modules/fog/sunFunction/`, which reads the light patterns through their door). Their pass is
drawn inside the lights' step, the lamps' entries written into the light buffer it uploads next,
and its frames wait for the materials' programs: their code rides with the renderer, no row of the
pass slots (a row would need a point inside that step and its frames swapped, never held — a lot
of its own, for the atlas, its programs and its plan, some seven kilobytes once minified). Their
word is one gate per world (`EngineContext.lightPatternsGate`), read with a view's own word in
one reading (`lightPatternsDrawn`) by the atlas, the lamps apart from it, the fog's sun function
and the surface atlas's figures, and turned by a `SlotLife` whose turn has the open session follow
it (`Engine.followModule('lightPatterns')`). Off, every lamp shines as one that wears none — the image a view
that draws no light pattern shows, every lamp's entry none, the lit programs, the fog, the bounce
and the translucent layers bound to the stand-ins —: no atlas drawn, no program asked, no function
evaluated for the surface atlas nor for the fog's sun, whose texture the fog's next image gives
back. No call is refused: a lamp's `lightPattern` is a field of its node, held as written. The stop
sets every lamp's entry to none where the atlas gave some and gives the atlas back — its texture
and its parameters retired, destroyed at once outside a frame, its plan and programs forgotten —, as
a session's close now does (`releaseLightPatterns`, where nothing gave it back before); the start
draws the views again, the next image asking the programs and drawing the atlas anew. What the lit
programs, the surface atlas and the fog read whatever the module says stays the lighting's
(`lighting/lightPattern/`: the read and its stand-ins, the layout and bindings, the material graph's
slot, its maps and the entries). Their doors: `engine.ts` the renderer's, the surface atlas's and the
fog's, `world/engine.ts` the world's gate.

The rect light pictures keep it so (`modules/rectLightPictures/frame.ts`): what they govern is the
atlas of the pictures the rectangle lights map on their faces — the slots followed with the lights
that name a picture (`sourceTexture`) and the pictures the host registered
(`world.setRectLightTexture`), the atlas packed, made and drawn inside the lights' step, each
rectangle's lanes given its picture's place before the light buffer goes up — and the lit programs'
ask, which counts a pictured rectangle only while the module runs (`picturedRectLights`, the one
reading of the world's gate `EngineContext.rectLightPicturesGate` the frame's step, the resources a
program binds — `rectAtlasResources`, which the light profiles' group and the fog's inputs carry —
and the lit key's `profileless` share). Their passes are drawn inside the lights' step and its
frames wait for their programs: their code rides with the renderer, no row of the pass slots (a
family of its own would hold the lights' step for a request, or draw the first image without them).
Their word is turned by a `SlotLife` whose turn has the open session follow it
(`Engine.followModule('rectLightPictures')`). Off, every rectangle shines as one that names no picture — the
image a scene whose rectangles name none draws —: no atlas made nor drawn, none of its programs
asked, the lit programs those of a scene with no pictured rectangle, the stand-in bound where a
light profile asks the group. No call is refused: a rectangle's `sourceTexture` is a field of its
node, held as written, and a picture registered while the module is off stays registered (the
page's image, no texture made of it). The stop gives every pictured rectangle its lanes' none and
retires the atlas — destroyed at once outside a frame, where no encoder names it — with the slots
the frame held; the start draws the views again, the next image making the atlas anew from the
pictures registered, as a session's first does; a session opened while the module is off is told
so and makes nothing. Their doors: `engine.ts` the renderer's, the light profiles', the fog's and
the atlas's debug view's (the slots' words), `world/engine.ts` the world's gate, `kit.fixture.ts`
the passes' texts for the sweep of every WGSL text. The read side every lit program binds stays the
lighting's (`lighting/rectLightAtlas/`: the bindings, the stand-in, the read's text), with the
pictures the host registers (`images.ts`) and the atlas's debug view, the debug views' row's.

The automatic exposure keeps it so (`modules/autoExposure/`, the world's `SlotGate` and its
`createSlotLife`): the eye's adaptation — the image measured on the GPU each frame, by the histogram
of its log luminance or the basic method's grid, and the exposure the update brings toward what its
mean asks over the world's time ([Exposure and the display
curve](exposure-and-the-display-curve.md)) —, drawn behind a row of the renderer's pass slots
(`AUTO_EXPOSURE_SLOT`) that stands at no point: the renderer's exposure (`encodeExposure`) encodes
the measure its code lends the view's meter as it loads (`meter/engine.ts`: `exposureMeasureOf`,
`exposureMeasureReady`), on by default. The module is a switch over the scene's exposure (`'auto'`)
and `exposureMethod`, not in their place: a world that says nothing measures as before the module,
and a number or the manual method a saved scene, the page or the editor writes still hold the
exposure while it runs. The gate is one record for the world's life, handed by reference to every
session it opens (`EngineContext.autoExposureGate`); one reader the row, the code's asks and the
frame's exposure share (`exposureMeasured`) reads it — off, nothing is measured whatever they say;
on, or in a session no world opened, they decide. No call is refused: the exposure and its settings
are declarations, kept as written while it is off and read again at its start. Off (`drawn` false),
an automatic exposure is held as the manual method holds it (`heldExposureOf`: the camera's
settings, the bias, the compensation curve, the contrast curves' scales), written by the CPU into
the view's exposure buffer as any held exposure is — the image, its pre-exposure and the scale the
composition shows those `exposureMethod: 'manual'` draws, to the word —, the row wants no image, so
its code is never fetched, and no view makes a measure. Its code — the measure's programs, the basic
method's setup, the metering mask's texture, the measure's uniform, histogram and curves' buffers,
the uniform's writer and the readback that brings the exposure to the CPU — asks the measure's
programs at each frame's entry of a view whose exposure is measured (`PassSlotCode.ask`), swapped in
(`compiledOrSwapped`): asked before the session's first image, which waits for them, started after
it with no frame held, the image shown at the exposure the CPU knows over its pre-exposure
(`PreExposure.shown`) until they land; while the code is absent (its round refused or paused), an
automatic exposure is held as the manual method holds it, as while the module is off. The stop gives back at once,
through the open session (`Engine.releasePassSlot`, the code's `release`), each view's measure — its
buffers, its readback's staging buffers, the basic method's image and the mask's texture —, retired
with the image that may still name them, asking an image where it held some; a session opened after
the stop is told so as it opens (`SlotLife.opened`); a world being disposed leaves it to its
session's close. The programs made once on the session's handle of the device stay with it. The
start turns the gate on and has the open session draw its views again once
(`Engine.passSlotStarted`): the next image measures again, adapting from the exposure last held.
What stays outside, the renderer's whatever the module says (`post/exposure/`): the view's meter —
its exposure buffer, its copies into the composition's and the finishing's uniforms, the held
exposure's writes, what the readback last said —, the pre-exposure every lit program and kept
history is written under, the settings' reading, the local exposure's text and the layout. Its
doors: `world/engine.ts` is the core's (the gate), `engine.ts` the renderer's (its row),
`meter/engine.ts` the view's meter's (the measure the code lends), `kit.fixture.ts` the tests' and
the shader texts' (its programs and texts, the meter's test helpers, its code as its family loads
it).

The displaced relief keeps it so (`modules/displacement/`, the world's `SlotGate` and its
`createSlotLife`): the tessellation of the displaced surfaces — a material's displacement map
cutting its triangles into patches and micro-triangles each frame, in the image and in the shadow
maps ([Tessellation of displaced rows](tessellation-of-displaced-rows.md)) —, drawn behind a row of
the renderer's pass slots (`DISPLACEMENT_SLOT`) that stands at no point: the raster's binning and
dicing run the instance a raster holds, which the code's follow keeps (`followTessellation`), and
the shadow maps' render runs the chain over it (`pagedShadowMapTessellation`, through
`shadows/engine.ts`), both lent by the code as it loads (`lent.ts`), on by default. The module is a
switch over the `tessellation` setting and the scene's displaced materials, not in their place: a
world that says nothing tessellates as before the module, and the setting a saved scene, a quality
level, the page or the editor writes still turns the tessellation off while it runs. The gate is
one record for the world's life, handed by reference to every session it opens
(`EngineContext.displacementGate`); one reader reads it (`displacementRuns`, folded into
`displacementOn`: the module runs and the setting is on), which the row's rule
(`displacementWanted`: and the scene holds a displaced surface), the material table's wait for the
displaced shading variants (`tableClasses.ts`) and every reader of the image's tessellation share.
What a frame's entry makes and asks reads whether the image may tessellate (`tessellationDrawable`,
which asks the code too, `tessellationArrived`): the raster's instance, the displaced shading
variants started ahead. What the image draws reads ONE word an image (`tessellationWanted`), written
once at the frame's entry (`followTessellationReady`, `visibility/tessellation/ready.ts`) — the
visibility uniform's word, the cut's judgement and the image's input, the displaced shading
variants, the velocity's program, the shadow maps' chain and their cache's key —, so no two readers
of one image disagree. No call
is refused: the materials and the settings are declarations, kept as written while it is off and
read again at its start. Off (`drawn` false), or while the code is on its way, the image tessellates
nothing: the uniform's word is zero, the displaced clusters are drawn flat by the ordinary raster
and cast flat into the shadow maps, no displaced shading variant nor displaced velocity program is
asked — the image a `tessellation` of `false` draws —, and, off, the row wants no image, so its
code is never fetched. A preparation whose scene holds a displaced surface waits for the code as
for the programs its first image binds; the code's ask makes the raster's instance at the capacity
the settings ask and writes the image's word for a first image whose code arrived after the
preparation's last entry. The word waits for every program the image binds of the tessellation —
the instance's kernels (made once a device, `tessellationPrograms`), the displaced shading variants
of the resident displaced classes, the velocity's displaced program where the stage is drawn —, one
set (`ProgramSet`, `lighting/deferred/programSet.ts`): asked before the session's first image, which
waits for them, so that image tessellates; after it swapped in (`compiledOrSwapped`), no frame held —
a material that starts displacing, the module or the setting turned on —, the word off and the
displaced clusters drawn flat, the velocity's flat program swapped in too, until the whole set
landed, its landing drawing the view again once (`programLanded`). The shadow maps' chain's
programs are none of that set: where a kind of light casts tessellated shadows and the maps hold a
raster context, each entry asks them ahead by their own set (`askTessellationShadows`) — the first
image waits for them, after it they are swapped in —, and a context made later swaps its chain in on
its own, its casters flat meanwhile, the displaced surfaces of the image tessellated all the same. The stop gives back at once, through the open session
(`Engine.releasePassSlot`, the code's `release`), every view's instance — the drawn one's, the main
one's and those drawn beside it, by their share of the visibility group —, retired with the image
that may still name it (`GpuRaster.releaseTessellation`), the shadow maps' chain forgetting the
instance it was bound to, its programs kept; a session opened after the stop is told so as it opens
(`SlotLife.opened`); a session's close gives the instance back with its rasters. The start turns the
gate on and has the open session draw its views again once (`Engine.passSlotStarted`): the next
image tessellates again. What stays outside, the visibility's whatever the module says
(`visibility/tessellation/`): whether an image tessellates and its input (`wanted.ts`, `input.ts`,
`warm.ts`), the capacity's growth the next instance is asked at (`growth.ts`), the uniform's layout
and the records' room (`uniform.ts`), the bindings and the contract the shadow render's parameters
and the graph offsets read, the displaced shading variants and their texts (`prismFrame.ts`,
`prismWgsl.ts`), the rows' flags, the height read and the compiler records' numbers. Its doors:
`world/engine.ts` is the core's (the gate), `engine.ts` the renderer's (its row and rule, whether the
code arrived, the follow it lends), `shadows/engine.ts` the shadow maps' (the chain it lends),
`kit.fixture.ts` the tests' and the shader texts' (the kernels' texts, the patterns' table, the
shadow chain's programs, its code as its family loads it).

The virtual textures keep it so (`modules/virtualTextures/`, the world's `SlotGate` and its
`createSlotLife`): what they govern is the streaming of the textures the materials wear
([Residency](../RESIDENCY.md#virtual-textures)) — each image's feedback of the tiles its pixels
read, written by the scene's programs, reduced and read back as the image leaves
(`createTilePublish`), the requests read from it and the warm-up asks beside it, the passes that
read the tiles named from their cooked levels and copy them into the pools (`createTilePump`), the
pools grown where they run out of places (`followTexturePressure`) and a flush's convergence
(`barrier/`). Every textured program reads the pages whatever the module says — the atlases, the
page tables, the pools and the tails pinned in them, the sampling and its headers, the feedback's
request text and its constants, the seat and the residency every world on the device sits on
(`materials/virtual/`): that read side stays outside, and so does every shader text, a session off
asking the existing programs of a scene that wears no texture. Their passes are encoded inside the
image's leave and the cut's stream, and every textured scene's first image streams through them:
their code rides with the renderer, no row of the pass slots (a family of its own would cost a
request on the path of the first image of nearly every page). Their word is one gate per world
(`EngineContext.virtualTexturesGate`), one reading (`texturesStream`) shared by the scene's
programs' feedback variant (`wantsFeedback`), the image's publish (`feedbackPublished`), the seat's
passes and warm-up asks (`SeatOptions.streams`), the pools' growth, the barrier's convergence and
the settling's wait for the tiles named (`texturesVerifying`); a `SlotLife` turns it and has the
open session follow it (`Engine.followModule('virtualTextures')`). The module is a switch over nothing a page
wrote before it: the memory budgets (`setMemoryBudgets`) and the texture filtering's settings stay
the pages' and the headers' words. Off (`drawn` false), a session streams nothing: its programs are
those of a scene that wears no texture — swapped in at an image's entry once compiled aside, those
in place drawing meanwhile, so no frame is held —, its feedback target given back with them, no
feedback reduced, read back nor heard, no tile read nor copied, no warm-up asked — a warm-up answers
warm, so the HLOD switches, the decals and the light patterns' atlas wait for nothing that will not
come —, no pool grown, and a flush converges nothing. Every texture is drawn from what its pages
hold: its tail, pinned from the preparation, which is the whole texture where it is no larger, and
the tiles already resident, which stay until the page's budget or another world's arrivals take
their places — so a session opened while the module is off draws each texture at its tail, and a
scene that wears no texture draws the same image either way. The pages are the device's: a world
off reads the tiles another world on the same device streams. No call is refused: the textures stay
worn and the settings as written. The stop has the open session's seat let go at once of what it
asked and heard — the list its passes serve, the tiles asked beside it, the copies of the feedback
that came back, what its last pass left pending —, its passes made anew as a seat's first, and asks
an image where a target is to be given back (`rest`, `followVirtualTextures`); the seat's own
feedback buffers and the reduction's programs are made with every seat, a scene with no texture
holding them too, and stay with it. The start has the open session draw its views again once: the
next image's entry asks the programs that write the feedback, and its passes serve what the
feedback names, the pools growing as a session's first. Its doors: `world/engine.ts` is the core's
(the gate), `engine.ts` the renderer's seat's (the publish, the requests and the pump),
`barrier/engine.ts` the flush's (`settlePose`), `hearing/engine.ts` the frame's entry's, the
shading's uniforms' and the settling's (`texturesHearEvery`, `imageFeedbackWord`,
`texturesVerifying`), `session/engine.ts` the readers of the word (`texturesStream`), `follow/engine.ts` the
renderer's engine's follow of a turn (`followVirtualTextures`, which reads the feedback variant),
`kit.fixture.ts` the tests' and the GPU proofs' (the
reduction's texts and stage, the barrier's drain rule).

The baked light keeps it so (`modules/bakedLight/`, the world's `SlotGate` and its
`createSlotLife`): the light the compiler baked into a scene's cache, its baked light volume
([Baked light volume](baked-light-volume.md)) — the file read beside the manifest as the session
opens, its textures made at the first image that asks them and its finest bricks streamed around
the view (`bakedLightVolumeOf`) —, which the lighting's gather of the movable objects' indirect
light, the body shadows' light directions, the fog's static term, the hair strands' static
light and the debug view of its samples read. It draws no pass of its own beside the lighting's —
the gather is drawn inside the deferred lighting's step, the others are their owners' passes —:
its code rides with the renderer, no row of the pass slots (a family of its own would cost the
first image of a baked scene a request, or draw it without the lightmap). The module is a switch
over the `bakedLightVolume` setting, not in its place: a world that says nothing reads its
lightmap as before the module, and the setting a saved scene or the page writes still turns it off
while the module runs. The gate is one record for the world's life, handed by reference to every
session it opens (`EngineContext.bakedLightGate`); one reader reads it (`bakedLightRuns`), which
the session's opening read (`lightmapAtOpen`), the lightmap's frame step and the session's follow
share. Off, the lightmap is neither read from the cache nor made, and every reader of it answers
black, bound to the stand-ins a scene baked with none binds — the image the `bakedLightVolume`
setting off draws —; a scene that carries none draws the same image either way. No call is
refused: the lightmap's settings are declarations, kept as written while it is off. Its turn has
the open session follow the word (`Engine.followModule('bakedLight')`, through `followTurned`): the stop lets
go of the lightmap read — its reader forgotten (`forgettingRead`, the read the hair's and the
volumes' sidecars' readers take too), a read under way aborted, the layers dropped with the
context's record — and retires its textures, view block and streamer with the gather's target and
the samples' spheres' block, destroyed at once outside a frame, where no encoder names them; a
session opened after the stop is told so as it opens (`SlotLife.opened`) and reads nothing, its
opening having read no file. The start draws the views again: the next image that reads the
lightmap asks its file anew (`EngineContext.bakedLightVolumeFile`, `bakedLightVolumeRead`),
drawn without it until it lands, as a scene baked with none, then drawn again with it (the
`bakedLightVolume` cause). No image reads it before the program that reads it — the gather's
pass — is compiled: one set (`lightmapProgramsReady`), asked before the session's first image,
which waits for it, and started after it with no frame held, its landing drawing the view again
once; the body shadows' light directions over it are the shadows' own program, asked by their
passes, which derive them from the sky light until it lands, then from the lightmap, told once —
the lightmap never waits for it, and the body shadows never vanish meanwhile; a read that fails is told (`baked-light-volume-load-failed`) and
asked no more until the next stop. What stays outside, the lighting's whatever the module says
(`lighting/bakedLightVolume/`): the sampling's text every reading program carries, the
textures' layout, bindings and stand-in, and the view block; the gather pass itself stays the
deferred lighting's (`lighting/deferred/volumetricLightPass.ts`). Its doors: `world/engine.ts` is
the core's (the gate), `engine.ts` the renderer's (the frame step, the session's close and follow,
the release of the samples' debug view), `samples/engine.ts` the surfaces' lighting's (that view's
draw, which reads the temporal pass's matrix and so stands behind a door of its own),
`file/engine.ts` a session's (the reader of the cache's file and the read it opens with),
`kit.fixture.ts` the samples' text for the sweep of every WGSL text.

The foliage keeps it so (`modules/foliage/`, a life of its own, `createFoliageLife`): what a page
places foliage with and draws it as — a compiled model's collision surface (`model.surface()`, its
tree and file), the world's queries at once over the surfaces held and the copies of models'
instances (`world.raycastNow`, `world.overlapNow`, the copies' index), what a brush places and
tests its room by, and the copies that scale with the world's foliage density
(`enableDensityScaling`, `foliageDensityScale`). The terrain's
grass is no part of it: it is the terrain module's part `grass`, grown by `grassDensityScale`
whatever the foliage says. Its code is the `modelSurface` family, fetched by the first
`model.surface()`; the copies' data are the `modelCopies` family's, no module's, since every
`object.instances` reads them. The module's word on a world is held by the world's settings, which
the copies that scale with the density find their world by: its life turns it (`turnFoliage`) and
writes those copies again (`densityTurned`, the copies' family's where it arrived), and one reader
reads it (`foliageDrawnIn`), which the copies' rows and the queries' kept copies share
(`densityIn`). Off, those copies are drawn none, as at a density of 0, the setting kept as written
and each copy as declared; copies that scale with none draw whatever it says. A model's surface
read is refused (`MODULE_OFF`) before its code is fetched, as its code arrives and where the stop
cut it short, and the queries at once are refused too (`refuseModuleOff`, over
`world.modules.state('foliage')`), whether it runs read first with no allocation from the world's
modules themselves (`WorldModules.runs`, the manager's `runs`), never from its life's word, which
modules made with no foliage life never turn; a model under no world's scene is read whatever any
world says.
The stop lets go of the surfaces the world's models hold (`releaseSurface`), a read on its way
stopped. The copies' rows are their capacity, as hidden copies keep theirs: the stop gives back the
surfaces, and the rows hold what they held, written none drawn. The start writes the copies again,
drawn at the world's density, and `model.surface()` reads a surface anew. Its doors: `engine.ts`
is the core's (the checks of a ray's and a box's inputs made at the call, and the types),
`world/engine.ts` the module's word and the refusal, `life/engine.ts` its life in a world.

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
never does ([Outputs and compile](material-graph/outputs-and-compile.md)) —,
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
[sdk/modules.md](../sdk/modules.md)).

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

**Doors.** A module is a work border too: code outside reaches it through its doors alone, each
a file of a fixed name at the root of one of the module's folders or of one of their direct
sub-folders. A sub-folder is a part of the module (the physics' `soft/`, `ragdoll/`, `cooked/`,
`session/`…): a part has its own doors, so reading one part moves no other. A door's name deeper
than that is no door. The engine's source reads a module through its `engine.ts` doors alone,
types as values, each name through the narrowest door that holds it (a part's before the root's):
the public face holds every public file of the module, and a program that starts at a scene node
would hold them all through it.

| Door             | What it holds                                                                                                                                     | Who may import it                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`       | The public face: what a page gets (the public indexes re-export it).                                                                              | The packages' public indexes (`sdk-core/src/index.ts`, `sdk-core/src/namedTypes.ts`, `sdk-browser/src/index.ts`), a test or a fixture, and files under `bench/`, `scripts/`, `tests/`; no engine source. |
| `engine.ts`      | What the rest of the engine reads of the module or the part, types included, and nothing more.                                                    | Any file.                                                                                                                                                                                                |
| `kit.fixture.ts` | What tests and tools read beyond those: fixtures, the heavy internals (a session's host, the WebAssembly host), the layouts' words a test writes. | A test or a fixture, and files under `bench/`, `scripts/`, `tests/`; a build generator (`scripts/build/`) for the fixtures it re-exports alone.                                                          |
| `generators.ts`  | What the build's generators read of the module: product values no engine source reads through a door.                                             | Files under `scripts/build/`, their tests included.                                                                                                                                                      |
| `llm.ts`         | The module's face to the LLM kit.                                                                                                                 | Files under `sdk-core/src/llm/`.                                                                                                                                                                         |

`index.ts` and `engine.ts` are light: neither reaches by a static value import, through the
module's files, its code — a file the code families or a worker load on demand, a worker's entry,
a `*Code.ts` file; a type-only import or re-export reaches nothing. Each holds what is read through
it, no more (`check:unused`), and only files the importer's bundle already reaches, so a door moves
no weight: the physics' root `sdk-core/src/physics/engine.ts` holds only the gravity, the water's
density, the world's budget and the layouts' words the physics worker already reads, and the
body's declarations, which stand at the core root until the tree move, have their part's door
(`sdk-core/src/physics/body/engine.ts`). The kit is named as a fixture because it is test code: the
build's `tsconfig*.json`, `knip.production.config.ts`, `check:cycles` and `isTestModule` already
leave `*.fixture.ts` out, so no bundle and no production gate reads it. A build generator writes
product files, which the production gates read: it takes a product value through the module's
`generators.ts` (one at each package's root of the module, re-exporting from its parts), and of a
kit the fixtures alone (`check:module-borders`). `generators.ts` is never bundled, so it need not
be light; an `engine.ts` stands in the core's graph, where a value a generator alone reads would
move a file into the core chunk, so no generator reads one there. The module's code goes
through its code doors: a file `session/host/families.ts` or a worker's entry loads with an
`import()` (or a file beside it), and a `*Code.ts` file — code another family composes, which only a
file the code families load (`api/fieldsCode.ts`) may import statically. Inside, files import each
other directly, never through a door of their own module, which would close a ring through it; a
test inside may test a door. The generated public facade (`packages/sdk/`, written by
`scripts/sdkApi/generate-sdk-facade.ts`) is exempt: it re-exports each public name from the file
that declares it, and no hand writes it. `check:module-borders` holds every module of its table to
these doors (the stats, the physics, the terrain, the particles, the audio, the effects, the
benchmark, the guides, the ambient occlusion — `modules/ambientOcclusion/`, behind the renderer's
pass slots —,
the path tracing — `modules/pathTracing/`, behind them too —, the volumes — `modules/volumes/`,
behind them too —, the decals — `modules/decals/`, behind them too —, the subsurface scattering —
`modules/subsurface/`, behind them too —, the sampled lighting — `modules/sampledLights/`, behind
them too —, the thin water — `modules/water/`, behind them too, its code under `passes/`,
ahead of its descriptor —, the compiler — `compiler/` in the
browser, named in place, where the native build writes its WebAssembly —, the deformation —
`modules/deformation/`, its doors the renderer's `engine.ts`, the core's pass labels
`labels/engine.ts`, the soft bodies' source `soft/engine.ts` and the world's word on its sessions
`world/engine.ts` ([GPU deformation](gpu-deformation.md)) —, the hair strands — `modules/hair/`,
behind them too, and their file's format and parser `hair/` in the core, named in place (below) —,
the fog —
`modules/fog/` in the browser and in the core, behind them too (below) —, the translucent
light volume — `modules/translucentLightVolume/` in the browser and in the core, behind them too
(below) —, the cube captures — `modules/cubeCaptures/` in the browser and in the core,
behind them too (below) —, the planar reflections — `modules/planarReflections/` in the browser and
in the core, behind them too (below) —, the sorted translucency — `modules/sortedTranslucency/` in the browser and
in the core, behind them too (below) —, the traced reflections — `modules/reflections/` in the
browser and in the core, behind them too (below) —, the light that bounces — `modules/bounce/` in
the browser and in the core, behind them too (below) —, the light profiles —
`modules/lightProfiles/` in the browser and in the core, no row of theirs, their code riding with
the renderer (above) —, the light patterns — `modules/lightPatterns/` in the browser and in
the core, no row of theirs either (above) —, the automatic exposure — `modules/autoExposure/` in
the browser and in the core, behind the pass slots too (above) —, the rect light pictures —
`modules/rectLightPictures/` in the browser and in the core, no row of theirs (above) —, the
displacement — `modules/displacement/` in the browser and in the core, behind the pass slots too,
its shadow maps' part `shadows/` with a door of its own (above) —, the virtual textures —
`modules/virtualTextures/` in the browser and in the core, no row of theirs, their code riding with
the renderer, their barrier, hearing and word parts with doors of their own (above) —, the baked
light — `modules/bakedLight/` in the browser and in the core, no row of its own, its code riding with
the renderer, its file and word parts with doors of their own (above) —, the instruments —
`modules/instruments/` in the browser and in the core, behind the pass slots too, their word part
with a door of its own (above) —, the shadows — `modules/shadows/`, behind the pass slots too, the
displaced relief's chain's part `pagedShadow/` with a door of its own (below) —, the sky — `modules/sky/` in
the browser and in the core, behind the pass slots too, its read side `read/`, its word `world/` and
the clouds' and sky light's parts other families compose, `clouds/` and `skyLight/`, with doors of
their own (below) — the foliage — `modules/foliage/` in the browser and in the core, with `world/` and `life/` doors of its own —, the glTF export — `modules/gltfExport/` in the browser and in the core, with a `world/` door —, the avatar — `modules/avatar/` in the browser and in the core, with `life/` —, the world grid — `modules/worldGrid/` in the browser and in the core, with `world/` and `life/` — and the animation, whose
trees are named in place: `world/animation/`, `world/sequence/` and `world/camera/film/` in the core,
`animation/` and `cinematics/` in the browser); a crossing fails it.

**The hair strands' border.** The grooms drawn strand by strand are the hair module's folders:
their passes, `sdk-browser/src/modules/hair/`, their descriptor, `sdk-core/src/modules/hair/`, and
their file's format and parser, `sdk-core/src/hair/` (`hairStrandsFile.ts`, which the session's
reader, `modules/hair/strandsLoad.ts`, parses the file with inside the module), named in place. Their doors
follow the bundles that read them, so that no door moves a file into a bundle that did not hold it
and none closes a ring: the renderer's, `engine.ts` — their row of the pass slots (`HAIR_SLOT`,
its rule `hairWanted`) and their shadow over the surfaces as the shadow maps' projection calls it
(`hairSurfaceShadow`, lent by their code as it loads) —; the passes' that read a drawn view of them — the shadow maps' marking and projection, the
light that bounces, the sky light's trace, the sampled lighting —, `view/engine.ts`: their tiles,
samples, view block, nodes' bindings, voxels' resources and texts, and the types of a view; the
words of their visibility, `visibility/engine.ts`, which the temporal pass's velocity reads too; a
session's reader of their file, `file/engine.ts`; the ambient occlusion's pass over them,
`skyAo/engine.ts`, which the ambient occlusion's family alone holds; and the debug lines pass every
instrument draws its text with, `debugLines/engine.ts`, which stays the strands' while it draws in
its buffer the boxes their GPU writes (the deep shadows' frusta, the macro groups' and the voxel
nodes' boxes, laid by the strands' own limits); and the core's, `world/engine.ts`: the module's
word on a world's images. A part's files stand at the module's root until the tree move joins them
to its folder. The tests, the engine's shader texts and the strands' GPU
proofs read the rest through the kits (`modules/hair/kit.fixture.ts`, and the file's in the core).
What other features read beside the strands lives with them: the debug views' list of lines and mini
font (`diagnostic/see/debugLines.ts`, `debugFont.ts`), the hair shading model's text every lit
program carries (`lighting/direct/hairBsdfWgsl.ts`), the bind groups kept while their pipeline and
resources stay the same (`gpu/bind/boundGroups.ts`) and the Morton code the volumes' voxel grid
orders its bricks by (`gpu/shader/mortonWgsl.ts`). The read sides of other owners stay theirs: the
shadow maps' passes over the strands (`modules/shadows/pagedShadow/markingPass.ts`,
`projection/hairProjectionPass.ts`), the bounce's marker (`modules/bounce/pool/hairMarker.ts`), the
sky light's trace (`lighting/skyLightTraced/`), the sampled lighting's (`modules/sampledLights/hair*.ts`),
the temporal pass's velocity of the strands (`post/taa/velocity.ts`, `surfaceVelocityWgsl.ts`) and
the settings' contracts (`sdk-core/src/contracts/hairStrands*.ts`).

Their passes are drawn behind a row of the renderer's pass slots: their code is the `hair` family
(`modules/hair/hairCode.ts`) — their scene, views, visibility, lighting, composition, shadow over
the surfaces and debug views, and their programs —, fetched by the first image of a session whose
cache carries strands (`EngineContext.hairStrandsFile`) while their module runs and they are on
(`hairStrands`; `hairWanted`, the one rule of the row and the code), so the renderer's chunk holds
none of it (`scripts/build/not-in-renderer.ts`) but the row, its rule, the lent call and the read
side above. Their visibility is encoded once the tone table is baked (`afterToneTable`), their light
once the sky lit by rays is added (`afterSkyTraced`), their composition before the translucent
layers or after them as `hairStrandsComposition` says (`beforeLayers`, `afterLayers`) and their debug
views over the composed image (`overImage`, under the sampled lighting's), where the renderer called
them before they moved; a quiet view is drawn again while a debug view shows them (the row's
`hairDebug` term, the code's `drawsAgain`). While the code is absent no strand is drawn, shadowed
nor laid, and nothing of them is read: the image is the one drawn while their file is still read.
What the code holds is given back through the pass slots: a view parked or let go gives back its
share (`releaseHairView`), and the stop (`Engine.releasePassSlot`) and a session's close give back
every view's and the scene's (`stopHairStrands`, the file let go with them), retired with the
image that may still name
them. The temporal pass's patch of the strands' velocity — its three programs, the layout of the
strands' group and its rule (`post/taa/velocity.ts`) — is made only where the code asks it, at the
frame's entry of an image that may draw strands (`PassSlotCode.ask`, `askStrandsVelocity`), or
where an image patches them: a page that draws none compiles none of it, and one that draws them
has it made for their first image, as before.

**The fog.** The volumetric fog's and the fog spheres' own passes are the fog module
(`sdk-core/src/modules/fog/`, the world's `SlotGate` and its `createSlotLife`), on by default, and
stand behind a row of the pass slots (`FOG_PASS_SLOT`, `modules/fog/engine.ts`), held to its doors
(`check:module-borders`: the renderer's `engine.ts`, the core's `world/engine.ts`, the tests'
kit). The module is a switch over the fog's settings and the scene's fog, not in their place: a
world that says nothing draws exactly as before the module, and a saved scene, a quality level or
the page that sets `volumetricFogQuality` to `off` or `fogSpheres` off still draws no volume
nor local volume while it runs. The gate is one record for the world's life, handed by reference
to every session it opens (`EngineContext.fogGate`); its one reader (`fogRuns`, `world/gate.ts`)
is read by the row's `wanted`, the code at its head and the scene's medium (`sceneMedium`, which
every reader of the volume asks: the volume, the sun's light pattern, the light grid's lists
behind the surfaces, the sampled lighting of the volume's lights, the translucent light volume it reads,
the notice of volume objects no fog shows) — off, no volume is built and no local volume drawn
whatever the settings say; on, or in a session no world opened, they decide. No call is refused:
the scene's fog and its fog spheres are declarations (`setEnvironment`, the fog sphere store),
kept as written while it is off and drawn again at its start. One switch stops one thing: the
height fog is no part of it — its analytic law, its cubemap, the view block and the fog drawn into
textures of its own are the scene's fog, the sky's `heightFog` part or a scene's environment, drawn
by the renderer whatever the module says —, so the image off is the one `volumetricFogQuality:
'off'` with `fogSpheres` off draws. The stop gives back at once, through the open session
(`Engine.releasePassSlot`, the code's `releaseFog`), every view's volume — its textures, buffers,
voxelisation and history, what the programs read then naming the stand-in volume —, the sun's
light pattern drawn for it and the local volumes' lists and plan, retired with the image that may
still name them, and empties the light buffer's block of local volumes, which the programs that lay
the fog walk; a code that arrived before draws nothing while it is off, returning at its head; a
session opened after the stop is told so as it opens (`SlotLife.opened`); the start turns the gate
on and has the open session draw its views again once (`Engine.passSlotStarted`). Their
code is the `fog` family (`modules/fog/fogCode.ts`) — the volume, its lights, static and traced
terms, voxelisation and the sun's light pattern drawn for it, the local volumes' plan, lists, sky
term and preparation, and their programs —, fetched by the first image of a session whose scene's
height fog builds a volume under the run's settings or that holds a fog sphere while
`fogSphereSupport` and `fogSpheres` are on and the module runs (the row's `wanted`), so the renderer's chunk holds none of it
(`scripts/build/not-in-renderer.ts`) but the row and the call the code lends as it loads
(`fogVolumePass`, the volume built inside the renderer's encode of the fog). Its local volumes' steps
stand at `lightsPushed`, `depthPyramidBuilt` and `skyLightWritten`, the sun's light pattern at
`beforeFog` after the sampled lighting's passes, where the renderer called them before they moved;
the volume's pipelines are asked at the frame's entry of an image that builds it
(`PassSlotCode.ask`); a quiet view is drawn again while the sun's function waits (the row's
`fogSunLightPattern` term, the code's `drawsAgain`). While the code is absent the image is the one
drawn while the volume's passes compile — the analytic fog alone, no local volume drawn, the
programs bound to the stand-ins, the same words a scene with no fog binds. What the lighting, the
transparents, the sky, the water and the other modules bind whatever the fog does stays outside, as
the lighting's (`lighting/fog/`: the read and its stand-ins, the texts every fog-laying program
carries, the frame and view blocks, layout, grid, bindings and cubemap, the local volumes' layout
and tiling, the height fog's pass and the fog drawn into textures of its own) and the renderer's
(`frame/render/encodeFogVolume.ts`, `fogView.ts`, `skyLightFog.ts`, `fogSettings.ts`,
`fogSphereGpu.ts`, `volumeFogNotice.ts`). Its release (`PassSlotCode.release`) gives back every
view's volume, the sun's light pattern drawn for it and the local volumes' lists and plan, retired
with the image that may still name them; a view let go gives its share back with the view's passes,
as before the code moved.

**The translucent light volume.** The volume's own passes are the translucent light volume module
(`sdk-core/src/modules/translucentLightVolume/`, the world's `SlotGate` and its `createSlotLife`), on
by default, and stand behind a row of the pass slots (`TRANSLUCENT_LIGHT_VOLUME_SLOT`,
`modules/translucentLightVolume/engine.ts`), held to its doors (`check:module-borders`: the
renderer's `engine.ts`, the core's `world/engine.ts`, the tests' kit). The module is a switch over
the setting `translucentLightVolume`, not in its place: a world that says nothing lights its glass
exactly as before the module, and a saved scene, a quality level or the page that sets it off
still makes no volume while it runs. The gate is one record for the world's life, handed by
reference to every session it opens (`EngineContext.translucentLightVolumeGate`, held beside the other
slot modules' words, `slotGates`, whose bound it holds, as its life is made beside
`worldSlotLivesOf`, `worldLeafLivesOf`); its one reader (`translucentLightVolumeRuns`,
`world/gate.ts`) is read by the code's own (`frame.ts`, `volumePrograms.ts`) and, with the setting
it switches (`translucentLightVolumeOn`, the same file), by the row's `wanted`, the fetch for the
layers that join and the sampled lighting's samples shared with the volume (`encodeSampledVolume`)
— off, no volume is made whatever the setting says; on, or in a session no world opened, it
decides. No call is refused: a material lit from the volume (`litFrom`) is a
declaration, drawn while it is off as while the setting is off — the image `translucentLightVolume:
false` draws: the surfaces lit from it reading black, those lit from `'lights'` lit as before — and lit from
the volume again at its start. The stop gives back at once, through the open session
(`Engine.releasePassSlot`, the code's `releaseTranslucentLightVolume`), every view's volume — its
textures, buffers and history, the blends then binding the one-cell stand-in —, the buffer of its
spheres' debug view and the marks the last image prepared for the surfaces, retired with the image
that may still name them; a code that arrived before makes none while it is off; the sampled
lighting's next image, while it is off or its setting is, gives back the samples of the volume's
own cells, retired (`encodeSampledVolume`), which only the volume's injection, not run then, gave
back before; a session opened after the stop is told so as it opens (`SlotLife.opened`); the start
turns the gate on and has the open session draw its views again once (`Engine.passSlotStarted`).
Their code is the `translucentLightVolume` family (`modules/translucentLightVolume/translucentLightVolumeCode.ts`) — the volume's
GPU work, its injection, filters and marks' passes, the cascades' placement, the spheres of its
debug view, and their programs —, fetched by the first image of a session whose blend programs
read the volume while its setting makes it and the module runs (the row's `wanted`), or by blended
layers lit from it as they join, whose stages it then compiles ahead as before
(`translucentLightVolumeAhead`), so the renderer's chunk holds none of it (`scripts/build/not-in-renderer.ts`)
but the row, the call the code lends the renderer's light step as it loads (`translucentLightVolumeMarks`,
the cells the surfaces mark) and that fetch. The volume is built at `beforeSky`, before the
subsurface scattering by the table's order, and its spheres drawn at `overTransparents`, after the
density volumes', where the renderer drew them before they moved; its pipelines are asked
at the frame's entry of an image whose surfaces are lit from it (`PassSlotCode.ask`): before the
session's first image, which waits for them as before, and started after it as one set
(`ProgramSet`, `compiledOrSwapped`), no frame held, no volume made until they landed and their
landing drawing the view again once; the marked cells' stages are started after it too, every cell
lit until they landed. While the code is absent the image is the one drawn while the volume's
passes compile — no volume made, the blends binding the stand-in and reading no cell. What the
blends, the debug views and the other passes bind whatever the volume does stays outside, as the
lighting's (`lighting/translucency/`: the read side `read.ts`, the read, mode and mark programs'
text, the layout, the frame's harmonics, the history's images and the debug table the debug views
draw). Its settings family is no module's (above).

**The cube captures.** The captures' own passes are the cube captures module
(`sdk-core/src/modules/cubeCaptures/`, the world's `SlotGate` and its `createSlotLife`), on
by default, and stand behind a row of the pass slots (`CUBE_CAPTURES_SLOT`,
`modules/cubeCaptures/engine.ts`), held to its doors (`check:module-borders`: the
renderer's `engine.ts`, the core's `world/engine.ts`, the tests' kit). The module is a switch over
the setting `cubeCaptures`, not in its place: a world that says nothing makes its scene's
captures exactly as before the module, and a saved scene or the page that sets it off still makes
none while it runs. The gate is one record for the world's life, handed by reference to every
session it opens (`EngineContext.cubeCapturesGate`, held beside the other slot modules'
words, as its life is made beside `worldSlotLivesOf`, `worldLeafLivesOf`); its one reader
(`cubeCapturesRun`, `world/gate.ts`) is read by the row's `wanted`, the code's look at an
image submitted (`cubeCapturesSubmitted`) and the page's ask to capture again
(`recaptureReflections`) — off, no capture is made whatever the setting says and an ask to capture
again draws nothing; on, or in a session no world opened, it decides. No call is refused: a
capture (`object.cubeCapture`, `addCubeCapture`) is a declaration, kept in the scene's
store while it is off as while the setting is off — the image `cubeCaptures: false` draws,
the lighting reading none (`ContractKey.captureless`) — and captured again at its start; an ask to
capture again is counted in the store, the captures its start makes all due. The stop gives back
at once, through the open session (`Engine.releasePassSlot`, the code's `releaseCubeCaptures`),
the captures' cube array, scratch cubes, records, blocks and depth stand-in, retired with the image
that may still name them, the lighting reading the stand-in of no capture from then; a run under
way draws nothing more into them; a code that arrived before makes none while it is off; a session
opened after the stop is told so as it opens (`SlotLife.opened`); the start turns the gate on and
has the open session draw its views again once (`Engine.passSlotStarted`). The session's close
gives them back too (`releaseSlotsHeld`). Their code is the `cubeCaptures` family
(`modules/cubeCaptures/cubeCapturesCode.ts`) — the captures made and kept, their
schedule, records, targets and programs, the diffuse light of a cube, how a run ends —, fetched by
the first image of a session whose scene holds a capture while the setting makes them and the
module runs (the row's `wanted`), so the renderer's chunk holds none of it
(`scripts/build/not-in-renderer.ts`) but the row, the page's ask and the calls the code lends the
sky light step as it loads (`capturesLent.ts`: its look at the main view's image submitted and its
start of the capture due). The row stands at no point of an image: the captures are drawn aside
between two images, as before, and their programs, started after the session's first image, hold
no frame. While the code is absent no capture is made and the lighting reads none. What the
lighting binds whatever the captures do stays outside (`lighting/cubeCapture/`: the read set
and its stand-in, the composite's and the local light's program text, the layout), and so does
what a runtime holds of them (`frame/render/cubeCaptureState.ts`: the held captures, their
host, the count the lit key reads). Its settings family is its own (above).

**The planar reflections.** The mirrors' own passes are the planar reflections module
(`sdk-core/src/modules/planarReflections/`, the world's `SlotGate` and its `createSlotLife`), on by
default, and stand behind a row of the pass slots (`PLANAR_REFLECTIONS_SLOT`,
`modules/planarReflections/engine.ts`), held to its doors (`check:module-borders`: the renderer's
`engine.ts`, the core's `world/engine.ts`, the tests' kit). They had no switch before it: a world
that says nothing draws its scene's mirrors exactly as before the module. The gate is one record
for the world's life, handed by reference to every session it opens
(`EngineContext.planarReflectionsGate`, held beside the other slot modules' words, as its life is
made among the world's leaf lives, `worldLeafLivesOf`); its one reader (`planarReflectionsRun`,
`world/gate.ts`) is read by the row's `wanted` and by the code's drawing of the mirrored views
(`renderPlanarReflections`), which reads the scene's planar reflections as none while it is off:
no mirrored view is drawn nor laid over the main view's reflection — the image a scene holding no
planar reflection draws, the surfaces reading the screen's and the environment's reflection —, and
no mirror is in view, so a reference capture is not refused for one (`REFERENCE_PLANAR_MIRROR`). No
call is refused: a planar reflection (`object.planarReflection`, `addPlanarReflection`) is a
declaration, kept in the scene's store while it is off — added, changed and removed as before —
and drawn again at its start. The stop gives back at once, through the open session
(`Engine.releasePassSlot`, the code's `releasePlanarReflections`), every mirrored view, as when the
scene holds none: it leaves the session's persistent views at once, and its image and blocks are
retired once the device answered what the view asked; the pipelines stay on the session's handle of
the device, found made by the next mirror. A session opened after the stop is told so as it opens
(`SlotLife.opened`); the start turns the gate on and has the open session draw its views again
once (`Engine.passSlotStarted`). The session's close gives them back as before
(`disposePlanarReflections`, then `releaseSlotsHeld`). Their code is the `planarReflections` family
(`modules/planarReflections/planarReflectionsCode.ts`) — the mirrored views, their geometry, blocks
and held images, the prefilter and the composite, their programs and their text —, fetched by the
first image of a session whose scene holds a planar reflection while the module runs (the row's
`wanted`), so the renderer's chunk holds none of it (`scripts/build/not-in-renderer.ts`) but the
row and the four calls the renderer makes where it made them before they moved, each the code's
once its family arrived, nothing before (`engine.ts`: `renderPlanarReflections` before the main
view, `encodePlanarReflections` once the main view's reflections are traced, `planarMirrorInView`
for a reference, `disposePlanarReflections` at the session's close). The row stands at no point of
an image; their programs, started after the session's first image, hold no frame. While the code
is absent no mirrored view is drawn. No other pass reads them whatever they do: the folder moved
whole, the scene's store staying the core's (`sdk-core/src/scene/planarReflection/`). They have no
settings family (above).

**The sorted translucency.** The per-pixel sorting's own passes are the sorted translucency module
(`sdk-core/src/modules/sortedTranslucency/`, the world's `SlotGate` and its `createSlotLife`), on by
default, and stand behind a row of the pass slots (`SORTED_TRANSLUCENCY_SLOT`,
`modules/sortedTranslucency/engine.ts`), held to its doors (`check:module-borders`: the renderer's
`engine.ts`, the core's `world/engine.ts`, the tests' kit). The module is a switch over the project
switch `sortedTranslucentPixels`, not in its place: the switch is off by default, so a world that says
nothing sorts nothing and never fetches the code, exactly as before the module, and a saved scene or
the page that sets it on still sorts while the module runs. The gate is one record for the world's
life, handed by reference to every session it opens (`EngineContext.sortedTranslucencyGate`, held
beside the other slot modules' words, its life made with the leaves' lives, `worldLeafLivesOf`); its
one reader (`sortedTranslucencyRuns`, `world/gate.ts`) is read by the world's variant of the blend
programs (`worldVariant`, `frame/prepare/contractLight.ts`), the row's `wanted`, and the one
reading of the sorting asked beside it (`oitAsked`, `world/gate.ts`), which the code's own ask and
draw and the object shadow's fold of the depth into its table (`sortsFoldedDepth`) share — off, the programs are built again without the stage that collects, as for
`sortedTranslucentPixels: false`, the layers blended at once in drawing order meanwhile; on, or in a session
no world opened, the switch decides. No call is refused: the settings (`oit…`) are declarations,
kept as written while it is off and read again at its start. The stop gives back at once, through
the open session (`Engine.releasePassSlot`, the code's `releaseSortedTranslucency`), every view's
buffers, ask in flight, demand and parameters, and the copy of the cursor's pixel the debug figures
read, retired with the image that may still name them; a view parked or let go gives back its own
buffers (`PassSlotCode.releaseView`, `releaseOitView`); a session opened after the stop is told so
as it opens (`SlotLife.opened`) and builds its programs without the stage; the start turns the gate
on and has the open session draw its views again once (`Engine.passSlotStarted`), the programs built
again with the stage. The session's close gives them back too (`releaseSlotsHeld`). Its code is the
`sortedTranslucency` family (`modules/sortedTranslucency/sortedTranslucencyCode.ts`) — the buffers,
their grants, the combination, its text and pipelines, the frame's asks —, fetched by the first image
of a session whose blend programs collect the layers a pixel sorts while the module runs (the row's
`wanted`), so the renderer's chunk holds none of it (`scripts/build/not-in-renderer.ts`) but the row
and the reading of its code (`sortedTranslucencyCode`), which the transparents' draw, the frame's
entry, the targets made aside and released and the barriers call where they called it before it
moved; the submit maps its demand through the row's own hook (`PassSlotCode.submitted`). The row stands at no point of an image: the collect and combine passes are encoded
inside the transparents' draw. The frame's ask of the combination and the first buffers is the
code's ask (`PassSlotCode.ask`), at each entry and once more at the preparation's end: the first image
of a session that sorts waits for them as before; after it no frame waits, the layers blended until
they landed. While the code is absent the image is the one drawn while the combination compiles —
the layers blended in drawing order. What the blend programs, their layouts and the debug views bind
whatever the sorting does stays outside (`blend/oit/`: the stage that collects, the packing and
addresses it shares with the combination, the buffer's layout, the device's verdicts and the groups'
layouts, the order key, the pipelines that collect, the debug figures). Its settings family is no
module's (above).

**The traced reflections.** The trace of what each surface reflects is the traced reflections
module (`sdk-core/src/modules/reflections/`, the world's `SlotGate` and its `createSlotLife`), on by
default, and stands behind a row of the pass slots (`REFLECTIONS_SLOT`,
`modules/reflections/engine.ts`), held to its doors (`check:module-borders`: the renderer's
`engine.ts`, the core's `world/engine.ts`, the tests' kit). The module is a switch over
`reflectionQuality`, not in its place: a world that says nothing traces exactly as before the
module, and the level a saved scene, the page or the editor writes still decides while it runs. The
gate is one record for the world's life, handed by reference to every session it opens
(`EngineContext.reflectionsGate`, its life made with the leaves' lives, `worldLeafLivesOf`); its one
reading (`reflectionsRun`, `world/gate.ts`) is folded into the one reader of the reflections'
settings (`lighting/reflections/settings.ts`): off, the settings resolve as `reflectionQuality:
'off'` whatever it says — no ray traced through the scene, the screen reflections in its place where they run
(`screenReflectionsAsked`), else the surfaces reading the probes' field, the front layer traced by none —, and the same reading answers the row's `wanted` — with the view's facts: an image
wants the code where the active view holds its reflection, is lit (a raw view traces nothing) and
the settings trace the reflections or the see-through surfaces (`reflectionsWanted`, `wanted.ts`);
the kernels' ask reads the same facts but the reflections' own setting alone
(`reflectionKernelsWanted`): the see-through surfaces traced alone bind none of the trace's kernels —,
the reading of the code the
renderer calls (`reflectionsCode`, none while the module is off), the code's ask of the kernels and
the debug view of the reflection rays. The view stays staged whatever the module says: the view
probes and the translucency's light read it, and its staging, its lit image and the probes' needs
read the depth pyramid, never the trace's kernels. Off, the see-through surfaces are drawn by the
raster too, even where the settings ask them traced (`rayTracedTranslucency`, `translucencyType:
'rayTraced'`): the traced translucency is the module's, and its off image draws none — accepted. No
call is refused: the settings are declarations, kept as written while it is off and
read again at its start. The stop gives back at once, through the open session
(`Engine.releasePassSlot`, the code's `releaseReflections`), every view's trace grids — the opaque
surface's, each closure's past the first and the front layer's past a texel (its bytes taken off
the view's count): the tile lists, the rays, the history and the hit shading's state —, the
meshes' grid the trace's fields stage made of its own (never the one the view probes lend it) and
the see-through surfaces' images and parameters, retired with the image that may still name them,
the groups made over them forgotten; a session opened after the stop is told so as it opens (`SlotLife.opened`) and traces
none; the start turns the gate on and has the open session draw its views again once
(`Engine.passSlotStarted`). Its code is the `reflections` family (`modules/reflections/reflectionsCode.ts`)
— the trace's kernels and their following of the surface atlas's light format, its encode, groups
and stages, the scene stage's hardware twin, the meshes' fields stage, the hit shading's own
passes, the probe cache's stage, the accumulation, the last filter and the see-through surfaces
drawn by rays —, fetched as the preparation of every session starts while the module runs
(`reflectionsAhead`: the preparation makes the trace's kernels on the module's word alone, known at
once), so the
renderer's chunk holds none of it (`scripts/build/not-in-renderer-lighting.ts`) but the row and the
reading of its code, which the pre-light step (the trace and the grids' keeping windows), the
transparents (the see-through surfaces drawn by rays) and the view's staging (the kernels following
the light format) call where they called it before it moved. The row stands at no point of an
image. The trace's kernels are made by the preparation where it made them before the module, beside
the depth pyramid they march and the visibility programs (`prepareReflectionKernels`,
`frame/prepare/visibility.ts`), by the code on its way since the preparation started, so they
compile side by side with the visibility programs as they did: a device that cannot make them
(`WEBGPU_REFLECTIONS_UNAVAILABLE`) refuses the scene as it always did — the device's verdict, read by
the preparation; a session prepared while the module is off reads none. Where the preparation did not
make them — the module turned on, or its code arrived, after the pyramid — they are the code's ask
(`askReflectionKernels`, `PassSlotCode.ask`), at each entry and once more at the preparation's end:
before the first image the frames wait for them; after it no frame waits. A device that refuses
them then is told once to the session (`reflection-kernels-refused`) and the refusal kept: no ask
compiles them again — nor does the following of the light format, its own kept the same way — until
the format of the surface atlas's final light moves or the module starts again. Until the code is held
and the kernels landed — and, where the settings trace the transparents' front layer over a view
that holds transparents, the front stage its reflecting surface is drawn with too, asked by each
frame's entry (`askTraceFrontStage`), so the preparation waits for it beside the kernels and no
first image is held on it, swapped in after the first image —, the one reader of the session's views resolves the settings as `reflectionQuality: 'off'`
as well (`reflectionsTraceReady`, read with the module's word): the image of the module off, never
a view lit from a reflection no ray traced nor traced behind glass with no covering depth, then the
trace swapped in at the last landing, told once. What the lighting, the view probes, the forward programs and the
debug views read of a view's reflection whatever the trace does stays outside
(`lighting/reflections/`: the view, its target, lit image, front layer, closures' sides, the trace's
records and grids, the march's, sample's, reach's and resolve's texts, the hit shading's list and
lit texts). Its settings family is no module's (above).

**The light that bounces.** The world's probes and their pool, the probe cache, the view
probes, the diffuse grid, the resampled gather and the translucent light volume's making are the
bounce module (`sdk-core/src/modules/bounce/`, the world's `SlotGate` and its `createSlotLife`), on
by default, and stand behind a row of the pass slots (`BOUNCE_SLOT`, `modules/bounce/engine.ts`),
held to their doors (`check:module-borders`: the renderer's `engine.ts`, the core's
`world/engine.ts`, the tests' kit). The module is a switch over the `bounce` switch and the view
probes' settings, not in their place: a world that says nothing bounces exactly as before the
module, and the host's word and the settings still decide while it runs. The gate is one record for
the world's life, handed by reference to every session it opens (`EngineContext.bounceGate`, its
life made with the leaves' lives, `worldLeafLivesOf`); its one reading (`bounceRuns`,
`world/gate.ts`) is folded into the session's word on the bounce every image reads
(`WebgpuBounceState.wanted`, `frame/backend/state/bounce.ts`: the host's word `asked`, while the
module runs, the session is not waking for its code and its probes were not refused): off, it reads off whatever the host says —
the image `bounce: false` draws, the pixels reading the sky light's irradiance —, and the same
reading answers the row's `wanted` (the module runs and the host asks the bounce, its code's
readiness aside — `bounceAsked`; the reservoirs gather none without it), the probes' rig
(`bounceRigOwed`) and the reading of the code the renderer calls (`bounceCode`, none while the
module is off). No call is refused: the switch and the settings are declarations, kept as written
while it is off and read again at its start. The stop gives back at once, through the open session
(`Engine.releasePassSlot`, the code's `releaseBounce`), what `bounce: false` keeps — the probes and
their probe cache (a rig under way forgotten, its landing keeping nothing), the diffuse
grid's and the translucent light volume's own caches, the view probes' kernels and the field's
occlusion, the meshes' grid (kept, the store's still, where the reflections' meshes' stage culls
through it) and the stand-ins the probes bind — and every view's view probes,
translucent light volume and reservoirs, retired with the image that may still name them, the last
image's counts and a refused rig's reason forgotten; a session opened after the stop is told so as it opens
(`SlotLife.opened`), fetches no code and bounces nothing. A session opened while the module is off,
or one whose stop gave back what it held, wakes for its code at the module's start
(`WebgpuBounceState.waking`): its word reads off — the image of the module off, no frame held —
while the code is fetched and rigs the probes again, and the code's ask wakes it once they stand,
were refused or none is owed, and the view probes' kernels the image reads — or, where the field
or the reservoirs gather, the near occlusion's and the gather's own: the field's probes, the
reservoirs' kernels — answered (`wakeBounce`, `askViewProbes`, `askGatherAhead`, after the rig it
asks at each frame's entry; the scene trace the reservoirs' rays are cast through kept made
meanwhile, `reservoirsTraced`), told once as a resource change; so does a session
whose preparation ended without the code (`followBounceCode`: the preparation then asks the
programs of the module off's images and waits for them, its first image neither held nor swapped),
and one whose rig comes to be owed
after its first image with none in place — the host's word on with the code loaded, a view that
draws light after one that drew none, a lamp, a sky light or a surface that gives light come later
(`wakeForRig`) —, and a refused round is told once
(`bounce-unavailable`, the bounce's reason, none while the module is off), forgotten by the first
ask of the code a later round brings, which rigs the probes (`askBounce`); the probes then
converge as after a first rig. Its code is the `bounce` family
(`modules/bounce/bounceCode.ts`), fetched as the preparation of a session starts where an image
would run it (`bounceAhead`), so the first image waits for it no longer than it waited for the
probes before they moved; the renderer's chunk holds none of it
(`scripts/build/not-in-renderer-lighting.ts`) but the row and the reading of its code, which the
probes' rig, the lights' encode, the pre-light step, the surface atlas's lighting and the frame's
asks call where they called it before it moved. The translucent light volume's kernels are asked in the
frame's asks at the place they always were (`askTranslucentBounce`, `frame/loop/framePipelines.ts`),
once the code is there: the preparation fetched it ahead, so a world that says nothing compiles
them in the same order. What the lighting, the translucent pass, the fog, the reflections and the
debug views read of the bounce whatever it does stays outside (`lighting/bounce/`: the settings,
the rules of what casts, the marks' shapes, the words the lighting reads and the sky light's
stand-in, the view probes' store, stand-ins and meshes' grid, the holds' releases;
`lighting/translucentBounce/`: the volume's texture or its stand-in, its layout, settings and read
texts). Its settings families (above): `indirectLight` is no module's, `translucentBounce` is its own.

**The shadows.** The shadow maps — their plan, pool, marking, raster, projection, denoise, views and
frame end —, the classic atlas and the field shadows, and the capsule, contact, first-person,
per-object and ray-traced shadows are the shadows module, on by default, behind a row of the pass
slots (`SHADOWS_SLOT`, `modules/shadows/engine.ts`), wanted where the view may draw a shadow
(`shadowsAsked`: the module runs, `shadowQuality` above 0, a view that draws the lit image — a raw
view plans no map): elsewhere their code does nothing but leave the lights
unshadowed, which a frame does without it (`shadowlessLights`). Their code is the `shadows` family
(`modules/shadows/shadowsCode.ts`), fetched as the preparation of a session starts where it is
wanted (`shadowsAhead`); the step that makes the maps' pipelines waits for it
(`shadowsArriving`) and makes them where it made them before they moved, the reserve's among the
global passes at once once it is held. The lit programs' key is chosen at the preparation's first
step from the settings alone (`shadowsOn`, and the indirect body shadows planned from the cut's
objects, the settings and the frame's sources, `lighting/bodyShadows/planned.ts`), never from
the code's presence, so the first image keeps its shadow code. The lights' encode, the pre-light
step, the sky light's occlusion, the contact shadows, the transparents' layers drawn before the
marking, the frame's end, an image submitted or dropped, the frame's asks and the maps' debug views
call the code where they called it before it moved, through the door's reading of the family
(`shadowsCode`), nothing while it is absent; a view parked or disposed gives back its share
through the row (`PassSlotCode.releaseView`). What the lighting, the blends and the debug views
read of the shadows whatever they draw stays outside (`lighting/shadows/`: the gates, the maps'
settings, layouts and bytes, the masks' formats, the traces' and samples' texts, the per-object
shadows' casters, which the blends' table is asked ahead by, the held state's releases — the
per-object depth pass's among them, `blend/objectShadow/objectShadowDraw.ts` —, the per-object
shadows' rules, atlas packing, hold and density series; `lighting/bodyShadows/`;
`lighting/contactShadow/`). The types the frame holds for them cross through the door; the water's
and the strands' code read their share of the suns' shadows through the reading of the code (the
water's sun projected and traced over its tiles and their masks let go, the strands' masks), none
while it is absent; the displaced relief's chain, which draws into the maps the code made and only
there, composes the maps' texts and binds their raster context through a door of its own
(`modules/shadows/pagedShadow/engine.ts`), which the displacement's code alone reads. Tests read the rest
through the kit (`kit.fixture.ts`, `pagedShadow/kit.fixture.ts` for the fixtures that hold a device,
`programs/kit.fixture.ts` for those that build whole programs as they load). The
renderer's chunk holds none of it but the door (`scripts/build/not-in-renderer-lighting.ts`), and
`check:module-borders` holds the border.
The module is a switch over `shadowQuality`, never in its place: its word is one gate a world holds
and every session reads live (`createShadowsGate`, `shadowsRun`, `modules/shadows/world/`), folded
into the frame's one gate (`shadowsOn`, `lighting/shadows/pagedShadow/frame/pagedShadowGates.ts`), which the lit
programs' key, the plan, the contact and body shadows, the lights' inputs and the frame's
settling read: off, the image of `shadowQuality: 0`. Before a session's first image that gate is
the word alone (`shadowsWanted`), since the key is chosen at the preparation's first step and the
preparation waits for the code; after it, the word while the session is ready — the maps' programs
it draws with landed (`shadowsLanded`), which only the code lands —: a module turned on, a quality raised
from 0 or a code refused at the preparation draws the image of `shadowQuality: 0`, no frame held,
until the code's ask lands them (`askShadowPrograms`, `modules/shadows/life.ts`), told once. The
ask waits for the preparation to decide the page group the maps draw through (a page group refused
lands with no map, as the preparation lands it); asked before the first image, its round is one more
program that image waits for; where every program it wants is compiled already, it lands at once and
the frame that asked draws its shadows. A view that draws no shadow (a raw view) compiles none of
the maps' programs at its preparation. The
stop gives back all a session holds of the shadows whatever `shadowDynamicDeallocationMode` keeps
— every view's share and per-object depth pass, the maps' pool, tables, mask and readbacks, the
casters' words, diff and feed, retired, the denoise's scratch, tile lists and uniform ring, the
contact shadows' march, the body shadows' view, layers and factors, the maps' debug view — and
forgets the maps' programs (`releaseShadows`, `PassSlotCode.release`); a view parked or disposed
gives back its share, its per-object depth pass among it (`releaseShadowsView`).

**The sky.** The sky light's capture, the clouds and their shadow maps, the backdrop and the sky
meshes' capture are the sky module's code, behind a row of the pass slots (`SKY_SLOT`,
`modules/sky/engine.ts`) wanted where the view draws the lit image and the module runs
(`skyWanted`: `drawsLit` and `skyRuns`, its world's gate, off by default, on in a session no world
opened); a raw view wants none, as no row wants more than its code draws in the view. The code is
the `sky` family (`modules/sky/skyCode.ts`), fetched as the preparation of a session whose image
would draw with it starts (`skyAhead`), or by the first lit image after a raw one, the sky landing
then as any sky turned on after the first image; the word the world gives
after the preparation (`Engine.applySky`) is kept by the door (`giveSky`) and taken by the code at
once where it arrived, at each frame's entry otherwise (`PassSlotCode.ask`). A sky given after the
first image to a session that does not show one — the module turned on, the code arrived late —
is shown whole or not at all (`skyShown`, `modules/sky/shown.ts`, the one probe its readers
consult: the view's clouds, the backdrop, the clouds' shadow maps, the sky light's read and the sky
light the lit image, the bounce, the distance fields and the fog hold): its sources set, its capture
and programs warming, the image that of the module off, until the code lands
it (`followSkyLanding`, `modules/sky/landing.ts`) once the capture holds a whole cube and the view's
cloud programs, the shadow maps' run and the backdrop's program landed, told once; every part then
shows in the same image. A word given before the first image, which waits for its parts, or to a
sky shown is shown at once, its parts swapped in as each lands; the stop takes the landing back.
The air's encode, the sky pass's
backdrop, the view's clouds, the captured scene due between two frames, the sky meshes drawn
aside, a quiet view's terms, a view's release and the session's close call the code where they
called it before it moved, through the door's reading of the family (`skyCode`), nothing while it
is absent: no source is set, and the lighting reads the sky light's stand-in. The stop gives back
all a session holds of the sky (`releaseSky`, `modules/sky/life.ts`). The atmosphere, the light
shafts and the sky pass's surfaces are no part of it, nor the read side the lighting binds whatever
the module says, which stays in `modules/sky/` and in the renderer's chunk (the sky's group of
`scripts/build/not-in-renderer-lighting.ts`), read through its own door (`modules/sky/read/engine.ts`),
as the core's descriptor, quality settings and light fields are through the core's
(`sdk-core/src/modules/sky/engine.ts`). The other families compose what they share of the sky's
code through the doors of its parts, which no frame of the renderer reads: the path tracer the
clouds' material and the instruments the clouds' maps' debug text (`modules/sky/clouds/engine.ts`),
the cube captures the sky light's capture (`modules/sky/skyLight/engine.ts`) — files shared with the sky's family, none reaching its entry, so
a world whose sky is off never fetches the sky's family for them. Tests read the rest through the
kits (`kit.fixture.ts`, `clouds/kit.fixture.ts`), and `check:module-borders` holds the border. The ray-traced sky light's
passes (`modules/sky/skyLightTraced/`) and the sky light's field-sky occlusion's encode
(`modules/sky/frame/encodeSkyOcclusion.ts`) draw only where the sky's code set a light, so they are
the family's too; their settings and gates, which the lit key, the surface atlas and the fog read,
stay read side (`lighting/skyLightTraced/skyLightTracedGate.ts`,
`frame/render/encodeSkyOcclusion.ts`).

**The instruments.** The views drawn over the composed image that belong to no module behind a row
of its own stand behind one row of the pass slots (`DEBUG_VIEWS_SLOT`,
`modules/instruments/engine.ts`), the instruments module's: the shadow casters' boxes and
colours, the clipmap in virtual space, the clipmap's statistics and the clusters' table, the sorted
translucency's figures, the clouds' maps, the light grid, the translucent light volume's table, the
world field's page statistics, the rectangle lights' and the light profiles' atlases, the
surface atlas's and the probes' views. Their code is the `debugViews` family
(`modules/instruments/debugViewsCode.ts`), fetched by the first image that asks one of them
(`debugViewsWanted`, `wanted.ts`: the diagnostic mode and the settings as the context holds them, read at the frame's entry and the preparation ahead of any encode,
each view's own encode reading the same predicate where its gate is that predicate alone), so the
renderer's chunk holds none of it (`scripts/build/not-in-renderer.ts`) but the row, its rule and
the read sides the renderer keeps: the surface atlas's and the probes' choices of a view, which the
cache's upkeep and its scene trace read too, the eye's mark the lights draw, the lines' sink the
translucent light volume's spheres write through, and the sorted pass's copy of the pixel under the
cursor (`blend/oit/oitDebug.ts`; its text, `oitDebugView.ts`, is the row's). They are encoded at
the `overImageLate` point, over the composed image once the `overImage` rows — the hair strands',
the sampled lighting's, the subsurface scattering's, whose debug views stay their modules' — and
the shadow maps' views of what the projection drew lie on it, in the order they lay before they
moved. Those shadow maps' views (`modules/shadows/pagedShadow/debug/visualizeView.ts`, 8.8 k) are the
shadows' code, drawn where they were (a census shape draws one, and the frame's census stays the
same). What the views copy for
the CPU is mapped through the row (`PassSlotCode.submitted`), and a session's close gives back what
they hold (`PassSlotCode.release`): their texts, lines and readbacks, their own buffers and textures
retired with the image that may still name them, and the shadow casters' false colour its uniform
and pipeline on the session's device, made again by the next image that draws it; the other
programs made once a device stay. They hold nothing by view. The session's store of the view
probes' settings, which the surface atlas's views made at every image before they moved, is made
where it was, by the frame (`encodeOverImage`), whatever the row's code: the frame's metrics publish
it.

The instruments module (`sdk-core/src/modules/instruments/`, the world's `SlotGate` and its
`createSlotLife`), on by default, is a switch over the diagnostic mode (`world.diagnostic`) and the
debug settings, not in their place: a world that says nothing draws the views as before the module,
and the mode and the settings decide while it runs. The gate is one record for the world's life,
handed by reference to every session it opens (`EngineContext.instrumentsGate`); one reader
(`debugViewsDrawn`, `world/gate.ts`) is read by the row's `wanted`, the code at its head and the
read sides that work for the views alone, each straight from that light door: the sorted pass's copy
of the cursor's pixel (`oitDebugAsked`), the shadow maps' count of clusters (`pagedShadowCountsClusters`),
the surface atlas's upkeep and redraw for its tables and boxes (`surfaceAtlasViewsAsked`), the
scene view's trace and the eye's mark (`sceneVisualizeTraced`,
`eyeMarker`). Off, no view is drawn whatever the mode and the settings say: the row wants no image,
so the code is never fetched, a code that arrived draws nothing and maps nothing at its head, and
nothing is copied, kept nor marked for a view. No call is refused: the mode and the settings are
declarations, kept as written while it is off. The stop gives back at once, through the open
session (`Engine.releasePassSlot`, the code's `release`), what the views hold — retired with the
image that may still name it, destroyed at once outside a frame —; a session opened after the stop
is told so as it opens (`SlotLife.opened`); the start draws the views again
(`Engine.passSlotStarted`). The diagnostic modes the lit programs draw in place of the image — a
raw view of the base colour, the lighting, the frame difference… — are no part of it: they are the
page's word on what the image shows, chosen by the programs' keys, and the module, which governs
what is drawn over the image, leaves them as the page asks. The rest of the instruments — the
timing, the counters, the why record, the events and the text overlay the views draw with
(`diagnostic/`) — stands outside its border: the frame files into it whatever the module says.
Its doors: `engine.ts` the renderer's (the row and each view's choice, which the views' encoders,
standing with the owners of what they show, read), `world/engine.ts` the core's and the read
sides' (the gate and its reader).

**The glTF export.** The writer of a world's scene, or a subtree of it, as a binary glTF 2.0 file or
a glTF document and its buffer (`scene.exportGlb`, `scene.exportGltf`, [glTF export](gltf-export.md))
is the glTF export module's (`modules/gltfExport/` in the browser and in the core). It is a module
of no image and no life: a word alone (`WORD_HOOKS`), which an export reads where it is asked
(`refuseGltfExportOff`, over `world.modules.state('gltfExport')` of the world whose scene it is).
Its code is the `gltfExport` family, fetched by the first export. Off, an export of a world's
scene is refused (`MODULE_OFF`) before the writer is fetched, and again where the writer arrives
after the stop; a world holds nothing of it between two exports, so the stop has nothing to give
back, and an export already writing writes to its end. A scene of no world exports whatever any
world says. Its doors: `engine.ts` the core's (the export's types), `world/engine.ts` the word an
export reads; `kit.fixture.ts` the tests' (the material extensions it writes, a file read back).

**The avatar.** What the player drives — the character (`world.controls.kind = 'character'`), an avatar
`world.controls.possess` takes and the arm camera they stand the camera on — is the avatar module's
(`modules/avatar/` in the browser and in the core), on by default. Its code is the `avatar` family
(`avatarCode.ts`): the controllers of the character and of a possessed avatar, the arm camera, and the
controls' part it makes once it has come (`avatarHands.ts`, `avatarSteps.ts`). The controls themselves
— the handle, the possession, the arm's checks and the kept settings (`session/world/controls/`) —
stand outside, the core's: they hold what a page declares whether the module runs or not. Off, a
kind written and a `possess` are taken at the call as while it runs, the avatar told it is taken and
its arm's settings kept, but the controls make no controller of the character nor of an avatar and
wait for none (`ControlState.avatarsOff`, read where the controls take their controller): the family
is neither fetched nor waited for, a session opening loads none for them, and the camera stands
where it stood. Its life (`createAvatarLife`, `AvatarLife`, filed in `Lives`) is made with the world's
modules and bound to the world's controls once they are made (`WorldModules.bindAvatar`), its turns
the controls' own (`avatarSwitch`, `life/life.ts`): the stop gives back what the family made of the
controls — an avatar in hand has its input released and its arm's sweep given back, the character let
go while an avatar is in hand is disposed, that part of the controls forgotten — and disposes the
controller in place, its listeners off the canvas, the loop holding nothing of it; the avatar stays in
hand, told nothing, and nothing of it is on the GPU. The start makes the controller of the kind in
place again as if made then — the family fetched where it has not come — and asks its first frame;
an avatar whose body left the world meanwhile is let go of first, as its step would have (`lost`:
`onUnpossessed` told, the controls back to the kind before), no controller nor sweep made for it.
Controls of any other
kind are neither made nor disposed by a turn, and a world whose controls drive neither holds nothing
of it. No settings family is its own: the arm camera's, the character's and the controllers'
settings are `world.controls`' own. Its doors: `engine.ts` the core's (whether a kind is the
family's, its round, the types the controls name), `life/engine.ts` the world's parts' (its life and
its word on the controls), `index.ts` its public types; `kit.fixture.ts` the tests' (the
controllers made alone).

**The world grid.** The streaming of a partitioned scene stays the engine's: the cell reader is
the only path to its content, and the camera streams the cells by the compiled ranges whatever any
module says ([A partitioned scene](a-partitioned-scene.md)). The world grid module
(`modules/worldGrid/` in the browser and in the core), on by default, is the PAGE's control of
it — `world.partition()`, the `partition` family (`partitionCode.ts`): the page's streaming
sources, each grid's loading range at run time, the cells' events and the streaming's completion,
which fill the world's feed (`PartitionFeed`) every session reads at each frame
(`scene/drive/partitionFrame.ts`) — and, a part of its own (`hlod`), a switch over the
`hlodEnabled` setting. A word on a world: `world.partition()` reads it (`refusePartitionOff`, over
`world.modules.state('worldGrid')`) before the family is asked and again as it arrives, and so
do the handle's calls that stream (`addSource`, `grids`, a grid's `loadingRange` moved,
`isStreamingComplete`, `onCell`): refused (`MODULE_OFF`) while it is off. Its life
(`createPartitionLife`, `PartitionLife`, filed in `Lives`) holds no session's state: its stop lets
go of what the page's partition holds (`releasePartition`, the family's where it arrived) — its
sources, so the frames stream around the camera alone, its cells' listeners and the feed's teller,
every grid of the scene's models given back its compiled range — and the start takes nothing of it
back: the page asks again, the same handle answering. This is the module's own reading of the
contract: a page's source is no declaration of the scene but a call on the running streaming, so it
is let go, not kept declared. The part `hlod` is held in the feed (`PartitionFeed.hlod`), written by
the life alone and read by one reader (`partitionStreaming`, `world/word.ts`) at the three places a
session reads its streaming settings — its frames, its first view, a partition joining it —: off, or
the module off, the settings read `hlod` false whatever `hlodEnabled` says, so no HLOD cell is held,
read or drawn, every cell file streaming on its main grid alone, as the setting off does; on, the
setting decides. A turn asks the open session's image, whose frame lets the HLOD cells go
(`framePlanning.ts`, `hlod.close`): they hold no GPU resource of their own — their roots are pages
of the session's pool, their actors rows of its placements —, so nothing is retired. A session
opened after the stop reads the feed from its first view. A world that says nothing leaves the feed
untouched: no image changes. Its doors: `world/engine.ts` the core's (the refusal and the part's
reader), `life/engine.ts` the world's parts' (its life); `kit.fixture.ts` the tests' and the LLM
kit's maker's (a partition over a world's parts, its module running).

**Adding a module.** Declare its descriptor in `sdk-core/modules/<name>/descriptor.ts` (a
`summary`, no parts until its sub-features are separable), add it to `ENGINE_MODULES`, give its
hooks in `session/world/worldModules.ts` (a context field bound once what it starts exists), and
make its existing switch, if any, write the page's word on it. Write its row of `MODULE_FILES`
(`scripts/build/module-files.ts`: the families, workers and resources it alone asks, each with a
test that a world whose module is off never asks for it; empty lists where it has none), and tag
in `MODULE_SETTING_FAMILIES` the settings families that act through it alone, and in its
`switches` the settings it is a switch over, read in `moduleSwitches.test.ts`. A row in the table
of [sdk/modules.md](../sdk/modules.md) follows.
