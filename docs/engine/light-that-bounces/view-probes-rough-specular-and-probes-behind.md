# What pixels read of view probes: rough specular and probes behind a surface

Part of [Light that bounces](../light-that-bounces.md).

- Rough specular: four samples of pixel's GGX lobe (visible normals, Hammersley points, the same
  at every pixel and image: no pixel history averages a draw) of radiance of probes pixel reads,
  each weighed by share of its direction pixel's
  open sky leaves, tone-mapped, bilinear in probe octahedron, mixed toward diffuse light over pi by
  roughness (`integrateWgsl.ts`, `SP_ROUGH_SPECULAR`), for pixel at or under
  `viewProbeMaxRoughnessToEvaluateRoughSpecular` (0.8; `…ForFoliage` for transmitting sheets,
  reflections' level row: 0.4 at `high`, 0.8 above and where off). World probes no longer light
  specular of opaque pixels whose reflection ray is not traced; reflections' resolve reads it
  (`screenRoughAt`, under `screenSpecularOcclusion`).
- Pixel with physical lobes (clear coat) never takes the whole-traced-reflection shortcut: rough
  specular is evaluated on base normal and roughness.
- Sheet back: irradiance of probes along opposite hemisphere, gathered where
  `viewProbeTwoSidedFoliageBackfaceDiffuse` on and level allows (`high` not; `ultra`, `cinematic`
  yes), pixel's own side otherwise (`screenBackAt`).
- Near occlusion keeps bent normal (mean unoccluded horizon-search directions, in pixel
  frame, 11 + 11 + 10 bits, amount in fourth word) where `viewProbeBentNormal` on and level allows
  (`ultra`, `cinematic`); specular occlusion = share of reflection cone covered by open-sky cone.
  Thin double-sided sheet pixels: amount mixed toward 1 by `viewProbeOcclusionFoliageStrength`
  (level row default, 0.7; `balanced` preset writes 1) before blending with history.
- Near occlusion's noise (its slices' angle, its steps' offset, the hemisphere's rays) is the
  blue noise of its texel, not of the pixel the texel stands for: at half size (`high`) that pixel
  is two apart from its neighbours' and moves among its cell's four every image, so the mask read
  there was blue neither across the texels nor in time, and a texel's neighbourhood and images drew
  their few samples as they fell.
- Pixel no probe stands for (none on its plane, none by the gentler plane: a small surface the tile's
  probe and its adaptive samples all missed, or one the adaptive probes' room ran out for), no
  setting (`spPickProbes`): its light is estimated from the probes nearest its plane, the gentler
  plane's weights however little they weigh, else the probes on a lit surface round it by their
  place alone, handed over to as the weights before them fall (`spHandOver`). The integration writes
  it with a noise of -1; the temporal pass shows it as this image's light, and the short-range
  illumination's history leans on it as on no reading. Before, it read nothing: with no history it was written
  black, and a car's rear face a few dozen pixels wide went black and speckled on the images its
  probe was missed, grey on the others. Cost: none where a probe stands for the pixel (a select per
  pixel for the place weights).
- Probe behind a step of the pixel's surface, no setting (`spWay` in `probesWgsl.ts`). The plane
  test weighs a probe's distance to the pixel's plane over the depth, never the way to it. A van's
  rear face at 47 m therefore read the probe of its wheel, 47 cm behind it under the bumper, at half
  weight. Its other corners stood on the road and weighed nothing, so normalisation made that probe
  the face's whole light: the black of the wheel's nook. The way test reads the depth at 16 points from the pixel to the probe's pixel, the
  probe's point last (`spOnSurfaceOnScreen`). The probe stands on the pixel's surface only where
  that surface moves off the pixel's plane by at most two of the pixel's footprints per pixel of the
  way from one point to the next (a surface turned under some 63°), and the way crosses no sky. Any
  pixel or sample whose probes all stand on its surface reads as before, bit for bit. Three places
  use it:
  - The one probe a pixel's weights rest on (`spPickProbes`; the others hold at most a 256th of the
    sum, and the pixel is not foliage). Behind a step it is no reading of the pixel: the pixel is
    estimated from the probes round it, that one left out. If no other probe on a lit surface is
    round it, the pixel reads as before. Its way is always read: such pixels are few.
  - The adaptive placement (`spCoversSample`, `spCovered` in `placeWgsl.ts`; not foliage). A probe
    behind a step covers no sample, so a face only such a probe covered gets an adaptive probe of
    its own.
  - The spatial filter of a moving probe (`spSeenOnSurface` in `spatialWgsl.ts`): a neighbour
    behind a step of its surface gives none (see "Spatial filter").

  In the last two, a way is read only for a probe off the pixel's plane by more than one step's
  limit (`spWayCanFail`): a probe on the plane cannot fail. In the placement, the probe must also
  lie off the image's own plane (`spDepthNormal`: the depth's tangents toward the neighbours on the
  pixel's surface; `spWayCanFailSeen`). A relief map's normal, or that of a surface seen at a
  slant, puts the probes of the pixel's own surface off its shading plane, and on a road seen far
  off the shading normal's slant failed the walk. That made the road's probes look like probes
  behind a step, and its samples took adaptive probes up to the atlas's room. Where the shading
  normal is the image's own, the answer is the walk's, as before. Cost: one walk per such probe of
  a covered sample, and per lone pixel; a point of the walk on the texel of the one before it is
  not read again.

- Probe behind the pixel's surface, no setting (`spBehind` in `probesWgsl.ts`). Beside the probes
  of the van's rear face, its wheel's probe darkened the face by its share. The plane weight of a probe now takes a term more where the probe lies on the far
  side of the image's own plane by more than half a hundredth of the depth (`SP_BEHIND_TOLERANCE`).
  The plane is the depth's (`spEyeNormal`: `spDepthNormal` turned to the eye), not the shading
  normal's, which a relief map turns. The term is 32 times the square of what the probe lies past the
  tolerance, over the depth, added to the plane's own (`SP_BEHIND_SCALE`). The wheel's probe, a
  hundredth of the depth behind, weighed half of the face's own; it now weighs 2^-9 of it, so its
  corner falls under the minimum and its tile's adaptive probes are searched. Both the uniform
  corners (`spInterpolation`) and the adaptive probes (`spPlaneWeights`) take it, in the
  integration alone (`spPickProbes`). The gentler plane's weights a pixel falls back to do not take
  it, so a pixel the term leaves bare reads as it did. These probes weigh as before, bit for bit:
  - a probe in front of the plane (a wall over the floor, the face's probe for a pixel of the
    wheel);
  - a probe on the plane (a slanted road's, a relief-mapped face's own);
  - a probe behind it within the tolerance (a gently rounded body);
  - a sheet's pixel, and the placement's samples.

  A probe behind a convex edge, past the tolerance, weighs less, as the wheel's does. No way is
  walked: a walk cost the integration about 0.27 ms an image even out of its kernel (the gates and
  the list in it, batch 141), and a pass of its own as much again. Cost: the four depths of the
  image's normal at a pixel, and a few products a probe.

- Pixel no probe round it on a lit surface stands for: zero alpha; the lighting gives it none while
  the probes gather light, the sky light's irradiance where they gather none.
