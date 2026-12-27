# The descriptor, the table, the manager and layered sources

Part of [Modules](../modules.md).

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
`Engine.followModule`, through `worldSlotLivesOf`, each the one follow of `frame/slots/moduleFollow.ts`, `followAtlasModule`: on, whether something is worn again; off, the module's own stop, what it retired destroyed at once outside a frame; the settings written, and an image asked, only where the image may change), made with the world's parts over its gate; the life of the world's deformation, `DeformationLife`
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
