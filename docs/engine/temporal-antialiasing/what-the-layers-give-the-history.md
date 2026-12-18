# What the layers give the history to follow

Part of [Temporal antialiasing](../temporal-antialiasing.md).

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
