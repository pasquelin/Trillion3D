# Thin water

**Thin water** (`modules/water/`, `isWaterGraph`, `VisMaterial.water`). A lit surface whose
graph wires a water output is a blend item of rank class `WATER_BASE` (`waterRank`). Blend passes
skip it except two (`drawBlendRuns`, `water: 'only' | 'with'`); the front pass draws it
(`GRAPH_FLAG.water`); `encodeWater` draws it at the head of `encodeBlend` (`passes/waterPass.ts`),
the `water` family's code behind its row of the pass slots (`engine.ts`, `WATER_SLOT`, at the
`inTransparents` point), fetched by the first image
that may draw water (`waterWanted`) and drawn without meanwhile, as an image whose water's programs
still compile; its own programs (the copies, the mask, the tiles' kernels, the sun's shadow draw) are
asked by its code (`PassSlotCode.ask`), the blend program's water stage and pipelines staying in it:

1. scene depth copied, water drawn into the copy (`fsWaterDepth`, `thinWaterDepthPrepass`; without it, only where a fog lies behind the water);
2. scene linear depth (metres along the view, `writeDepthRow`: orthographic views too) at `thinWaterRefractionDownsample` (`passes/waterPassWgsl.ts`);
3. 8 by 8 pixel tiles holding water, marked then listed in Z-order (`passes/waterTileWgsl.ts`);
4. scene colour, for listed tiles alone where the refraction mask limits what is read;
5. refraction mask (`fsWaterMask`: distance, Fresnel and depth cullings, packed with a water flag), where a
   culling holds a range (`waterMasks`): no target is made for it else;
6. shading (`fsWater`, no blend): forward lights split into diffuse share under the base material's
   coverage and specular share, ambient, `waterVolume` (on the bilateral read of the copy's depth, at the pixel, then where the refracted ray meets the scene, `waterMet`; sun = forward directional light), fog;
   writes water normal, roughness, reflectance and flag beside (reflectance and flag as the bytes of
   an integer target, `rgba8uint`, `waterSpecularBytes`: the shading's five targets hold in WebGPU's
   default 32 colour bytes a sample);
7. water velocity (`waterVelocity`, `csWaterIds`), then, where a temporal pass draws a display larger than the image, the bed's
   own over it (`encodeBedMotion`, `waterBedMotionWgsl.ts`), on the listed tiles;
8. where a filter lays a shadow on it (`waterKeepsSun`), sun kept apart: the walk of the lights leaves it out
   of its sum (`declaredLightingApart`, `sunApart`), lit once, and the shading writes it to a fifth target,
   in-scattering too. No other image has that target, nor the pipelines that write it, compiled when a
   filter first asks and the sun lit with the water meanwhile;
9. where `thinWaterPagedShadowFiltering` is on, sun shadow (`encodeSunShadow`, input `water` of
   `waterSunProjection.ts`, then `fsWaterSunShadow` multiplies the separated sun by the forward
   sun's mask layer, `Zero, Src`);
10. composite (`fsWaterComposite`, `One, SrcAlpha`): separated sun, shadowed, and surface reflection
    (`surfaceReflection`), faded in over 50 cm above scene, dimmed by fog;
11. water depth copied over the scene's.

Tiled (`thinWaterTiledSceneColorCopy`, `drawsOverTiles` in `passes/waterFrame.ts`) the scene is not copied: the bent ray may
read as far as the image's edge, so tiles grown by its reach would be the whole view. The water reads the lit scene and
its depth where they are, is shaded in `sceneColor`, and is laid back. Same image; what changes in the steps:

- 1: water drawn alone into a cleared depth, tiles listed (3), scene depth laid (`fsWaterDepthLaid`) on them and on
  each tile beside (`tileGrown`), which the shadow upsample and the derivatives read;
- 2 and 4: none; `water.filters.w` is 1, `waterFourDepths` turns the scene's depth into metres at the read;
- 5, 7, 11: over the listed tiles (`csWaterTileIds`, `waterTileVelocity` for 7);
- 6: shaded colour laid on the scene over the listed tiles (`fsWaterColorLaid`), a pixel the water did not shade left;
- with a fog, a haze or the loading mist over the sky (`encodeSkyFog`): the listed tiles are kept in `sceneColor` first. The fog of
  the sky behind the water is laid on the lit scene itself. Step 6 then lays back, as it was, what no water covers.

Past three quarters of the view's tiles (`WATER_WHOLE_QUARTERS`) a draw is one triangle over the view: a tile costs
its 64 pixels, some 16 helper pixels on its diagonal and 6 vertices.

Whole copies stay:

- without the depth prepass, or with the copy at half size;
- with a fog over the surfaces behind the water (`thinWaterUnderwaterFogWhenCameraIsAboveWater`);
- for a camera the surface may cross: the clouds are laid on the copy;
- where the rectangles about the waters cover more than a fifth of the view (`TILED_SHARE`, `waterRectShare`): one copy then costs less.

The texture of the copied depth is made at the first whole copy and given back `IDLE_KEEP_IMAGES` images after the last
(`holdDepthCopy`): a camera in and out of the crest makes nothing again. The memory budget counts it all along
(`waterBytes`, `waterUnmadeBytes`): the image that makes it asks nothing more of the pools.

Away from the grown tiles the water's depth holds the far plane, or water the scene hides: a reader takes water for what
is nearer than the scene, never for what differs. `waterTileVelocity` is asked after the first image, where an image can
dispatch it (`waterTileVelocityWanted`); until it lands `waterVelocity` writes the same vectors over the view.
`tileMask`, `tileList`, `tileGrown`, `tileDraws` and `tileDispatch` (`WaterTargets`) are the one list of water tiles.

With the camera out of the water (`waterViewOf`, stage `after`), the sky is laid before these passes, which cover and refract it, and
the fog, the haze and the clouds after them (`encodeSkyAndClouds`, `encodeAfterWater`). A pixel no opaque surface drew has a surface flag of 0,
the sky's and the water's before it alike: `view.reflection.z` (`writeWaterLaid`) has the fog tell them apart by the depth, and
`frame.hidden.z` the marched haze. An image without water reads no depth there.

The image lays its fog up to the water alone. The pass that copies the scene lays the rest on the sky (`fsWaterFogCopy`, `waterFogCopyWgsl.ts`):
the fog without end less the one up to the water, over the tiles that hold water and have a pixel with no surface (`waterSkyTileVertex`). The haze and the loading mist up to the water are taken out of
the sky so. Where the fog is drawn into textures of its own, the copy keeps the share of the sky that is left (`water.fogs.x` 2), the water writes
the sky's share of its colour beside its reflectance (`SKY_SHARE_WGSL`, a variant of the shading, `WATER_SKY_SHARE`), and `fogSeparateMain` lays the fog without end at that share.

Refraction: the bent ray is followed under the surface on the depth copy (`waterWayWgsl.ts`),
`thinWaterRefractionStride` at a time (6 pixels of a view 1080 high), in `thinWaterRefractionReads` places at most (12): a level bed whose shift is under a
stride takes one read. On the image the way is a line: a place whose four depths all lie behind the ray, by more
than three quarters of what it sinks up to the next place, is gone by on them alone (`waterFree`), without the surface's depth there nor the weights; the first place that is not so and the end are read whole. Where the ray comes out a little behind what a place shows, it met that thing or passed behind it, close to
its edge: up to four more reads, once a ray, tell which and where (`waterEdge`). A way of more than eight strides, or of more than the places it may read, first looks at the depth pyramid once (one to four cells of its
nearest depths, `waterClear`) and goes at once as far as nothing can stand before the ray: the pyramid holds this image's
opaque scene, without the water; one that folds the see-through surfaces in (`hizFoldTransparents`), or a device that does not
grant it to the forward programs, leaves the ray followed place after place. So does a way that crosses the screen rectangle of hair
strands that wrote the scene's depth after the pyramid was built (`WaterParams.strands`); the rest of the water keeps its look. Where its end is hidden, by an object that stands out of the water or in it, the bed there is unknown: eight more reads
at the most find one to stand for it (`waterBeside`). The bed beside the object is taken first, at the depth aimed at, on its nearest side (`waterAside`), no
farther than 24 pixels of a view 1080 high, whatever the stride, nor than the way back along the ray; behind a wider object it is the last place in sight along the ray. It stops on the first thing it meets, so an object standing in the water is drawn once,
bent at the waterline. A place whose depth is nearer than the level surface's own there is above the
water, and is never read. A place with no bed, past the end of one, gives no depth to aim by: the ray goes on to where it was aimed
and shows what lies there. The light the surface reflects is taken off what lies behind, by the share the
composite adds; with `thinWaterReflection: 'disabled'`, or in the view of the indirect diffuse light, which adds no reflection, nothing is.

Layers' pass: an image whose only see-through surfaces are water opens no layers' pass (`drawnByWater`), whether `thinWaterSteadyBed` is on or off. The
pass would clear its targets and compose nothing.

Steady bed (`thinWaterSteadyBed`, off by default): bed motion and bed samples, below, run only where this setting is on. Off, the water's
shading is the variant that reads the bed between four texels (`WATER_STEADY_BED`), the history update and the rejection are the plain programs, and no
pass nor texture of theirs is made (`waterPlaced` gives 0). Turned on, the water keeps the plain variant until its own is compiled; turned off, the
next image makes its targets again without the bed's normals and vectors.

Bed motion: a ripple bends the way to the bed anew at each image, so the bed slides under a still camera. A history that follows the
surface keeps the bed's old edges under some display pixels and shows the new ones under others: dots. Where more than half of
the bed's light reaches the eye (`WaterVolume.bend`), the vector goes to where the last image drew the same point of the bed. What moves by itself there brings its own motion: its vector is
kept before the water's covers it (`encodeWaterMovers`), in the images where something moves (`velocity.movers`).
The surface that showed the point then lies a little aside, and leaned otherwise: its normal is read again there, three times at the most, until
the place stands. Read once, the vector fell short under each ripple, and the history drifted off the edges image after image.
The shading tells the index in the water flag, a byte it wrote already: 1 to 127 there, 255 where it tells none (`waterFlag`); the pass keeps the water's normal, a word a
texel, from one image to the next. It adds no colour target. Nothing runs, and nothing is held, without water, without a temporal pass, at the
display's own size, or without the water's depth pass (`thinWaterDepthPrepass`), which alone tells the bed from the surface; `thinWaterVelocityOutputPass: 'none'` turns it off with the rest of the water's vectors.
What moves gives its motion to the texels beside it too, the four about it, where it does not pass behind them. What floats or flies
over the water gives the bed none.

Bed samples: the bent ray ends between texels of the scene's copy. Read between four, an edge shows twice, one drawn pixel apart. The
copy and the water share the image's jitter, so the two stay in place image after image and a larger display shows stairs. In an image
drawn smaller than its display (`waterPlaced`), the shading reads the nearest texel alone (`waterNearest`) where the bed is most of the
light and ripples do not part the places texels side by side are bent to by more than a twentieth of a texel. Past a tenth the read is
between four again; in between, a share of each (`waterSole`). It is one gather with other weights, no read more. The bed is read once the
light that enters the water is known, so the share it holds of the pixel is worked out once (`waterShownBed`). Ripples make texels beside each other skip or repeat a place of the bed,
and the history, held to the colours about the sample, would lose its edges. How far they part comes from how the surface's normal turns
over the quad and how deep the bed lies (`waterTurned`): level water reads one texel at any depth, at the edge of a stone too. It says how far off that texel lies in the length of the normal it writes (`samplePlaceWgsl.ts`), in sixteenths of a texel. The
temporal pass's history update has a second form, `placed`, that moves its kernel by as much, from the word of the scene colour's buffer that
lies beside the colours it reads: no texture read more. There the kernel
is held wider, 2.2 history pixels a rendered one at the steepest (`TOLD_SLOPE`): the water bends each pixel's samples to places of its
own, too few a cycle under a narrower one to weigh alike from one pixel to the next.
The bed alone lies off the texels' centres: a rock, a board or a pane was sampled at them. A pass before the update (`placeHoldWgsl.ts`)
holds the bed at its centre where one of the nine texels about it shows no water or is bent by a glass, in a still image too, and where what the layers do to the
scene changes over the nine by more than a hundredth. It reads the light they add, their transmittance and their modulation, and the tint and
the value of the layers that act on the display (`displayFilter.ts`), so every blend mode counts; under a pane all alike the bed moves as in the open. Reads a rendered texel, shared by its tile of 8 x 8: 1.6 of the normals;
where a place is told, 1.6 of the image and of each of the layers' four targets if the image draws layers in them, 1.6 of the glass's offsets if it bends
the scene. Layers drawn smaller than the image cost four times theirs. An image that draws no layer runs a smaller program that reads none of it
(`placeHoldOpenShader`). It lays the place, the centre where the bed is held, on that word of the update's buffer (`toldBits`).
What is laid on the lit image itself after the water is unknown to the pass: the layers composed before a depth of field, those drawn by
rays, the hair strands, the clouds where the eye stands above their base. An image that lays one makes the next image's water read between four texels, no place told (`laidOverWater`).

Beside what hides the bed the bent ray aims at, the bed next to it stands for it (`waterBeside`): the pixels of a row across the ray all
read one place. A shift of the pixel along that row changes nothing, so the place told takes the image's own shift out along it
(`WaterParams.jitter`): else each column of the display keeps the images shifted its way, and the bed stands in teeth. No read is added.

Where a see-through or a display layer begins over a bed that ripples slide, the history of a texel follows the water's surface, or the
layer that covers it, so the layer's outline stays straight, however far the ripples lead that history. In an image that draws layers alone, a texel of the bed reads its vector; where the bed moves, the depth
once under a camera that moves, and two more where a layer moves by itself; then two to four bilinear taps of each of the layers' targets where its history lies aside, past the ten by ten texels its tile of 8 x 8 read.
A veil that thickens evenly, by some 0.5 % a texel at the most along an axis, 0.35 % along a diagonal, is no edge: the bed keeps its motion under it till it has changed by 3 % where the history lies. Under a steeper one its history follows the surface. A texel whose vector is written again reads one more, with five of the depth beside something out of the water. After an image that laid something the pass cannot tell, the bed's own motion is not drawn: the history follows the surface. Nor is it before the pass that holds the bed is compiled, nor under a diagnostic view of the temporal pass.

A glass that bends the scene takes the bed of another texel, which lies off that texel's centre as well: it samples the scene as far the
other way (`distortedScene`), unless a texel read there or without that shift shows no water. A rendered pixel it bends takes one read of
the normals, and three to eight more where the bed lies off the centre. The fog laid after the water changes too little from one
pixel to the next to show.

The water asks for that form and that pass, which compile off the frame; before they land, and in every other image, the read is between
four texels. With `thinWaterRefractionDownsample: 2` the read is between four texels too, and the water says that it shows its bed
(`waterPlaced` gives 2): the update then keeps the history of a pixel no sample falls on. A scene without this water compiles and runs the
first form alone. No texture and no buffer is added.

None of these passes is encoded for an image whose camera sees no water (`waterShown`): the box of each
surface, grown by its waves, against the frustum on the CPU, read for the image to draw. A surface that bones,
a morph, rewritten vertices or a material's offset may move past that box counts as seen. The front pass
goes too where every transparent is such a water. The targets and programs stay ready for the image the
water enters in; the caustics follow the floor they light, not the surface.

Reflections: `waterFrontOf` asks the settings for the front layer (`resolveReflections`, `water`),
traced at every level that traces, in blocks of the water's own side, with the reconstruction and
denoising its settings leave on (`ReflectionSettings.frontBlock`, `frontReconstruction`,
`frontTemporal`, `frontBilateral`, `frontSceneTraces`; the second layer's flags ride in
`reflectionView.scene.w`, its block in `grid.w`, read by `reflectionBlock` and `reflectionDone`
through the pipeline's `REFLECTION_LAYER`). With the denoising off, its default, nothing averages the
rays: a hit is accepted at the middle of the noise (`reflectionEdgeNoise`), never by a draw a pixel, which
showed as grain. The far march (`reflectionLinearTrace`) starts at that middle too, and looks once more where the ray went behind a
surface and out past its edge within one step: the crest of a far hill shows no band. Water code and the four `BlendGraph` outputs
exist only in a scene holding water (`BlendProgramSetup.water`). Coefficients are per centimetre:
depths are metres in the world, centimetres in the law (`WATER_CM`).

Exclusion volumes cut the surface: in a world holding one, the water programs are a variant whose
`fsWater` and `fsWaterDepth` discard a fragment inside a volume that excludes its body (the item's
rank, handed by the vertex stage in a spare lane of its extras, whatever else the program reads; the
volumes' table is the water group's binding 10 and grows to what the world holds, no volume or body
left out). The front pass draws the water's items apart in the same variant, with the table in its own group. The programs are rebuilt through the one blend rebuild (`followWaterExclusion`, `buildGranted`) when a volume appears or goes. No volume: the texts and layouts are the default's.

One time moves the waves, the ripples and the caustics: `WaterSurface.time`, which `setTime` hands to
the phases of the wave model. `clocked` (`physics/worldPhysicsState.ts`) sets it at each frame of the
world: the running session's drawn time, whose waves buoyancy reads, else the seconds the water ran
alone (`runWater`), the world clock's seconds times the simulation's scale. A session that opens takes
that time on, and leaves its own as it ends. `waterFrame` asks the next frame while a view shows the
water move (`modules/water/sight/waterSight.ts`: a drawn mesh, in a frustum, with a crest or ripples that
slide). That code is the `waterSight` family, which the first frame of a world whose water moves
(`waterMoves`, `modules/water/world/moves.ts`: a crest, or a thin water whose ripples slide) fetches;
until it lands, or while it is refused, `waterSightOf` (`worldParts.ts`) says that water is seen, so
the first image moves it. A water nothing moves asks no frame and fetches nothing. The frustum is a view's, or the one a planar reflection the main view sees is drawn from, cut
at its plane (`Engine.mirrorSight`, `planarReflections/mirrorSight.ts`). A mesh that casts counts out of every view while the shadows run, a shown light casts and one of its
materials does (`materialCasts`); an instanced mesh counts in each view while it shows a placement.
The time the page reads runs at each frame lived, asked or not (`WaterSurface._ahead`). The waves and
the ripples drawn stand at the last time a view showed them (`_drawnTime`), so a still view without
the water draws nothing; the first image back takes the current time (`drawWater`). The light patterns stretch the box to the
floor only under a shadowed sun that falls by `CAUSTIC_LEAST_FALL`, `planCaustics`' own bound. A thin water
without `waves` is read as a flat surface at the top of its box, one an item (`carriedBy`,
`modules/water/waterWaves.ts`); its time is the world's flat water's (`SceneLink.flatWater`), the same
one, and `hold` tells the world the first image that draws its ripples. A placed model's row names
no node of the world (`blendNodeOf`), so its water has no such surface. `placeWaters` (`ripplePlan.ts`)
gives the four rest levels of a view to the waters in its frustum, the waves first, then the nearest,
each keeping its place until another is clearly nearer. A placement
whose pages all blend casts nothing into the shadow maps (`castsIntoMaps`, `rootWords.ts`): waves that
move it stale no shadow page.

Caustics (`thinWaterCaustics`, off by default; `modules/water/caustics/`) are read by the sun's pass
where it lights a pixel (`causticsReadWgsl`, `ContractKey.caustics`): its sun's share, once past
its shadow, is multiplied by one read of a map. No pass goes over the image and the suns' mask is not
rewritten, so it stays held while only the waves move. A program without the key is unchanged. The
projection plans them for its first sun (`planCaustics`), on the CPU: the
nearest water the view shows, with waves or, where it has ripples, without. Its meshes that touch are
one basin; the four nearest basins of its level share one box and one rectangle of pixels
(`gatherBody`, `causticBasins.ts`). A basin that has its place keeps it until another is clearly
nearer (`keptRank`). The read tests the basins' feet last, where a pattern is due, so the dry ground
between them reads none and no texture. The map is
two 512² windows of the rest surface round the camera (`rgba16float`, four levels), the far one three
times wider, each with room for the pattern at four depths in its channels. The near one is 12 m wide
and doubles its area in steps as the eye leaves the water, so its texels follow the pixels.
`csCausticMark` reads one pixel in 64 of the rectangle, another at each image, and marks the depths
and the windows the floor in view lies between; `csCausticList` writes them as two indirect draws,
each depth kept for 128 images once seen, so a thin object's pattern does not blink. Each
is one strip grid of 256 × 256, 131,072 triangles, additive, over four samples; a floor that crosses
every depth in both windows takes all eight, one of a single depth two in each window. `causticLanding`
moves each vertex by `WAVE_TERMS`, refracts the sun at its normal and follows the ray down; a pixel
receives the area its light crossed over the area it falls on. A wave under four quads long fades out
of a window, and is gone at two and a half: the grid would show as facets. The first area is taken
where the sun's rays cross the rest plane, so the mean stays 1. A floor point is carried back along
the mean refracted ray before it is written or read: two depths then differ by the waves' slope
alone, and blend without a double image; the contrast two blended depths lose is given back. Waves
that stand still draw every depth once, and the map is kept; a map is drawn again only when a word it
reads moved. The read takes the
level the pixel's footprint and the sun's disk ask for. The map and its samples weigh 14 MB a view. They are
given back when the setting goes off, when the view closes, or a second after the world's last water left
or `thinWater` went off, with all the water holds (`followWater`): its targets, the ripples, the masks of
its sun. A water back within that second finds them in place; water out of the image keeps them for its
return.

Out of the image, a water costs no pass but its shadow's. Where every surface the transparent pass draws is a water the
camera does not see (`onlyWaterUnseen`), `prepareBlend` leaves the transparents out, and the image is
encoded as one without them. The translucent light volume keeps a history, so it stops a little later:
once the water lies eight of its cells past the image's edge (`volumeRests`). A water that comes back then
finds the volume started before it shows. On a turn faster than that, the first image marks the probes of the
cells it uncovers and traces them as it would had the volume never stopped: all that its queue holds,
at half their side once the budget is spent, from a cache of its own or from the world's. Those cells
have no history in either case. A pane, the fog or a density volume keeps every one of these passes, and
the shadow a water casts through its object's own map is still drawn (`transparentsReady`).

In the image, a water that alone reads the translucent light volume has only the cells about it made: those of
the rectangle about the waters, grown by the cells their light is made of (`cellsAbout`): the one a read mixes, those the filter averages, two for the history. The volume's passes
run over that window alone (`gi.window`), as do the marks of the probes the cells read; the filter averages no cell outside it, and a cell takes no history
from beyond the window of the image before (`gi.past`). A pane, the fog or a density volume has every cell made.
The tiles that may hold water are bounded in the same way: the marks run over the rectangle about the waters drawn
(`waterTileRect`), not over the view.

Fine ripples (`thinWaterRipples`, off by default; `modules/water/ripples/`) are normals alone. The
`water` family's code makes their images once, on the GPU (`csRippleImage`): two layers of 256²
half floats with every level, the slope of the graph's own tiling gradient noise in three octaves,
and its square. `rippledSurface` reads the two at one point, slid by the water's time
(`writeRippleSlide`, in doubles), at two widths whose ratio is no fraction, and turns the normal; the
square a level lost widens the roughness. The water's shading and the front stage, which the
reflection is traced from, hold it as a variant of the blend programs (`BlendVariant.ripples`), the
images in group 3. The caustics' draw reads the same images in its vertex stage, at the level whose
texel is a quad of the grid: floor and surface share the slope to the grid's resolution. A
quiet view is drawn again only when the water's time moved and it shows the water or its lit floor
(`ripplesMoving`). Cost: two trilinear
reads, four times anisotropic, a pixel of water; 1.4 MB, given back when the setting goes
off, or a second after the last water left.
