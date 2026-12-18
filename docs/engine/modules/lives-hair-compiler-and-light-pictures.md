# How hair, the compiler, light profiles, light patterns, rect light pictures and auto exposure keep it

Part of [Modules](../modules.md).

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
curve](../exposure-and-the-display-curve.md)) —, drawn behind a row of the renderer's pass slots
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
