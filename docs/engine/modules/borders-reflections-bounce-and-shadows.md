# Borders of the traced reflections, the light that bounces and the shadows

Part of [Modules](../modules.md).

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
