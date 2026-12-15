# Borders of the sky, instruments, glTF export, avatar and world grid

Part of [Modules](../modules.md).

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
a glTF document and its buffer (`scene.exportGlb`, `scene.exportGltf`, [glTF export](../gltf-export.md))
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
module says ([A partitioned scene](../a-partitioned-scene.md)). The world grid module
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
