# A module that is off holds nothing: the first lives

Part of [Modules](../modules.md).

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
its sounds made anew. No call is refused ([engine/vehicle-sounds.md](../vehicle-sounds.md)).
