# Temporal antialiasing

A temporal upscaler (`taa/`): jittered image, motion derived from the visibility buffer, history
update with shading rejection, spatial anti-aliaser before the update; all compute dispatches, one
update for every render scale. The pass runs on every frame drawn; history resets only on a camera cut:
the camera's `temporalRevision` moved, another camera or projection, or the camera put elsewhere by
its pose — its eye past 100 m (across its axis for an orthographic one) or an axis turned past 75°
since the last frame entry (`camera/cameraJump.ts`) —, which drops every history of the view at once.

A still view is drawn until every history pixel holds its most samples, 16 at the display's
resolution and 4 at twice it (`taaConverged`, `historySampleLaws`), and its history has forgotten
the view before as a history of one does (`taaForgettingImages`: a still image weighs one whole
history, [A still pixel's longer reach](#a-still-pixels-longer-reach)), then held (`taaConverging`,
`frame/loop/hold.ts`); a session opened with `drawConverged` keeps drawing. An image whose offsets
sway with a moving clock is not still (`imageStill`): its history converges on nothing while that
clock runs, and each of its images is drawn for the clock (`graphsAnimated`), not for the history
(`offsetsMoving`); the clock stood, the history converges on the still images.

The level (`off`, `low`, `medium`, `high`, `max`, `taa/levels.ts`) sets the kernel, flicker rejection,
spatial anti-aliaser, history resolution, resurrection and reprojection by a field. Flicker rejection,
resurrection and reprojection field are each a setting (`temporalShadingRejectionFlickering`,
`temporalResurrection`, `temporalReprojectionField`: `level` (default), `on` or `off`, `taaKnobs`);
changing the last two remakes the history. A level without flicker rejection skips its measure; the
anti-aliaser's pass runs at every level, browsing edges only where the level runs it. The thin
geometry detection (relaxes the history under sub-pixel geometry) runs where `temporalThinGeometry`
(`world.temporal`, off by default) asks, at any level but `off`, and in the analysis views, the
shading analysis then on the render texels ([The analysis grid](#the-analysis-grid)); changing it
restarts the history.

## The history

(`historyShape.ts`, `historyFrames.ts`, `historyTargets.ts`.) A history is a few frames, each a colour
and its validity at display size times the level's percent (`levels.ts`: 100, 200 at `max`), rounded
up; past the device's widest texture it is made at display size (`historyFactor`). Targets are storage textures; the 11-11-10, 1- and 2-channel 8-bit and 16-bit
formats are storable only under `texture-formats-tier1`.

| Target                                  | With `texture-formats-tier1`                     | Without       |
| --------------------------------------- | ------------------------------------------------ | ------------- |
| colour (history's and resolved image's) | `rg11b10ufloat`                                  | half floats   |
| validity                                | `r8unorm`                                        | `rgba8unorm`  |
| shading history (on the analysis grid)  | `rgb10a2unorm` (reprojection edge in the 2 bits) | `rgba16float` |
| anti-aliaser's target                   | `rg8uint`                                        | `rgba8uint`   |

(`historyFormatsOf`, `session/gpuDevice.ts`.) The LDR luma the anti-aliaser browses is an `r8unorm`
storage texture where the device has `texture-formats-tier1`, else a byte a texel of a buffer. The
update dithers the colour to the format's precision and cuts it to the format's bits before it is
stored (`ditherIntoFloat`), in 32 bits whatever the program's precision — a 16-bit program makes its
last blend again in 32 bits and converts the cut value, which a half float holds: WGSL leaves the
rounding of a conversion to a narrower float, and of a 16-bit add, to the device, so the store is
handed a value it holds as it is and every device keeps the same colour. The depth of field's
history does the same.

The colour's rounding and the shading history's draw by the pixel and the image's draw index
(`view.draws.x`, `guideDrawOf`): the noise clock's, or one more an image where a session freezes its
temporal sequences. A history moves a step of its format toward the image only where a draw passes
one less the image's share of that step; a pixel meeting the same eight draws every eight images
stopped short of a still image — at the image's whole weight, 1/16, six pixels in ten a step or more
— and stayed there (`historyDraws.test.ts`).

A history pixel that slides under `OWN_TEXEL_SLIDE` (2⁻²¹ of a pixel an image; a still vector
decodes to some 1e-10 of one) and is not resurrected reads its own texel of the last frame, one load
of colour and one of validity (`historyAt`), where the five-tap Catmull-Rom took ten filtered taps:
at a texel's centre its other taps weigh none and its centre tap is the texel, the same read bit for
bit where that centre is exact (`historyAt.test.ts`). The Catmull-Rom took it at the centre the
screen's coordinate came back to, some ulps off on a side that is no power of two, and leaked up to
some 2.5e-4 of a neighbour a read, by derivation at 4112 pixels; that leak is gone.

The frames follow a sequence (`frameSequenceOf`):

- without resurrection, two textures taking turns;
- with it, the two of the last images plus `temporalResurrectionFrames` (rounded up to even)
  kept: every `temporalResurrectionInterval`-th image replaces the oldest, which is the frame a pixel
  may be resurrected from (`createFrameRing`, `planFrame`, `keepFrame`). A view cut drops them all.

The update (`resolveWgsl.ts`, `historyUpdate.ts`) reads the last image's frame. Where the history is larger than the display's, the resolve (`historyResolve.ts`,
`historyResolveWgsl.ts`) brings it down to the colour the composition reads: a four-by-four
Mitchell-Netravali kernel (B = C = 1/3) weighed by each colour's tone, writing the half-size image of
the scene's chain beside (`SceneChain.begin`). At display size the update writes that image itself.
The chain draws its own (`scene downsample`) only with the temporal pass off and no blur, or on a
device binding fewer than five storage textures to a stage.

Memory (`taaTargetBytes`; packed formats, core formats in brackets; the image drawn at the display's
size, the analysis on its grid of 2 × 2):

- 1920 × 1080 display at `max`: 166 MB history (398 MB), 288 MB in all (568 MB); 332 MB (637 MB) with
  the analysis on the render texels.
- 5120 × 3280, its history at the display's size (`HISTORY_MOST_PIXELS`): 336 MB (806 MB) history,
  1.26 GB in all (2.05 GB); 1.61 GB (2.60 GB) with the analysis on the render texels.

A debug view's as-is pixels (`AS_IS_FLAG`) are none of the history's: the composition draws them over
its output ([The display finishing](the-display-finishing.md#the-display-finishing)).

## A moving history's four samples

A pixel moving at the speed setting (`temporalVelocityWeightClampingPixelSpeed`, half a display
pixel an image) keeps at most four samples of history at the display's size
(`temporalVelocityWeightClampingSampleCount`, `movingDrop`); at twice that size it keeps them all.
The reason is the history's read (`historyRead`, the five-tap Catmull-Rom), which loses detail at
every image the history is moved. All figures are at half the history's Nyquist frequency (a period
of four texels), half a texel off (`historyKernel.test.ts`):

- **One read** passes 0.884 of the detail along an axis and 0.781 on the diagonal. On the diagonal
  that is the square of the axis', what the full 4 × 4 reads.
- **Sixteen moves** compounded keep 0.139 along an axis.
- **The history's steady state.** The image weighs 0.353 of a sample an image here (its alignment
  at the ratio 1.76). A history of four samples then keeps 0.43 of that detail; a whole one of
  sixteen would keep 0.16.

A sharper read would let a moving history keep more samples at equal sharpness, but no read of
four taps an axis (the five taps', or the full 4 × 4 in nine bilinear taps) can be sharper there.
For a symmetric four-tap kernel half a texel off, with outer taps `−e`, the response is
`(1 + 8e)·c − 8e·c³` at `c = cos(ω/2)`. Above Catmull-Rom's `e = 1/16` it passes more than one at
some lower frequency, and the history would compound that gain into a sharpening: in a
four-sample history, ×1.25 near a seven-texel period for the 0.95 at half Nyquist that a sharper
cubic gives. Three things follow:

- the four samples stand;
- only a history finer than the display can hold more of them in motion;
- reading the validity with one tap, which would pay for nine colour taps, buys no sharpness and
  is not done.

## A moving silhouette's box

(`kernelText`, `otherSurface`, `boxedTowardCentre`, `resolveWgsl.ts`, #1598.) The history update
clamps a pixel's history to the box of the five samples of its kernel. On an image where surfaces
may move apart, a sample that shows another surface than the one the pixel follows — a far texel
that took a nearer surface's motion, the pixel following the nearer — is boxed toward the kernel's
centre sample. Boxed as the centre whole, it held a moving silhouette's pixels to this image's
samples alone: the edge was the jitter's, a staircase of render pixels that changed every image,
where at rest it is the history's. A light background's history passing on a dark mover's border —
the rim that rule was made for — is no truth either. Between the two lies the pixel's own coverage:
the centre sample shows the pixel's surface and the other sample the other, so a straight edge runs
between them, and the box lets the history keep of the other surface the most of the pixel, a square
a history pixel wide, such an edge can give it. With `a` and `b` how far the pixel's centre lies past
the centre sample toward the near sample on each axis, in history pixels, the share is:

| What the other samples show                                                                                      | Share of the pixel                                                   |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| a near sample alone                                                                                              | `1/2 + a`                                                            |
| both near samples                                                                                                | `1 − 2(1/2 − a)(1/2 − b)`                                            |
| a near sample, the corner and the other near one the pixel's, the pixel wholly past the centre sample on an axis | no more than past the diagonal through the centre and corner samples |
| a far sample                                                                                                     | `1/2 − a`                                                            |
| the corner alone                                                                                                 | `(a + b + 1 − ratio)²/2`                                             |

A history holding the edge's coverage, brought along the exact motion, is never clipped, so a moving
edge accumulates as a still one does; one holding more of the other surface than any such edge allows
is clipped at once, none of it kept where no such edge reaches the pixel — half a history pixel or
more behind the mover's outermost sample. The bound is exact at a history twice the render's side
but beside a corner and a far sample of the pixel's surface, where the diagonal bounds the line
through those two. The shares hold a straight edge: a corner of the mover, or a mover thinner than a
texel, can cover more of a pixel than they allow. Where nothing moves apart every label is none, the
box the five's, bit for bit (`movingEdge.test.ts`, `movingSilhouette.test.ts`). Cost: one compare of
the four labels a pixel; where one shows another surface, about eighty operations, no read.

## A still pixel's longer reach

At half the display's side the jitter's 37 phases reach a display pixel with about a quarter of a
sample an image, ten a cycle: a history of sixteen spans under two cycles, so a still pixel's colour
follows the cycle, each well aligned image moving it by up to a sixteenth of the contrast it meets —
a wire's against the sky, a mullion's against the glass. That is one shimmer of thin edges at a
still view, the history update's, not the lighting's; the other, the shading rejection's cut of
detail under a render texel, is under "A still quad's history".

On an image where something moves under a camera that stood — the velocity stage's verdict
`Velocity.still` false: a placement, a deformation, an offset on a moving clock, the scene or its
resources, the verdict the still images are counted by (`TaaFrameState.accumulated`) and the hold
reads (`taaConverged`) —, a pixel whose history is whole, that slides under `STILL_SLIDE` (a 1024th
of a pixel an image) and is no pixel animation weighs up to `STILL_HISTORIES`, four, whole histories
(`stillReach`, `view.layers.w`): its colour keeps accumulating toward the cycle's mean, moved four
times less an image. The reach grows as the camera stands (`TaaFrameState.stood`, `stillReachOf`):
none until a history has filled (`taaHistoryImages`), four once one has forgotten the view before
(`taaForgettingImages`), so the softer samples the camera's motion left fade as fast as before.

A still image weighs one whole history (`layersOf`, `frame.ts`): a still view forgets the view
before as a history of one does, in `imagesToForget` samples (370 images at half the display's side,
99 at its side), whatever reach the images before it had, and is held then. A sample at a reach of
`R` forgets `ln(1 + 1/(16R)) / ln(1 + 1/16)` of what one of a history of one forgets: a still view
at the full reach would take four times as long to forget, drawn for some 25 s at half the display's
side, which the rest law refuses. So a view drawn for ever because something moves has its still
pixels' shimmer cut; a wholly still view shimmers as a history of one while it converges, then holds
an image that moves no more.

Where the motion stops the reach falls to one on the next image, and nothing steps: the blend is the
same, the image's share alone grows from about 1/65 to 1/17. On a wire whose contrast is `C`, met
by four of the ten samples a cycle at half the display's side, its pixel's swing over a cycle grows
fourfold (by derivation), to `0.03 C` where its samples alternate with the wall's and `0.13 C` where
they come in a row, within some sixteen samples, two cycles;
the view is then held at a cycle's end, whose level differs from the one at the full reach by the
two histories' weights over the cycle: `0.02 C` where the wire's samples are spread, `0.05 C` where
they gather at its end. A still line under a render texel keeps its lift through the change: its
witness is the reprojection's (`stillWitness`), not the reach's (`witnessedLine.test.ts` runs that
still view at a history of one). Where something moves again, the reach is the one the camera's
standing grew: the first image moves the wire by `C/65` at most, and its level drifts by those few
hundredths toward the full reach's over some sixty samples. Showing nothing at the stop would ask a
reach past one while the still view converges, which the rest law refuses with one history. What
stays:

- a moving pixel, a pixel animation, a history still filling and a still image: updated as before,
  bit for bit;
- the rejection: the history weighs at most `(1 − b) / b` of the image's weight, so a change the
  analysis rejects is taken as fast as before;
- the validity: one whole history at most, as the hold and the next image read it;
- the kernel and its weights: a still pixel converges to the same mean (`stillSettles.test.ts`: a
  wire 0.6 of a pixel wide moves under two fifths as much an image, its mean within 4 % of its
  contrast).

It costs a few operations a pixel. A change the analysis does not reject — under its clamp error,
within a textured surface's box — is followed up to four times slower at a still pixel of an image
where something moves.

## The passes

Compute dispatches (`analysis.ts`, `historyUpdate.ts`), each with its label `TAA_*_PASS`
(`diagnostic/time/stage/passLabels.ts`), the steps of one compute run (`ComputeRun`,
`gpu/core/lazyComputePass.ts`): from the dilated velocity to the resolve they are one compute pass,
timed as one under its first step's label, `temporal dilate velocity`, unless the image times the
steps apart (`gpuTimingDetail`; the bench's `BENCH_SPLIT`, `BENCH_SPLIT_DISPATCH`). That label's time
is the chain's, not the dilation's.

Before the sky, fog, clouds and translucency (`measureBeforeTranslucency`, `post/taa/frame.ts`, at the
head of `encodeSkyAndClouds`) it measures the flicker luma (gamma space, eight bits) and, for the thin
geometry detection, the material's coverage of the visibility buffer: layers of one byte-a-texel
texture (`flickerLumaWgsl.ts`) that also holds the thin geometry's mask and coverage history.

Then, in order:

1. the dilated velocity;
2. the history reprojection, a render texel a lane: the reprojection word (disocclusion, restart,
   pixel animation, edge), the reprojection field's vector, and the image's colour packed for the
   passes after the analysis — the scene colour the history update reads, the LDR luma the
   anti-aliaser browses;
3. the thin geometry detection and its weight relaxation (the translucency's trim);
4. the shading rejection, on the analysis grid, whose entry begins with the flicker measure;
5. the spatial anti-aliaser, a render texel a lane: it empties the texel's occluder words for the
   next image, at every level, then browses the edges the rejection asks it on;
6. the history update, one dispatch over the history in tiles of 8 across, 64 lanes, 8 down
   (`lanePixel`).

## The analysis grid

(`analysisGridWgsl.ts`, `analysisStepOf`.) The shading rejection and the flicker measure inside it
measure low frequencies only: boxes, blurs, medians and dilations over a neighbourhood. They run on
a grid whose texel is a quad of 2 × 2 render texels, a quarter of the work, where the thin geometry
detection does not run (the default); where it runs — the setting asks it, or an analysis view is
shown — the grid is the render texels themselves, since what that detection finds is thinner than a
texel. The step is a pipeline constant of the one program (`STEP`). The targets are made at the
step the next image draws (`analysisStepMade`), and counted at it by a reading that starts no
compile (`analysisStepRead`); the programs of the step 1 are asked with them, off the frame: the
first image remakes nothing and runs at once. A change of step
during the session (the detection turned on, an analysis view) holds no image: the images go on at
the step the targets hold while the programs of the new one compile, then the targets are made
again for it once and the history restarts there (`drawnWork`).

- A grid texel reads its quad pooled: the image's colour as the mean of its four texels (four loads,
  the image is bound unfiltered), the translucency and the flicker luma as their mean (one bilinear
  tap at the quad's centre), the reprojection words by one gather — their flags (restart, pixel
  animation, disocclusion, off screen) by OR, their reprojection edges by the least —, how far its
  texels move to the flicker measure by the most (one gather of the marks), and its closest texel by
  one gather of the depths. A quad past the image's odd edge holds its texels inside it.
- The histories the analysis compares against live on the grid: the shading history of each frame
  (the frame a pixel may be resurrected from among them) and the flicker history, a quarter of their
  texels. The analysis brings them to the image itself, along the vector of its quad's closest texel
  (`analysisHistoriesWgsl.ts`); nothing is stored between the reprojection and it.
- What must stay exact to the texel stays on the render texels: the velocity, the parallax
  disocclusion, the restart and resurrection bits of the reprojection word, the reprojection field,
  the scene colour and the spatial anti-aliaser. The history update reads whether a pixel restarts
  from its texel's reprojection word, never from the grid.
- The passes after the analysis read it at a render texel's centre (`analysisAt`): at the step 2 the
  grid read bilinearly there — the transition between kept and rejected history is smoother —, held
  half a grid texel inside this image's grid; the history update at the pixel's texel and at the one
  the reprojection field sends it to, the least of the two; the bits (`REJECTION_BITS`) of the grid
  texel holding it, never interpolated. The bilinear read blends the words of one history only:
  where the grid texels it reads are some resurrected and some not (one gather of their bits), the
  texel takes its own grid texel's words, those of the history it takes.

Against the analysis on the render texels it replaces, the image differs by design in five ways:
the shading and flicker histories are no longer stored and requantized between the reprojection and
the analysis; the anti-aliaser tests aliasing on the texel's own 3×3 LDR lumas; the analysis pools
2 × 2 texels, its rejection the wider for it; the passes after it read the grid bilinearly; and a
texel restarts by its own reprojection word, a quad being resurrected only where its four texels
restart alike, all or none (`quadRestartsAlike`) — a quad whose texels restart apart keeps the last
image's rejection, its restarting texels restarting. On the render texels (the step 1)
only the first two apply. On the grid proofs' scene (a tile on a ground, an image of 96 × 96 pixels,
`analysisGridPage.ts`): at the step 1 a still view is equal to the bit and a pan differs by up to 26
code values of 255 on up to 8 % of its pixels; at the step 2 the first five images are equal, then a
still view differs by up to 15 on 4 to 7 % of its pixels and a pan by up to 47 on 12 %. A texel that
restarts at the step 2 drops its validity by 1, where the step 1 reads the drop back from the
rejection's 8 bits, 254 or 255 of 255 by the device's rounding: the held validity differs by one code
value at most.

Settings read each image (`world.temporal`, `TEMPORAL_RULES`):

- The laws (`temporalHistorySampleCount`, `temporalShadingRejectionSampleCount`,
  `temporalVelocityWeightClampingSampleCount`, `temporalVelocityWeightClampingPixelSpeed`) are
  `view.history`, `view.fraction` and `view.rates.y` (`historySampleLaws`); they set the still view's
  convergence too. See [A moving history's four samples](#a-moving-historys-four-samples) for the
  clamp in motion, [A still pixel's longer reach](#a-still-pixels-longer-reach) for the still
  pixels of an image where something moves.
- Flicker period, frame rate cap and parallax speed: `view.exposure.zw` and `view.rates.x`
  (`flickerRates.ts`); a period of 0 skips the measure.
- Offset in stops: `view.preExposure.y`, multiplying the exposure in the flicker, thin geometry and
  rejection measures, not the history update.
- The thin geometry thresholds are `view.thin` and `view.thinFade` (`writeThin`; `thinFade.z` is
  `temporalThinGeometryMaxRelaxationWeight`, scaling the cluster weight before the 3×3 average
  (0.5, 1, 0.5) that spreads it).

`temporalDownsampleQuality`: at `'low'` the half-size image is written by the update, the resolve or
the motion blur; at `'high'` the scene chain draws it with the wide filter (`halveWide`,
`sceneChain.ts`).

`temporalWaveOps` (`true`), `temporalWaveSize` (`0`, the device's own size) and
`temporalHalfPrecision` (`true`, 16-bit math) choose how the programs run (`waveOps.ts`,
`world.temporal`):

- With subgroups of size 16, 32 or 64 (the adapter's only size, else one pinned with
  `subgroup-size-control`) the update gathers the half-size image by `subgroupShuffleXor`; without, by
  workgroup memory.
- With `shader-f16` the shading rejection and the spatial anti-aliaser run in half floats
  (`rejectShadingShader`'s and `spatialAntiAliasingShader`'s `half`); the shading history the
  rejection keeps, and the frame a texel may be resurrected from, are read, updated and rounded in
  32 bits, and so is the colour history's last blend and its rounding. The rejection compares in
  offsets, so its 16 and 32 bits reject alike (below).
- A changed setting compiles its programs off the frame. A program a driver refuses is replaced: wave
  programs by plain ones, then the packed formats' by the core's (`createTaaResolves`).

## The flicker measure

(`flickerMeasureWgsl.ts`.) First stage of the shading rejection, on its grid, run where the level
rejects by it (or an analysis view is shown); writes the flicker history (two textures taking turns),
passes error and count on. A flicker is a swing back within the flicker period: the gradient the
history keeps is carried over one image without a swing where the period, rounded to whole images,
holds two, and dropped else (its eight bits mark it, the gradient held to ±63/127), so a step held
past the period — a shadow leaving a still road, a lamp switched — counts none and widens no clamp.

## The shading rejection

(`rejectionWgsl.ts`.) One dispatch, a workgroup of 256 lanes (512 where the device grants them) over
32 × 32 texels of the analysis grid, writing the inner 26 × 26 (the three texels each side, six
render texels at the step 2, are only read). Past its edge the tile reads its own edge, as the load
reads the screen's: a texel near a seam sees a neighbourhood cut at the seam, never the tile's other
side. That cure is partial: the chain reads six texels deep, ten with the flicker measure, so the
written texels three to five in from a seam (three to nine) — 276 of the 676 a workgroup writes, 532
with the flicker measure — still read a neighbourhood cut there. `rejectionSeams.test.ts` prints how
far that moves their rejection against the same rejection run untiled; a margin of the chain's reach
would make them exact at 69 % more workgroups (four to seven times as many with the flicker measure).
In order:

1. the flicker measure, where the level rejects by it;
2. rejection of the last image's history;
3. where the history resurrects, that of the resurrection frame, measured only where some written
   texel is closer to it and rejected below a half;
4. writes this image's shading history, the rejection (an analysis view's words in its place) with its
   bits — the resurrection frame holds the history better, rejected below a quarter —, and the
   reprojection of the resurrected pixels: each render texel of a resurrected quad, at its own
   depth.

The rejection measures the history held onto the image and the image onto it, each within the 3 × 3
box of the other held within its own, so detail one holds and the other does not is not taken for a
change. The clamp's lift — how far the history update keeps the history past its box — is measured
alike, but on the history as it stands (`measureRejection`, #1598). Held first, a dark band two texels
wide or less over a floor the image shows lit is the image's value in the held history: measured on
it, the lift would be whole and the update would keep the band past its box until it faded, a contact
shadow printed where a block stood. As it stands, the history keeps its lift where the image spans
it: its value in the image's filtered 3 × 3 box (an edge or a line shifted by a texel), within the
flicker error's spread, or where the thin geometry relaxes the box toward it. The flicker measure
holds its own luma pair the same way, so it counts no swing two texels wide or less: a still line
under a render texel is, on each image whose jitter misses it in every texel around, darker in the
history than every input texel there, as a band that left is — the two are one in an image. They
differ in time: a band leaves on an image where something moved; the line comes back within the
jitter's cycle. So where the view has been still as many images in a row as its history takes to
forget the view before (`viewSettled`, `TaaView.draws.z`), whose history can hold nothing that left,
every value of it an image showed at some phase, a still quad's lift is measured on its history held
onto the image (`settled`); measured as it stands there, the lift was lost on those images, the
update held the line to the wall and dropped its validity, and the next image that met the line drew
it again: the line blinked at rest (`staleLift.test.ts`, `settledLift.test.ts`). It costs, a texel,
the second offset's blur — the same exchange in 16 bits, one more in 32 —, its box test and a
select.

A view settled so is the hold's last images alone: a view still that long is held. What keeps a still
line while anything moves elsewhere is the depth: a band of shading over a floor leaves no trace in
it, a line of geometry under two texels wide is a ridge — nearer than both its neighbours across an
axis by three pixel depth errors, the parallax test's six pixel radii (`thinRidge`, the nearest
velocity's `RIDGE_MARK`) — at each phase that meets it. The reprojection keeps in its word's top byte
the texel's still witness (`stillWitness`): the jitter's phases at a sighting, one less each image
after, read back from the texel's own last word, none where the texel's history restarts or the
vector it follows slides it; the rejection pools it by a quad's most (`quadWord`) and measures the
lift of a still quad it witnesses on the history held onto the image, as at a settled view
(`stillWitnessed`). A settled texel, witnessed or of a settled view, also holds the input in its
history's box over the 5 × 5 texels around, not the 3 × 3 (`holdText`): the history update carries a
render texel's sample into the history pixels up to a texel and a half from it, so a line under a
render texel darkens the history where both its neighbours sample at some phases, and on an image
whose jitter misses it the history's 3 × 3 was darker than the input everywhere — a band that left,
by the 3 × 3 —, its rejection and lift lost though witnessed: a line half a texel wide lost its
validity within the first cycle, a quarter of a texel wide in the third. The 5 × 5 reaches the wall's
history past the line's reach; a change of the light leaves the wall's history too and is held as
before. A still line seen at some phase of each cycle keeps its lift on every image; a band that
leaves a still floor is cut the image it leaves, as before. It costs a 4-byte load a render texel
(the texel's last word), a few operations in the three passes, nothing stored more, and in a tile of
the rejection that holds a settled texel one exchange of the history's boxes. Left: a line
of texture under a render texel while something moves elsewhere (no depth tells it from a band), a
band of shading over a still line's own texels, and a still line that leaves on an image whose
jitter misses it, unseen by the parallax test, kept where it stood for the images its witness had
left (`stillWitness.test.ts`, `witnessedLine.test.ts`).

The validity's drop is the clamp's measure too, the 3 × 3 least of the lift's medians; but where the
update holds a history whole to its box — its lift none —, a texel around it that restarts gives it
none of its measure (`outputsText`). That texel's history is a surface no texel takes, and a history
held whole to its box carries none of it. Taken, it dropped the far texel of a trailing edge, beside
the texels the mover uncovered and its lift none at the moving edge, to an eighth of a history at
most: the edge its history brought along the mover's motion gave way to the image's samples, a
render pixel's stairs. Where the update keeps some of the history past its box, and in the lift
wherever, the restart's measure is taken as before: what the box lets past is held no longer for it
(`restartDrop.test.ts`). It costs, a texel, one value more in the edges' 3 × 3 exchange, its eight
minima, and three selects; no read.

It binds four storage textures and fifteen sampled ones, of the sixteen WebGPU guarantees a stage.
The spatial anti-aliaser browses a render texel whose history is
rejected below a quarter or restarts, where aliasing is visible in the texel's own 3×3 LDR lumas
(`aaAskedWgsl`), on the render texels whatever the grid's step.

The shading history it compares against and keeps (`guideWgsl.ts`) is stored on a grid: ten-bit
codes `1/1023` apart, or half floats, whose step is at most the value's `2^-10`. Where the image
does not change, the history is never rejected, and it fills:

- The history is updated in 32 bits whatever the program's precision: its least move in an image,
  the share a whole history takes (1/65 at half the display's side) of one step, is about `2^-16`,
  which 16-bit math rounds away.
- It is rounded stochastically onto its grid by a draw of its own grid texel and of the image's
  draw index (`view.draws.x`, `guideDrawOf`): the noise clock's, which runs on through a burst of
  changes, and one more each image where the temporal sequences are frozen (a test setting), whose
  noise clock stands at zero. Unbiased at each texel over the images, so from any value it reaches
  the two grid points around a constant input and stays on them; no draw comes back at a texel
  every eight images, none repeats from one workgroup to the next. A half float is cut to its ten
  bits before it is stored, so every device stores the same value.
- The rejection widens its clamp, past the display's step, by how far such a history may stand
  from the value it follows, in the measurement space: one step `s` of its store, `s(2√m + s)` for
  the ten-bit codes over the 3×3 blur `m` of the history, `m·2^-10(2 + 2^-10)` for half floats. A
  larger change of the shading is still rejected, a little less than before: the share of the
  history it keeps rises by that widening over the change.
- The rejection compares the history as its offset from the filtered input, and the box as its
  bounds' offsets from it (`measureRejection`): the same values, each rounded at an offset's size,
  never at the colour's. In half floats a colour's rounding is the display's half step itself; an
  offset's is a small share of it. So the 16-bit program needs no widening of its own: a history
  its store rounds is never rejected in either precision, and a change is rejected alike, but where
  it stands right at the clamp's edge (`rejectionPrecision.test.ts` runs both at their own
  precisions).

### A still quad's history

The shading history is, at a still view, the image's mean over the jitter's cycle on the grid. Where
the scene holds detail under a render texel — a façade's mullions at half the display's side, a
wire —, a phase's samples meet it or miss it, and the image differs from that mean however still the
view. Where that moves a texel's whole 3×3 alike, a regular pattern's moiré, the input's box cannot
hold the mean: the history is rejected, and the history update clamps the pixels it gathered at the
display's resolution to that phase's five samples, takes the image at least at the rejection's share
and through the coarse kernel. The detail is cut and grown back image after image, with the jitter's
period: a still view's shimmer the native resolution does not show.

So where a quad stands still (`standsStill`) the rejection compares the image as composed against the
colour history at the points its texels sampled this image (`phaseColorAt`): each sample's point, its
texel's centre less the jitter as the history update places it, falls in a pixel of the last image's
history, loaded as it is and pooled as the image's colour is. A phase meets there what the earlier
samples of those places left, so only detail under a history pixel differs, as at the native
resolution. The rest of the rejection is the same; the shading history is kept as before
(`keptGuide`), and a quad that does not stand still is measured against it as before, bit for bit
where no texel of its neighbourhood stands still.

- A quad stands still where the history describes something (`view.params.x`), its texels restart
  nothing and hold no pixel animation, the vector its history follows slides it under `STILL_SLIDE`
  history pixels an image with no layer's motion apart from it, and the layers over it, where some
  cover it, stand with it: every motion is none on a still image (`TaaView.layers.z`); on another,
  only where their own motion was drawn (`view.layers.x`) and stands where it covers the quad
  (`layersStandOver`): some texel of the quad drew its layer's motion, known (`layerMotionAt`), and
  none drew one past the still slide. A texel the layers do not cover drew none, as a layer of no
  known motion does: a quad on a mullion's edge, the pane over one of its texels under one image's
  jitter, was told moving by its closest texel, the mullion's, and measured against the shading
  history one image in two under traffic, where a standing view phased it every image (#1598). A
  layer whose motion is not known anywhere over the quad, a particle, may move over a still scene:
  its quads keep the shading history. Three loads more a quad the layers cover, on an image that
  follows their motion.
- The image is compared as composed, its layers sharp, since the colour history gathered it so:
  glass and the reflections it carries are compared like with like.
- The colour history's own rounding (`HistoryFormats.color`: stochastic, unbiased, five or six bits
  of mantissa in the 11-11-10 floats) is not widened for: the pooling, the 3×3 blur and the median
  average it under the display's step the clamp is widened by.
- It costs one load a render texel of a still quad, from the frame the history update reads.

`stillPhase.test.ts`: the read is the image's own pooled colour wherever the history holds the scene,
at every phase, both steps, past the odd edge; a façade's mullions half a render texel wide are
rejected against the shading history at every phase of the cycle and against the colour history at
none.

## Resurrection

(`resurrectionWgsl.ts`, `reprojectWgsl.ts`, `rejectionWgsl.ts`.) A pixel the last image's history
rejects may take its history from a kept frame. Resurrected when:

- the frame is closer to the image than the last image's, by more than 0.05 a channel on average over a
  texel's 3×3, for more than four of the nine texels around it;
- the texel does not fall off that frame's screen;
- its rejection is better by more than 0.1, the frame's history measured as it stands against the
  image's own 3 × 3. The frame's 3 × 3 is of another time, and a frame whose
  neighbours span the image's value — a kerb's lines, the edge of a shadow since gone — measured as
  the image there whatever its texel held, so that disoccluded under the car that cast it, a kerb took
  back the shadow of an older image, image after image.

Resurrected pixels take that frame's reprojection vector, jacobian and colour; the decision is the
analysis grid's, each render texel of a resurrected quad taking its own vector and jacobian. A pixel
applies the words measured of the history it takes, never the resurrected frame's to the last
image's history, nor the last image's to the resurrected frame's:

- on the grid of 2 × 2 a quad is resurrected only where its four texels restart alike: none (an
  object come back in front of what was seen meanwhile, a limb swinging back) or all (a
  disocclusion); a quad whose texels restart apart keeps the last image's rejection, its
  restarting texels restarting;
- the update sends every texel of a resurrected quad to that frame, and blends the grid's words
  bilinearly only among grid texels all resurrected or none (`analysisAt`).

The restarting texels of a quad whose texels restart apart — the one-quad ring along a
disocclusion's edges — restart: no word of the grid measures the history they would take. The grid
measures the frame at the quad's closest texel's depth (`quadClosest`, `resurrectedGuideAt`),
against the quad's mean colour (`quadColor`). In a mixed quad that texel is the occluder. The
restarting texels behind it would take the frame at their own depth, `f·T·(1/z_near − 1/z_far)`
render pixels away, with `T` the camera's travel since that frame (31 to 62 images). That is 46 to
92 render pixels for an occluder at 2 m before a wall at 6 m, a 1497-pixel render at a 90° field of
view, and a strafe at 0.25 m/s at 42 images a second. Only a camera that turns without travelling
reads one place, and it reveals nothing. A moving object under a still camera does read one place,
but against a mean that is half the object. While the scene moves, the speed clamp holds every
moving history at four samples, the resurrected one's too (its vector spans the camera's travel).
A restarted texel gains the image's weight each image, 0.353/16 of a display pixel's samples on
average at a ratio of 1.76 (`historyKernel.test.ts`). So it reaches those four samples within
0.25 / 0.022 ≈ 11 images, 0.27 s at 42 images a second. That is all the ring lags.

Where it showed: `taa-validity` holds the resurrected frame's validity from the first image a pixel
is resurrected (white at once where that frame was whole), and `taa-rejection` the resurrected
frame's rejection there. The views 4 to 9 (`taa-flicker` to `taa-material-history`) run the
analysis on the render texels (the step 1) and restart the history: they never show what the grid
of 2 × 2 decides for the page's own image.

## What the update's views show

(`resolveWgsl.ts`, `viewText`.) A view is stored to a target of its own (`viewOut`), at the
history's size in its colour format, which the composition reads in place of the frame's colour
(the resolve brings it down where the history is larger). The frames are written as the beauty
writes them: a view shows the page's own histories, image after image. The target is made by the
first image that shows a view, counted in the history's bytes and given back with its frames
(`createTaaHistoryTargets`, `view`). The beauty's program, its layout and its group are what they
were: the view's is a program of its own (`viewed`), compiled off the frame when a view is first
shown. Until it is, or where the device binds no storage texture more
(`maxStorageTexturesPerShaderStage`), the beauty's program draws the view in place of the colour,
which its history then holds: whatever the view, its weights are then its own, only the analysis
the beauty's.

At the history pixel:

- `taa-input`: the image received at the render texel the pixel falls in.
- `taa-rejection`: the share of its history the pixel keeps, by cause (`rejectionShown`).
  - Red: against the shading's change, the analysis's low frequency rejection.
  - Green: against the reprojection's magnification. Where the level reprojects by the field, a
    history the jacobian stretches over more pixels holds fewer samples each, so it keeps the
    inverse of the stretch (`reprojectionUpscale`): the ground near the camera of a fast forward
    run, by the sample-density law alone.
  - Blue: the share the blend applies, the least of the two.
  - White is the history kept, black off screen; a pixel only the shading rejects is green, one
    only magnified red.
- `taa-validity`: the validity written, the beauty's. Drawn in place of the colour — the beauty's
  program, while the view's compiles —, the colour history would hold the view's own grey, and
  where the speed clamp binds the contrast that lifts it (`stable`) would compare the grey with the
  image: the view would show more validity than the beauty holds (96/255 for 80/255 at a pixel
  moving three pixels an image, `viewTarget.test.ts`).

## The reprojection field

(`reprojectionFieldWgsl.ts`, `nearestVelocityWgsl.ts`.) Each texel's vector is its closest
neighbour's, corrected by the vectors' jacobian over its 3×3. Pixels past the depth-edge boundary (three samples a side, `reprojectionBoundary`) keep
the texel's own vector; a hole-filled texel keeps the occluder's, with no jacobian. The history of a
field's level reads its speed (`temporalReprojectionFieldSpeed`).

## What a material asks of its history

(`responsive`, [Temporal anti-aliasing](../compiler/temporal-antialiasing.md#temporal-anti-aliasing).)
A two-bit code: `off` 0, `medium` 1, `full` 3 (`responsiveCode`). Bit 0 reads the pixel as a pixel
animation, bit 1 restarts its history.

- The velocity stage writes it with the pixel's flags in its target (`rg32uint`, two words a texel):
  the vector, and `PIXEL_ANIMATED` (also set where the surface changes its vertices with no tracked
  deformation) and `PIXEL_RESTARTS`.
- Blends and transmissive layers write their material's code, the mark (`RESPONSIVE_MARK_WGSL`), into
  their own one-channel target (`RESPONSIVE_TARGET`) in their own pass (`drawResponsive`: depth-tested
  against the opaque scene at the depth a `pixelDepthOffset` moves each pixel to; a thin translucent
  layer as if its opacity were one). The largest mark is kept; the nearest velocity reads it.
- A layer writes it (`blendResponsive`, `marksResponsive`) only if it is of the pass before the depth
  of field, drawn translucent, additive or multiplying, only where its opacity is above 0 and under the
  opacity mask clip plus a 255th (`ITEM.opacityClip`), and only in front of the opaque scene.
- The animation bit signs the closest depth the nearest velocity writes, keeps the thin geometry
  detection off the texel and has the rejection read its colour blurred over its 3×3. The restart bit goes in the marks and the reprojection's word
  (`REPROJECT_BITS.restarts`) where this image can resurrect a pixel (`view.resurrection.x`; a level
  without resurrection reads `full` as `medium`).
- A texel so marked is disoccluded (history restarts, anti-aliaser asked), never resurrected.

The `taa-material-history` view shows each pixel's code as grey.

## The motion blur's flattening

Done by the nearest velocity where both run (`velocityShader`'s `fused`, `flattenWgsl.ts`,
`FusedFlatten.written`, `WebgpuResolveKind.fuse`). The blur flattens its own motion when the temporal
pass is off, its fused program has not compiled, or the device binds fewer than six storage textures
to a stage (seven with two directions). Only the chain's first blur is fused.

## The motion blur's half-size image

Written by the chain's last blur filter as it stores the image (`filterStore`, `filterWgsl.ts`), read
in place of `scene downsample` (`WebgpuResolveKind.half`, `ResolvedImage`). A still image keeps the
temporal pass's; an image drawn below display size with the temporal pass off has the chain's own.

The render scale is a dynamic resolution (`scale/dynamicResolution.ts`), with or without the temporal
upscaler (spatial upscale in the composition where off); frame cadence in `frame/cadence.ts`; see [below](#dynamic-resolution) and
[SDK.md](../sdk/canvas-camera-and-teardown.md#canvas-camera-and-teardown).

## Dynamic resolution

Where the render scale is `'auto'` or `{ min, max }`, one heuristic fits it, and the cut's edge scale
(`cutEdgeScaleBudgetMs`), to a GPU time budget. From the last `dynamicResolutionHistorySize` GPU times,
newest first, each suggests the fraction whose time meets the target — `fraction · target / time`
for the cut's edge scale; for the render scale, on its cost model below, `fraction · √((target −
fixed) / (time − fixed))`, the proportional `fraction · √(target / time)` while no fixed part is
known —; they are weighed by `dynamicResolutionFrameWeightExponent` per frame back, cut after
`dynamicResolutionMaxOverBudgetFrames` frames in a row over budget, and the weighted mean is proposed.
Target: the budget less `dynamicResolutionHeadroomPercent`.

The render scale's cost model (`CostModel`, `frame/scale/dynamicResolution.ts`): a frame drawn at
fraction `s` takes `fixed + pixel · s²` of GPU time — a part no scale shortens (passes of a fixed
size, the cut, the shadows) and a part per pixel. The two are the least squares line of the GPU times
over the squared fractions, on sums where each time weighs 1/256 less at the next (nine
multiply-adds a time read back). They are told where the scales spread and the slope stands four
standard errors clear of the times' noise about the line (64 frames' worth at least), or where the
times sit on the line to the timer's grain — a cost all fixed, a slope of none, among them —; the
fixed part carries its standard error. A split told again replaces the one held where it is
measured as well or better or contradicts it by more than their errors: never frozen. Before any,
the proportional model (no fixed part). The part per pixel is the line's at the history's scales,
the fixed part held, where the sums span scales, else their pooled `(time − fixed) / s²`: a few
times' noise, carried through a small part per pixel, would move the scale many times over. The
noise is read off two times in a row at one scale (a microsecond at least, the timer's grain), which
a change of the load's level does not widen. The times contradict the model — their mean under the
fixed part, or the newest part per pixel parting from the line's by five standard errors (the load
changed) —: the split and its sums go, learnt again from the times to come. A failed step measures
the cost at two scales and teaches the split where none is told (`scaleAim.ts`). Where the fixed
part nears the target or passes it, fewer pixels buy no cadence: the scale keeps for its pixels the
time the headroom frees beyond the times' noise (two standard deviations), up to the budget less that
noise; where the fixed part alone is at or over that, no scale meets the budget and the scale goes to
its most.

The start-up hold: after a reset of the history — the first frames, another screen or refresh,
other bounds, another cap —, the scale is held at its first level for 32 GPU times or a second, the
first move is made as without a fixed part, and the level it moves to is held till the split is
told, four seconds at most, or till the load changes. That first move is how a fixed part is told
from a part per pixel, and a small part per pixel hides in the noise of a few frames: held, the two
levels are measured long enough, and the scale never hunts after. A scene too heavy at that moment
keeps its sharpness up to a second before it lowers. A regulator's read costs
`O(dynamicResolutionHistorySize)` (at most two passes over the history) plus a constant, and makes no
object.

A history all over the budget is forgotten and moves the render scale at once; else a change waits
`dynamicResolutionChangePeriod` GPU times, is none under `dynamicResolutionChangePercentThreshold`
percent unless it reaches a bound, and a rise goes `dynamicResolutionIncreaseAmortization` of the way.
Bounds: the page's `renderScale`. Absent, the scale is the display's default fraction
(`displayResolutionFraction`), held while its images fit 30 a second's interval; under it the
same heuristic fits the scale to that interval, from the fraction down to the floor of `'auto'`,
and gives it back as the cost falls (`RenderScaleBounds.guarded`, `frame/scale/scaleAim.ts`
`guardAim`), never where the world's clock is its own (a fixed time step, a reference). This pass's
history, at the display's size, reprojects through a change. The heuristic also runs where the page asks `'auto'` (from the controller's floor
to that default; `AUTO_RESOLUTION` in `world.quality.resolution`) or `{ min, max }` (a resolution
mode made dynamic: half its share to its share, the native mode 50 % to 100 %); the floor is the
lesser of 50 % and half the default's pixels (`autoFloor`: 39 % on 2880×1800, 35 % from 3840×2160
on, whose default is 50 %); `dynamicResolutionThrottlingMaxPercent` lowers the upper bound. A page's
bounds and fixed scales are kept within 33 % and 100 % (`MIN_RENDER_SCALE`, the coarsest resolution
mode's, `turbo`, a ninth of the display's pixels): every mode draws at its own share. The jitter cycle
grows with the ratio (`upscalePhases`: 73 phases at a third), so the resolve rebuilds it.

With no budget named (0, the default), the budget is the page's frame
cap interval — the display's refresh unless the page caps its frames — or the aim's, the slower
(`frame/scale/scaleAim.ts`). Where the scale sits at its floor and the pace's frames still ask more
refreshes, the aim is the pace's cadence, never slower than the one that shows 30 images a second
(4 at 120 Hz, 2 at 60, 4 at 144, 5 at 165). Where the cost model says a fixed part leaves no scale
meeting the aim's target and the floor's frame is shown slower — its cost and the pace's 1 ms
margin past the interval by more than a frame's noise —, the aim is the cadence it is shown at, at
once, and the scale fills it: it does not sink to its floor for a cadence it cannot buy. A fixed
part within four of its errors of what the aim's interval leaves free of the noise eats that
cadence too: the aim is the next one, filled at the most. Never slower than 30 a second
where the model says the floor holds that cadence. Faster, the aim follows the pace's own cadence
where the model with a fixed part says the scale meets it at its floor at the lowest — never the
cadence a failed step leaves the pace at —, or takes a step from the scale it holds: the pace held
a whole window, the model says the scale its fit would choose for the next faster cadence is within
the bounds, and the pace's costs brought to that scale fit it with the law's margin (at the cap's own
cadence, which runs unpaced, the fit alone); the scale then goes no lower than that scale. A window
on, the step is judged on the GPU times of the window's second half: held where their mean fits the
faster budget and the fit found its scale above the floor or met the target there within the mean's
noise; else the aim back. A step that failed is not tried again on the model that sized it — a
change of the model opens it again, no timer does. The loop begins its
frames that many refreshes apart and the pace slots their images; the scale rises to the most the
aim holds.

The scale never follows the camera: a view whose camera stands is drawn at the scale the controller
holds, as one that moves (`scaleOfImage`, `frame/backend/state/renderScale.ts`). A switch at the stop
would draw the screen-space lighting at another density, and the image would jump as the camera
stops.

| Field                                        | Meaning                                                                                                 | Default |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------- |
| `dynamicResolutionFrameTimeBudgetMs`         | GPU time budget, ms; 0 is the page's frame cap interval, or the aim's where slower                      | `0`     |
| `dynamicResolutionThrottlingMaxPercent`      | Greatest render scale, percent of display, 0 to 100; 0, none                                            | `0`     |
| `dynamicResolutionHeadroomPercent`           | Budget share left free, 0 to 99                                                                         | `10`    |
| `dynamicResolutionOverBudgetHeadroomPercent` | Budget share a frame must take to be over, 0 to 99                                                      | `0`     |
| `dynamicResolutionHistorySize`               | GPU times kept, whole 1 to 4096                                                                         | `16`    |
| `dynamicResolutionFrameWeightExponent`       | Weight per frame back, 0 or more                                                                        | `0.9`   |
| `dynamicResolutionChangePeriod`              | Fewest GPU times between changes, whole, at least 0                                                     | `8`     |
| `dynamicResolutionIncreaseAmortization`      | How far a rise goes at once, 0 to 1                                                                     | `0.9`   |
| `dynamicResolutionChangePercentThreshold`    | Change under which the scale does not move, percent 0 to 100                                            | `2`     |
| `dynamicResolutionMaxOverBudgetFrames`       | Frames in a row over budget past which older ones do not count; whole, at least 0, read no lower than 2 | `2`     |
| `dynamicResolutionUseCpuTimeLogic`           | A frame whose CPU time passes the budget (or budget less headroom) is not over budget by GPU time       | `false` |

The eleven settings are each also a `createWorld` option, set by `world.dynamicResolution`,
`explorer.setDynamicResolution(field, value)` and tool `trillion3d_set_dynamic_resolution`, applied
from the next GPU time; `null` restores a default. Examples:
[Render scale](../sdk/canvas-camera-and-teardown/render-scale-and-frame-rate.md#render-scale-dynamic-resolution-and-frame-rate).

A number out of range, or not a number, is refused with the field named; no quality level writes
them. With a numeric render scale none does anything.

## What the layers give the history to follow

(`followedVector`, `reprojectHelpersWgsl.ts`.) The layers composed before the temporal pass draw no
surface in the visibility buffer: a pixel under a pane carries the vector of the opaque surface
behind it. A pixel's history follows what its colour mostly is:

- the scene the pixel shows: through a refracting layer, the texel the distortion's offsets moved
  the pixel to (`refractedTexel`, as the distortion's application reads them) — its vector, marks
  and closest depth are read there, and the parallax test looks its occluders up where that surface
  left its word, at that texel less its vector;
- the motion the nearest layer over the pixel drew (`TaaInputs.layerMotion`, `rg16float` in render
  pixels), where the layers' light holds more than half of the pixel's perceptual luma
  (`translucencyRatio`) and that motion stands apart from the scene's — past a 64th of a pixel, or
  past the step of the half float it is stored in at that speed, `2^-10` of it: the parallax test is
  then passed and no jacobian kept;
- where the layers' light holds less, the scene's; the layer is then astray, and the shading
  rejection reads the light the layers add sharp by its share of the colour (`layeredInput`) and
  lifts the clamp no further than that share's complement (`layeredLift`), in branches the uniform's
  word holds — an image whose layers' motion is not followed evaluates none of it;
- where no layer drew a motion — a particle, a deformed or offset layer, none at all —, the scene's
  and nothing more, as on a still image.

The reprojection writes the vector in the field the history update reads; the shading analysis
brings its histories along the same (`historyPlace`), and the `taa-motion` view shows in red how far
it moves the pixel at the grid texel's closest render texel, in full from 16 render pixels an image.
The uniform says which this image follows (`TaaView.layers`, `writeLayers`): the refraction where the
distortion was drawn, the layers' motion where its pass drew it whole, both only on an image the
velocity stage finds not still (`Velocity.still`: the camera, a placement, a deformation, an offset
that reads a moving clock or the resources moved). On a still image both are 0 and every pass reads
the dilated vector at the pixel, nothing more loaded.

The layers' motion pass (`drawLayerMotion`, `layerMotion.ts`, `layerMotionWgsl.ts`) runs after the
responsiveness marks, once an image, in the draw whose translucency the temporal pass reads, on an
image where that pass runs with a history, the layers are drawn at the image's size and the image is
not still — a layer standing over a moving scene gives the history its own motion, none. Each blend
program that does not sort its layers per pixel draws the layers of that draw's colour view again,
wherever a layer's opacity is above none, the step its fragment's point took since the last image,
in render pixels, `y` down, without jitter (`fsBlendMoved`, `fsTransmitMoved`). The motion is the
placement's, read where the velocity stage reads the opaque surfaces': the pass's own vertex stage
(`vsMoved`) takes each point, anchored at the eye, to where it stood by its placement's two poses —
the cut's worlds and the poses the last drawn frame drew (`previousPoses.ts`), at the item's
placement (`BlendItem.placement`), `placementMotionAtEye` —, then to the last image's clip space,
and hands that position down (`layerBefore`); the fragment takes its own point to this image's
(`layerMotionOf`). The pass's interpolants are the stage's but its extras — the fog's, the clouds',
the object's shadow's and the water body's lanes, which no coverage reads —, the last position in the
first extra's location (`VSMoved`): fourteen, fifteen with the front face, where the heaviest colour
program holds sixteen, the default limit. The CPU writes the view alone (`LayerMotionView`: the two
view-projections anchored at the eye, the grid, the eye in single precision and in doubles, 192
bytes), nothing per item, whatever the number of layers. The target is cleared to none
(`NO_LAYER_MOTION`) and each covering layer writes over it, so the motion of the last layer painted
stays — the nearest, unless a priority paints a farther one after it —; whether the history follows
it is the share rule above alone. A motion the pass cannot tell is none: a deformed or offset item,
an item no root of the cut places, a particle (the pools draw no motion), a point the last image saw
behind its eye. A placement made since the last drawn frame took its pose at once: it stood. A view
drawn less often than its frame measures from the last drawn frame's poses, as the velocity stage
does. A sprite's step is its placement's, exact at its centre alone. A program that sorts its layers
per pixel draws none, nor do the layers drawn smaller, nor the layers the split depth of field
composes in front of the focus (`translucencyPhase.ts`), whose light the share does not count
either. The motion pipelines are started by every image that draws layers under the temporal pass
and never waited for: an image that finds one still compiling — a new light key's first images —
follows no layer's motion.

The target, 4 bytes a pixel at the targets' size, is a member of the frame's target set
(`gpu.layerMotion`, one of a view's targets): counted in their plan while the temporal pass runs over
layers that draw a motion (`programsMoved`), funded with them before the pools, made with them
(`buildTargets`) — a set built beside those in place makes its own —, traded and given back with
them. A need that comes or goes — the temporal pass turned, the first layer, the programs' sorting —
asks the set again (`targetsFit`), the set in place drawn in meanwhile; no frame makes, frees or
counts it. A plan the budget refuses for the target's bytes — the room it holds takes the plan
without it (`motionCoversRefusal`) — is asked again at that size without it (`dropLayerMotion`), the
temporal history and the display shown kept, until the scale's memory wait is out
(`memoryRefused`, doubled at each refusal), when the plan counts it again; the images drawn
meanwhile follow no layer's motion. A larger deficit, or the device's own refusal, is the plan's own:
the scale steps down or waits. It is bound wherever the set holds it, read by an image whose pass drew it
(`TaaView.layers`), so the analysis's groups stay from a moving image to a still one; the layers
drawn smaller keep it unwritten. Cost on a moving image: each
layer's vertices and fragments drawn once more, each vertex reading its placement's two poses (twelve
texels) and inverting a 3×3 where it moved, the target cleared and each covered pixel writing 4
bytes blended (6.03 MB cleared and stored at 1497×1007); 192 bytes of view; in the reprojection, 4
bytes a texel for the layer's motion, 16 for the translucency and the image where that motion stands
apart, 8 for the distortion's offsets where the refraction is followed — and again at the closest
texel of each grid texel in the shading rejection. Held: a uniform of 192 bytes and a group a view.
At rest: no pass, no write, the target bound and unread, the rejection's share array of zeros and a
uniform test or two a texel.

Open: a reflection on a pane moves like the reflected scene, which neither motion describes; a
particle and a deformed layer follow the scene, with no motion of their own drawn.
