# Resurrection, the update's views, the reprojection field, material asks and motion blur

Part of [Temporal antialiasing](../temporal-antialiasing.md).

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

(`responsive`, [Temporal anti-aliasing](../../compiler/temporal-antialiasing.md#temporal-anti-aliasing).)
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
upscaler (spatial upscale in the composition where off); frame cadence in `frame/cadence.ts`; see [below](dynamic-resolution.md#dynamic-resolution) and
[SDK.md](../../sdk/canvas-camera-and-teardown.md#canvas-camera-and-teardown).
