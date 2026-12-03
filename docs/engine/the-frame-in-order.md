# The frame, in order

One WebGPU image is one command buffer, encoded in this order — but for an image that fills (below):

| Stage                                                           | Code                                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Frame gate: camera copy, held-frame test, pipelines asked       | `gate/gateCore.ts`, `frame/loop/hold.ts`, `src/frame/render/render.ts`                      |
| World poses uploaded                                            | `src/frame/render/worldUpload.ts`                                                           |
| GPU deformation                                                 | `deformation/compute.ts`                                                                    |
| Composed placements                                             | `compose/gpuCompose.ts`                                                                     |
| Cut: GPU selection, the engine's one cut                        | `src/frame/render/gpuCut.ts`                                                                |
| Decode and bins of the cut's main pass's visible clusters       | `visibility/decode/decode.ts`, `visibility/bins/bins.ts`                                    |
| Visibility raster, the cut's post pass between its halves       | `visibility/passes/passes.ts`                                                               |
| Material surfaces, one dispatch per class                       | `materials/classes/materialPasses.ts`                                                       |
| Surface atlas: imprint pages captured, once a raster is plugged | `lighting/surfaceAtlas/frame.ts`                                                            |
| Surface atlas: the imprints' texels lit, after the lights go up | `lighting/surfaceAtlas/lighting/frame.ts`                                                   |
| Light buffer, bounce, light grid, paged shadow maps             | `src/frame/render/encodeLights.ts`                                                          |
| Lit image: tile classes, colour, sun, local lights, indirect    | `lighting/deferred/deferred.ts`                                                             |
| Sky, height fog, haze on the surfaces, clouds                   | `src/frame/render/encodeClouds.ts`, the clouds `src/modules/sky/clouds/encodeViewClouds.ts` |
| Transparents, distortion, particles                             | `src/frame/render/encodeBlend.ts`                                                           |
| Temporal resolve                                                | `taa/frame.ts`                                                                              |
| Exposure: histogram and update of the image composed            | `post/exposure/meter.ts`, the measure `modules/autoExposure/measured.ts`                    |
| Finishing: scene chain, local exposure's grid and blur          | `post/finish/frame.ts`                                                                      |
| Effect chain (bloom)                                            | `src/frame/render/encodeEffects.ts`                                                         |
| Composition, presentation, submission                           | `lighting/deferred/deferred.ts`, `src/frame/render/encoder.ts`                              |

`src/frame/render/surfaceLighting.ts` encodes the stages from the light buffer on.

**Pass slots** (`src/frame/slots/`). A drawing module whose code is a family of its own, fetched by
the first image that wants it, has a row in one fixed table (`PASS_SLOTS`, `table.ts`), always
loaded and light: its family, the points of the frame its passes stand at (`PassPoint`), and what
the frame reads of it while its code is absent. The renderer reads the rows through `run.ts` alone:

- `encodePoint(rt, point, …)`, one call at each point, where the module's passes were called before
  they moved, runs the arrived code of the rows at that point in the table's order; the
  `occlusion` point stands after the reflections, before the lighting (`render/preLight.ts`);
  `writtenSurfaces` once the opaque resolve wrote the surfaces, before any pass reads them — the
  decals laid, then the tyre marks over them by the table's order ([Tyre marks](tyre-marks.md));
  `litImage` once the lighting is set up, before the lit image is drawn — a row may stand in for
  it (`slotsReplaceLighting`: the lighting is then not drawn) —, and `overLitImage` over the lit
  surfaces, before the sky lit by rays, the decals' emissions added there ahead of a traced image
  by the table's order (`render/surfaceLighting.ts`);
  `lightingHead` at the head of the lighting, before the shadow maps' layers are marked and the
  direct lights drawn (`prepareLighting`); `beforeMarking` once the light lists are made, before the
  shadow maps' pages are marked (`render/encodeLights.ts`), and `litPass` once the lit pass is bound
  and its view written, before it draws (`lightSurfaces`) — at both the lit image's resources
  resolved just before, as the frame's own read of them (`heldDirectLightResources`) —; `beforeFog` once the indirect light is
  composed, before the fog's volume is built (`render/preLight.ts`), the sampled lighting's passes
  there before the sun's light pattern the fog's volume reads by the table's order;
  `depthPyramidBuilt` once the depth's pyramid is complete and the suns' contact shadows are drawn
  over it, before the sky light's occlusion, and `skyLightWritten` once the sky light's read uniform
  is written again with the image's occlusion, before the indirect light (`encodePreLight`);
  `lightsPushed` once the light buffer is pushed and the image cut at its fills, before the
  transparents' groups are bound (`prepareLighting`);
  `preLight` at the head of the pre-light step, after the direct lights and the transparents' front
  pass (`prepareLighting`); `underTransparents` over the lit image, the sky and the fog on it, before
  the transparents (`drawOverLit`), and `overTransparents` once they are on it, the translucent light volume's spheres there over the density volumes by the table's order; `beforeSky` over the
  lit image once the hair is lit, before the sky, the fog and the transparents
  (`encodeSurfaceLighting`), the translucent light volume built there before the subsurface
  scattering by the table's order, the view's subsurface settings read once at the head
  of the lit image whether a code arrived or not; `overImage` over the composed image, among the debug views
  (`encodeOverImage`), the hair strands' under the sampled lighting's and the sampled lighting's
  under the subsurface scattering's by the table's order, and `overImageLate` once they and the
  shadow maps' views of what the projection drew lie on it, last of what lies over the image: the
  debug views that belong to no module (the shadow maps' statistics and casters, the sorted
  translucency's figures, the clouds' maps, the light grid, the translucent light volume's table, the
  global field's page statistics, the two atlases, the surface atlas's and the probes' views), the
  session's store of the view probes' settings made right after it where no image made it before,
  as those views made it before they moved; `markedLayers` among the transparents'
  layers the sun's page marking reads, their groups
  bound over the lights resolved ahead of it, before their front pass (`encodeMarkedLayers`), and
  `inTransparents` within the transparents, after the layers drawn under the water and before those
  drawn over it (`encodeBlend`) — at both the lights' key the transparents are lit with resolved
  just before (`heldDirectLightResources`); `afterToneTable` once the tone table is baked, before
  the transparents are selected, the bounce's added stage cleared ahead of it
  (`encodeToneAndHair`); `afterSkyTraced` once the sky lit by rays is added to the lit image, before
  the translucent light volume is built (`encodeSurfaceLighting`); `beforeLayers` once what the image
  held back for the water is laid, before the distortion and the translucent layers (`drawLayers`),
  and `afterLayers` once those layers are composed, before the cloud tracing's debug view
  (`encodeBlend`). A row's code chooses
  at each of its points whether it draws there (the volumes' composition, under the transparents or
  over them; the hair strands' composition, before the layers or after them).
- `askPassSlots`, the last ask of a frame's entry (`askFramePipelines`), fetches the code of each
  row the image wants (`PassSlot.wanted`, a superset of what the code draws or writes), and has
  each row the image wants whose code arrived — never one it does not want, whose code another
  session or an earlier view loaded: a raw view rigs no probe; what such a row holds is given back
  by its release — ask the programs its next image binds (`PassSlotCode.ask`, the
  decals' programs of every decal of the scene, the water's own programs and, once they landed,
  its subgroup tile list, the fog's volume's pipelines once the image builds it), as the entry asks the renderer's own (`askSlotPrograms`): a code that
  arrived by the preparation's end has them made for the first image — one that arrived after the
  preparation's last ask asks them once more at its end, which waits for them too —, one that
  arrives after it holds the frame that binds them on them, as any program a frame binds. What is known ahead is
  made ahead, what is not is swapped in, never waited for with a frozen image:
  - at the preparation, the round is tracked on the compile ledger as one the frames wait for, so
    the first image waits for the code the world's options want; a round refused settles, the
    refusal told on the world's error channel, and the first image draws without the row;
  - after it, no frame waits: the image draws on without the row while its code is on its way, the
    round tracked as a program swapped in, which a page's read waits for (`swapsSettled`: a flush,
    a capture's landings) so the image it reads is drawn with the row; the code's arrival, whichever
    round brings it, moves the view's resources (`CAUSE.programLanded`), so a view at rest draws
    again and the frame after takes the row in. A refused round is told once per round, as every
    family's (`onDemand.ts`); while its pause runs (`resting`) no round is asked and nothing waits
    for it, and the first entry after the pause asks the next.
- A capture knows its view at its call: `captureAside` asks the rows that view wants before its
  first image and waits for their rounds (`passSlotsArrived`, the families' one wait,
  `familiesArriving`): a code refused within its pause is not waited for, a round refused is told,
  and the capture draws without the row; its session's close ends the wait.
- While a code is absent, the lit program's resource a row fills (`fillSlotResources`) is none and
  its stand-in is bound — the lit program does not change, its key reads no row's code: the swap is
  the bind alone —, its history owes no settling (`slotsSettling`), and its metric is `null` until
  an image of the view passed the row's point, then as the row reads it for a view that draws none
  (`PassSlot.idleMetric`, `slotMetric`): one rule whether the code arrived, in this session or
  another, or not.
- The sampled lighting's row fills the light it leaves the local lights' pass (`fills`): none while
  its code is absent or after its stop, else the light its code last left the view, which its
  `litPass` point writes again for the image; the lit contract's sampled cuts are on only once that
  code lit a pass (`sampledLightsKey`): while it is absent, and from its stop until it lit again,
  the lit passes walk the lights. What a
  code leaves the other owners (the samples the shadow maps' marking reads, the fog's volume) is a
  record of its read side, none while it is absent; what they call inside their own passes (the
  translucent light volume's cells, the hair strands' draws the sampled lighting lends; the strands'
  shadow over the surfaces the shadow maps' projection binds, which the strands' code lends) it
  lends as it loads.
- Shader text another owner's program reads, bind entries and stand-ins stay with that owner, never
  with the row, so no program changes, or waits, for a code being absent. A row's per-view state is
  kept by its code under the view's key (`viewState`, counted by `viewStateBytes`) and released with
  the view; a view parked or let go gives back what each arrived code holds for it
  (`releaseSlotViews`, `PassSlotCode.releaseView`), a row that keeps nothing by view doing nothing.
- The lit program's switches of the view uniform (`MODEL_SWITCH`) a row's code turns on
  (`PassSlotCode.switches`, `slotSwitches`) are none while it is absent: the lit program's stand-in
  path, its key unchanged. What a row's code copied for the CPU is mapped once the image is
  submitted (`PassSlotCode.submitted`, `slotsSubmitted`).
- A row's term of a quiet view drawn again (`PassSlot.term`) is its code's answer
  (`slotDrawsAgain`, read by `drawsEveryImage`), none while its code is absent; the classes a census
  let go are pruned from what each arrived code keeps on the device (`pruneSlots`).
- A row's module stopped (`Engine.releasePassSlot`, `releasePassSlot`): all its code holds of the
  session — every view's — is given back (`PassSlotCode.release`), retired with the image that may
  name it, and every view is drawn again once where it held any; nothing where its code never
  arrived. Its start is its life's: its word written, every view drawn again once
  (`Engine.passSlotStarted`, `passSlotStarted`: the word is no revision a view's hold reads, so a
  view at rest draws the row again without the camera moving) and an image asked, the frame's entry
  asking the code where the image wants it.

The renderer's chunk never holds a row's code: `check:bundle-size` refuses one of its sources there
(`scripts/build/not-in-renderer.ts`) but the row's door and its read side. The rows: the ambient occlusion
([Ambient occlusion](ambient-occlusion.md)), the path tracer
([Path tracer](../sdk/path-tracer-and-its-denoiser.md)), the density volumes
([Density volumes](../sdk/lights/density-volumes-voxel-grids-and-the-volumetric-shadow.md)),
the decals ([Decals](../sdk/material-graph/decals.md)), the debug views over the image that belong
to no other module, the instruments' (`modules/instruments/`, [Modules](modules.md): the shadow maps' views of what the
projection drew stay in the renderer, which a census shape draws), the sampled lighting
(`modules/sampledLights/`: the lights' power, its samples, the fog's volume, the lit surfaces and
the nearest translucent layer, its debug views), the subsurface scattering
([Subsurface scattering](subsurface-scattering.md)), the thin water
([Thin water](material-graph/thin-water.md): its passes and their own programs; the
blend program's water stage, every predicate the frame reads of it and the camera's place against
it stay in the renderer, `modules/water/engine.ts`), the hair strands (`modules/hair/`: their
visibility, lighting, composition, shadow over the surfaces and debug views; the words, tiles,
voxels' texts and debug lines the renderer's own passes bind stay in it, behind their part doors; the temporal
pass's patch of the strands' velocity — its three programs, the layout of the strands' group and
its rule — stays the temporal pass's, made only where the strands' code asks it, at the frame's
entry of an image that may draw them, `askStrandsVelocity`, or where an image patches them), the
fog ([Fog](fog.md): the volumetric fog's volume — its lights, static and traced terms, voxelisation
and sun light pattern — and the fog spheres' plan, lists and sky term; the volume itself is
built inside the renderer's encode of the fog by the call the code lends as it loads,
`fogVolumePass`, and the cubemap, the view block, what the programs read the fog through and its
stand-ins, the height fog's pass and the fog drawn into textures of its own stay in the renderer,
`lighting/fog/`, `render/encodeFogVolume.ts`).

## An image that fills, cut at its fills

An image mostly redoes a bounded share of the world's work. A fill does at once what images
otherwise spread or never do again: the world field composited whole (its first composite,
its resources made anew, its settings changed, too many regions) or every shadow page of a view
drawn into a cache that holds no frame of that view's (its first fill, the first after the cache
began again — wholly, or for that view: a descent budget raised past its raster, a raster skipped
while the shadows' tessellation compiles, a plan dropped, its sun's clipmap made anew after the
images of other views left it unasked past `shadowCacheMaxLightAgeSinceLastRequest` (a cube
capture's faces, a mirror long out of sight), `PagedShadowCacheManager.restart` —, or a view's first image
beside views that kept theirs: a mirror drawn before the main view, a second pane — each view keeps
its suns' maps, `PagedShadowCacheManager.hasPreviousFrame`). Added
to the rest of the image in one command buffer, fills can run past what the system lets a command
buffer hold the GPU — macOS ends it (`kIOGPUCommandBufferCallbackErrorImpactingInteractivity`) and
the device is lost. A fill therefore ends its part: the image is cut after a field composited whole and
before and after shadow maps drawn from nothing (`encodeDirectLights`, `src/frame/render/imageCut.ts`)
— up to four command buffers, the shadows' fill alone in one —, all encoded first, then submitted
one by one in order with its last part (`cutImage`, `takeImage` in `src/frame/render/encoder.ts`).
Every write the encode asked of the queue lands ahead of the first part, as ahead of the one buffer,
and the commands run in the order they were encoded: the image is the same. A part the queue does
not take stops the image there; an image abandoned drops all its parts. The cut follows the work
encoded, not the view's state: an image that fills nothing — a view still loading or not — is one
command buffer, and a world that has composited its field and drawn its shadows once in each of its
views submits one an image until that cache begins again (above), whatever its sun does (a sun that
turns draws its own maps again, the cache keeping its frame). The field's debug settings that composite a clipmap whole at each of its
turns (`worldFieldPartialUpdates` off, `worldFieldForceFullUpdate`,
`worldFieldForceRecacheOnStreaming`) make every image that composites one a fill, cut
after it: a submit more an image, beside the whole clipmap's work the setting asks.
`FrameMetrics.imagesCut` and `imageCutParts` count the images cut and their parts.
