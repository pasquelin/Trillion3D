# How animation, effects, benchmark and guides keep it

Part of [Modules](../modules.md).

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
