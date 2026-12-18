# The history, its moving samples, its box and its longer reach

Part of [Temporal antialiasing](../temporal-antialiasing.md).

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
shading analysis then on the render texels ([The analysis grid](passes-analysis-and-shading-rejection.md#the-analysis-grid)); changing it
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
its output ([The display finishing](../the-display-finishing.md#the-display-finishing)).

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
