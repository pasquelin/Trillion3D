# The passes, the analysis grid, the flicker measure and the shading rejection

Part of [Temporal antialiasing](../temporal-antialiasing.md).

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
  convergence too. See [A moving history's four samples](the-history.md#a-moving-historys-four-samples) for the
  clamp in motion, [A still pixel's longer reach](the-history.md#a-still-pixels-longer-reach) for the still
  pixels of an image where something moves.
- Flicker period, frame rate cap and parallax speed: `view.exposure.zw` and `view.rates.x`
  (`flickerRates.ts`); a period of 0 skips the measure.
- `temporalHistoryValidityBilinear` (`false`): a program of its own (`TaaExecution.oneTap`),
  compiled off the frame as it is turned on; the update reads the history's
  validity by one bilinear tap where the colour takes five Catmull-Rom taps, four
  reads fewer a moving pixel. The validity read differs from the five taps' by `VALIDITY_TAP_BOUND`
  (9/32) of a step it meets at a texel's corner, by none at a texel's centre or where it is even;
  off, the update's text holds none of it (`validityTap.test.ts`).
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
