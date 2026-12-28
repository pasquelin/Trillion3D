# Borders of the fog, translucent light volume, cube captures, planar reflections and sorted translucency

Part of [Modules](../modules.md).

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
and held images, what their surfaces reflect without a ray (`environment.ts`), the prefilter and the
composite, their programs and their text —, fetched by the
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
