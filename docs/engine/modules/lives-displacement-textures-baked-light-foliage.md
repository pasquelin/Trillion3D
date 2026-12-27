# How displaced relief, virtual textures, baked light and foliage keep it

Part of [Modules](../modules.md).

The displaced relief keeps it so (`modules/displacement/`, the world's `SlotGate` and its
`createSlotLife`): the tessellation of the displaced surfaces — a material's displacement map
cutting its triangles into patches and micro-triangles each frame, in the image and in the shadow
maps ([Tessellation of displaced rows](../tessellation-of-displaced-rows.md)) —, drawn behind a row of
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
([Residency](../../RESIDENCY.md#virtual-textures)) — each image's feedback of the tiles its pixels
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
([Baked light volume](../baked-light-volume.md)) — the file read beside the manifest as the session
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
the open session follow the word (`Engine.followModule('bakedLight')`, through `worldSlotLivesOf`): the stop lets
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
