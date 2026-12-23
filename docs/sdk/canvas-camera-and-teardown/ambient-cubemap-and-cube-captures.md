# Ambient cubemap, cube captures and planar reflections

## Ambient cubemap

`ambientCubemap`: off until the world is given a cube `{ size, texels }`: face side in texels (power
of two, 16 to 1024) and six faces' linear colours (`6 · size² · 3` numbers, none negative; another form
is refused by name at opening).

An indirect light beside the environment's and the sky light's: diffuse reads the cube along the
normal at the hemisphere-convolved mip; specular along the reflection at the mip its roughness picks,
with the same energy terms as the other sources (coat, cloth fuzz, thin back included).

Settings: `ambientCubemapTintRed`, `ambientCubemapTintGreen`, `ambientCubemapTintBlue` (`1` each, from
0), `ambientCubemapIntensity` (`1`, from 0). No cube, or a black one, compiles no code and binds no
texture.

The mip chain is filtered on the GPU once per cube, over the images a texel budget allows; images
drawn meanwhile light nothing from the cube. `world.ambientCubemap = { ambientCubemap: cube }`
replaces it in the running world — a studio view swapping the light a scene is judged under — and every session opened later takes it;
`{ ambientCubemap: null }` removes the light, and a write that names no cube keeps the one held;
the cube held given again, its texels written in place, is checked and filtered again; `world.ambientCubemap.ambientCubemap` reads the cube held. A cube that is not one is refused (`TypeError`), nothing changed. Translucent surfaces take no light
from it. Agent tool: `trillion3d_set_ambient_cubemap`.

```js
const world = createWorld({
  canvas,
  ambientCubemap: { size: 16, texels: new Float32Array(6 * 16 * 16 * 3).fill(0.4) }, // a grey cube
  ambientCubemapIntensity: 2, // twice its light
})
world.ambientCubemap = { ambientCubemapTintBlue: 1.5 } // bluer, from the next frame
world.ambientCubemap = { ambientCubemapIntensity: 0 } // off: no code, no texture
world.ambientCubemap = {
  ambientCubemap: { size: 16, texels: new Float32Array(6 * 16 * 16 * 3).fill(0.1) },
} // another cube, filtered from the next images
world.ambientCubemap = { ambientCubemap: null } // no cube: the light goes, the texture is freed
```

## Cube captures

`cubeCapture` holds the capture settings. A capture is a scene object
(`explorer.addCubeCapture`): a place the scene is drawn from through six cube faces, read by
surrounding surfaces as far light.

Fields:

- `id` (unique);
- `shape` (`'sphere'` default, or `'box'`);
- `matrix` (sixteen numbers, column-major, metres: translation is the centre; a box's column lengths
  are its half extents, their directions its axes);
- `influenceRadius` (sphere radius, `30` m default, at least `0.08`);
- `boxTransitionDistance` (`1` m: how far inside its faces a box's cube fades out);
- `brightness` (`1`, from 0);
- `captureOffset` (`[0, 0, 0]`: where the scene is drawn from, relative to the centre).

Inside its shape the cube is read by intersecting the reflection ray with the sphere or box, faded
toward the edge; where captures overlap the smallest is read first, the sky light takes the rest. They
light the rough reflection of opaque surfaces (the lobe share neither the screen nor the scene's rays
answer), over the sky light's; where the scene's reflection ray is answered, the capture adds nothing.
A capture is drawn between two images, one at a time, and again when its place moves or a face
setting changes. It is drawn again by itself when what it sees changes — an object or a light
entering, leaving, moving or changing inside its box or ball, or where its cube saw it, through an
opening too (a lamp grown by
its range), a sun, the environment, or the sky light —: read from the distances its cube holds, and
until they are read back, from its box or ball grown to the box captures it meets. It is drawn again
a face per image, the six faces of one capture before another's, the capture waiting longest first,
its cube read as it was until the six are drawn (each face draws the views once, the cause
`captureDue`); a change while it is redrawn has it redrawn once more after. Its own brightness, shape or transition asks
none. `world.recaptureCubeCaptures()` — `explorer.recaptureCubeCaptures()` on a session — redraws
all, a still view's too: the ask draws the main view once to start them (the cause
`reflectionRecapture`), nothing where no capture is held. Its promise is kept once an image was drawn
with every new cube, at once where there is none to make; a capture the device refuses keeps the cube
it had, a page hidden draws nothing until it is shown. An ask made while a capture is drawn has it
drawn once more. A planar reflection is drawn at each image and asks none. Each capture made draws the
views again, lit with it, a still one too (the cause `cubeCaptured` of `world.diagnostic.why`):
the image shows it without the camera moving. A capture refused for good while another is due draws
the views once (the cause `captureDue`), whose next image starts that one; one refused with none
after it asks nothing, and the view rests. A capture due while another holds the engine — a
`capture.surface` result the page keeps, a capture drawing aside — waits for it: disposing that
result, or the end of that capture, draws the views once (`captureDue`), and it starts, the camera
still. The first capture added after
the first image holds no frame: its programs compile behind the images, the surfaces reading no
capture meanwhile, and the view is drawn again once they land (the cause `reflectionPrograms` of
`world.diagnostic.why`).

A page places one in its scene as a node: `object.cubeCapture(settings)` takes the fields above but `id` and `matrix`, its node
giving its place (its world matrix: a box's half extents are its scale) and the session its name.
Shown, it is the session's capture; moved, or its `settings` written, it is written again from the
next image; hidden or removed, it goes.

```js
const hall = object.cubeCapture({ shape: 'box', boxTransitionDistance: 0.5 })
hall.position.set(0, 2, 0)
hall.scale.set(10, 2, 20) // the box's half extents
world.scene.add(hall)
hall.settings.brightness = 1.5 // read from the next image
```

Settings, all run-time:

- `cubeCaptures` (`true`; off, none is made or read);
- `cubeCaptureResolution` (`128`, 16 to 1024, the power of two at or below);
- `cubeCaptureSupersample` (`1`, 1 to 8);
- `cubeCaptureNearPlane` (`0.05` m);
- `cubeCaptureLightPatterns` (`false`);
- `cubeCaptureDiffuse` (`false`): the cube's four smallest mips (1, 2, 4, 8 texels) hold diffuse
  light, which opaque surfaces take from the captures where they reach, in place of the sky light's;
- `cubeCaptureDiffuseReference` (`true`): exhaustive cube convolution; `false`: nine harmonics.

The captures are the `cubeCaptures` module (`world.modules`, on by default, [Modules](../modules.md)),
a switch over `cubeCaptures`: off, no capture is made or read whatever the setting says — the
image `cubeCaptures: false` draws —, nothing of their code is fetched, an ask to capture again
draws nothing, and the scene's captures stay as declared, captured again when it is switched back on.
Their code is fetched by the first image of a scene that holds a capture.

Captures hold the sky past the sky light's distance threshold, where a non-static sky light shines.
Translucent surfaces and strands take no light from captures. Agent tool:
`trillion3d_set_cube_capture`.

```js
explorer.addCubeCapture({
  id: 'hall',
  matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 1.5, -2, 1],
  influenceRadius: 12,
}) // a sphere
explorer.addCubeCapture({
  id: 'room',
  shape: 'box',
  matrix: [5, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, 0, 3, 0, 1],
  boxTransitionDistance: 2,
  brightness: 1.5,
}) // 10 x 6 x 8 m
explorer.setCubeCaptureObject('hall', { brightness: 0.8 }) // the records change, no new capture
explorer.setCubeCapture('cubeCaptureResolution', 256) // every cube is made again
world.cubeCapture = { cubeCaptureDiffuse: true } // the diffuse light of the captures, from the next images
explorer.removeCubeCapture('hall')
```

## Planar reflections

A scene object (`explorer.addPlanarReflection`): the scene drawn again from the main camera reflected
across the plane, in a view of its own at a percentage of the main size, no temporal jitter, clipped
to the viewer's side. Opaque surfaces near the plane and facing it read it as reflection instead of
the screen's and environment's. The image is blurred vertically by a gaussian growing with the
reflected surface's distance behind the plane (`prefilterRoughness`), and fades with distance to the
plane, distance to the box's edges, angle of the normal to the plane's, and roughness (rougher than
0.2 reads none, fully rough at 0.3).

Fields:

- `id` (unique);
- `matrix` (sixteen numbers, column-major, metres: translation is a point of the plane, second column
  its normal, first and third column lengths the factors of the 20 m the box reaches along them);
- `normalDistortionStrength` (`5` m): how far along the mirrored reflection direction the image is
  read; larger distorts more;
- `prefilterRoughness` (`0.01`, 0 to 0.04), `prefilterRoughnessDistance` (`100` m);
- `screenPercentage` (`50`, 25 to 100);
- `extraFov` (`0` degrees, from 0): wider field for the image;
- `distanceFromPlaneFadeoutStart` and `distanceFromPlaneFadeoutEnd` (`0.6` and `1` m);
- `angleFromPlaneFadeStart` and `angleFromPlaneFadeEnd` (`20` and `30` degrees);
- `hidden`: objects the mirrored view does not draw, each with everything under it.

Drawn only while the viewer is on the side the normal points to, the box meets the frustum, and the
camera is perspective. What lies wholly under the plane, or rests on it within a millimetre (the
floor or the water body whose top is the mirror), is always left out of the mirrored image. What
crosses the plane is cut at it in every world, the device's way (`clip-distances` where it has it,
else each pixel): an opaque surface by the mirrored view's own programs, made apart when the first
mirror is drawn — the mirror draws no image of its own while they compile, and a scene with no mirror
makes none of them —; a translucent surface or a particle by the scene's own, which hold the plane's
test in every world, a view without a plane keeping all. The fog of the mirrored image starts at
the plane. Read
by the main view's opaque surfaces alone (not translucent surfaces, strands, water's own reflection or
`world.addView` views); wins over screen, scene and environment reflection where its fade is whole.
Lit by lights and sky light, no light shaft or effect. Its surfaces trace no reflection: a polished
metal or a coat in it reflects the cube captures around it, then the sky light's image at its
roughness — the background with no sky light. Where the view probes find the sky hidden, as in a closed
room or deep under a porch, it reflects their light instead, the mean of what stands around it: one pass over the mirrored image, no ray.
What stands near a metal is seen in it only where a cube capture holds it. Four closed rooms still show
the sky in their mirrored metals: one lit over a fifth as much as the open sky would light it; one in real
lux, whose walls and sky are both brighter than `viewProbeMaxRayIntensity`; one
under a sky lit from one side only, on the few surfaces turned away from that side; and any with
`globalIlluminationMethod: 'screen'`. Place a cube capture in the room: it takes the sky's place.
Drawn before the main view.
The first one added after the first image holds no frame: its programs compile behind the images, the
image showing no mirror meanwhile, and the views are drawn again once they land (`reflectionPrograms`).

```js
// the world is made with createWorld({ cutClipPlane: true }), so the image is clipped to the plane
explorer.addPlanarReflection({
  id: 'lake',
  matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 12.4, 0, 1], // the plane y = 12.4, facing up
  prefilterRoughness: 0.02, // blur the image more
  screenPercentage: 75,
  hidden: [lakeSurface], // the mesh of the water, which would hide its own reflection
})
explorer.setPlanarReflection('lake', { normalDistortionStrength: 2 }) // a gentler distortion
explorer.removePlanarReflection('lake')
```

A page places one in its scene as a node: `object.planarReflection(settings)` takes the fields above but `id` and `matrix` — its plane is the
node's local XZ, facing its local +y, reaching 20 m times its scale along x and z —, and is written,
moved and removed with the node, as a placed capture is.

```js
const mirror = object.planarReflection({ hidden: [lakeSurface], screenPercentage: 75 })
mirror.position.y = 12.4 // the plane y = 12.4, facing up
world.scene.add(mirror)
```

The planar reflections are the `planarReflections` module (`world.modules`, on by default,
[Modules](../modules.md)), their one switch: off, no mirrored view is drawn nor laid — the image a
scene holding none draws, the surfaces reading the screen's and the environment's reflection —,
nothing of their code is fetched, and the scene's planar reflections stay as declared, drawn again
when it is switched back on. Their code is fetched by the first image of a scene that holds one.
