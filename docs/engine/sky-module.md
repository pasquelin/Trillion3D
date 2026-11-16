# Sky module

The sky is one module (`packages/sdk-core/src/modules/sky/descriptor.ts`, `SKY_MODULE`): the air, the
sun, the sky light, the height fog and the clouds of a new world's level, and a backdrop, six parts
each switched alone, off by default. The module manager (`modules/manager.ts`) holds one decision per source
(editor, page, quality, scene) and resolves a module as the strongest source says, per part and per
field (`mergeModuleParts`). A world builds its manager from the engine's table of modules
(`sdk-core/modules/table.ts`, `ENGINE_MODULES`: sky, stats, physics, terrain, particles;
[Modules](modules.md)) in `session/world/worldModules.ts`, and starts or stops each, in the
table's order and the reverse, at every write of `scene.sky` or `world.modules`.

A module that is off holds nothing. The sky's start is the only place its lights are made and its
parts resolved (`resolveSky`); off, `WorldModules.sky` is `NO_SKY` (no resolved part, no light), the
display carries no fog and no atmosphere, and a pass reading a part reads it from
`modules.sky.resolved`, where an absent part is the pass's gate: no resource made, no pass encoded.
The module's lights hang from no scene (`modules/sky/world/skyLights.ts`): the sun is one directional
light aimed by the part's `rotation` (`sunDirection`), the sky light one light of kind `sky`; each
sync shows them after the scene's lights (`session/world/lights.ts`).

**What every world downloads.** The sky's passes, programs, captures, clouds and backdrop are the
`sky` family (`sdk-browser/src/modules/sky/skyCode.ts`), behind a row of the renderer's pass slots
(`SKY_SLOT`, `modules/sky/engine.ts`): a world whose sky module is off downloads none of it. Its word
on a world's images is one gate the world holds and every session reads live (`createSkyGate`,
`skyRuns`, `modules/sky/world/`), off until the module starts and on only while the world's sky has
a part the code draws — the sky light, the clouds, the backdrop (`skyDrawsCode`, read at each start
and update): a sky of air and sun alone fetches nothing —, on in a session no world opened. A
session whose module runs fetches the code as its preparation starts (`skyAhead`), and the
preparation's end waits for it, so the word given after it (`Engine.applySky`) is drawn by the first
image as before. The word is kept for the code (`giveSky`), which takes it at once where it arrived
and at each frame's entry otherwise: a module turned on after a session's first image draws the image
of the module off, no frame held, until the code arrived and every part is ready, then shows the
sky whole in one image. A word given after the first image is never shown half made: its sources
are set, its capture steps and its programs and the air's variants it reads are started off the
frame, while every reader of its parts — the view's clouds, the backdrop, the clouds' shade, the sky
light's read, the light the lit image, the bounce, the fog, the path tracer and the reflection
captures hold — shows none of it (`skyShown`, `modules/sky/shown.ts`); the image that finds the
capture's cube whole and every program landed (`followSkyLanding`) marks the landing, which the next
frame's entry takes (`landDueSky`): told once, the bounce begun again, every part in its image. The
module's stop gives back all a session holds of the sky — the word followed with its sources, the
clouds' material, the sky light's cubes and capture, the clouds' shadow maps, the backdrop, the sky
meshes' capture with its views, every view's clouds and traced sky light and the sky light's read
uniform — (`releaseSky`, `PassSlotCode.release`); a view parked or let go gives back its share
(`PassSlotCode.releaseView`). What every lit pass, ray, cache and blend binds whatever the
module says stays in the renderer (its group of `scripts/build/not-in-renderer-lighting.ts`): the sky
light's read side and stand-in, the `ambientCubemap` setting's cube, and the clouds' read side for
the blends. The other families compose what they share of its code through the doors of its
parts, which no frame of the renderer reads: the path tracer's traced clouds the clouds' material
and the instruments the clouds' maps' debug text (`clouds/engine.ts`), the reflection captures the
sky light's capture (`skyLight/engine.ts`) — files those families share
with the sky's, none of them reaching its family's entry (`skyCode.ts`), so a world whose sky
is off fetches those files with them and never the sky's family. `check:module-borders` holds the
border. The light shafts are no part of the sky: any
directional light asking for them draws them, whatever the module says (`lighting/lightShafts/`).
The core holds what a world reads of the
sky at once, whatever the module says, and nothing else (the sky's group of
`scripts/build/not-in-core-modules.ts`, which `check:bundle-size` holds the core to): the sun its
start makes; the descriptor and the check of a sky option, which `scene.sky` and `world.modules.set`
run before they write (`checkSkyOption`), through each part's rules; the sky's quality settings, a
family of the world's settings, and the levels a preset writes in them; the light shafts' and cloud
shadow map's fields every directional light's maker checks; and a specified cube's reading, which
the `ambientCubemap` setting shares. A light's temperature colour is every light's
(`scene/light/temperatureColour.ts`), no part of the sky.

**One sky light.** The scene keeps one sky light: the last one shown replaces the others, whose
radiance, irradiance and fog factor are dropped, and the fog scatters that light's own
`fogScattering` (not a sum or mean of several). The sun competes with the scene's directional lights
by the air's rule, the brightest of each index.

```js
world.scene.sky = true // the level: air, sun (6 lux, 6500 K), sky light, height fog, clouds
world.scene.sky = { clouds: false, sun: { shadowsClouds: false } } // two words, one object
world.modules.set('sky', { heightFog: false }) // the page, over the scene's
world.modules.state('sky') // { enabled: true, by: 'scene', parts: { …, heightFog: false } }
```

A sun with `shadowsClouds` makes the cloud march read the sun's opaque shadow map, only for the air's
first light (`cloudsReadOpaqueShadow(light, sunIndex)`, `modules/sky/cloudShadow.ts`). A scene saved
before the module is read once into its parts (`session/saved/legacySky.ts`); its sky light keeps
what that scene said: captured once and again when the scene changes, not every image
(`realTimeCapture` off, `sourceType: 'capturedScene'`), with the light's colour, intensity, ground
colour and volumetric scattering.

**The backdrop** (`modules/sky/backdrop.ts`), Unreal's HDRI Backdrop without its mesh: its picture is
held whole on the device by the path a page's picture takes (`createTileScratch`,
`modules/sky/backdrop/picture.ts`), under its own label (`gpuAllocatedByLabel`), and drawn first in
the sky pass — its first draw, in the pass itself, the feedback target written none; in a pass of its
own ahead of it only in an image with no sky surface to draw, or while its program for the pass's
targets compiles (`backdropInPass`, the one with a feedback target started where it is first wanted, no frame held)
(`encodeSkyPass.ts`) —, one triangle at the far
plane tested against the scene's depth (`backdropDrawOf`), its ray the air's (`ndcRayStart`,
`ndcRayDir`): the sky surfaces lie over it, the atmosphere skips its pixels (`skyDrawn`), the fog and
the clouds lie over it. Its bytes are colours decoded from sRGB, its floats linear, as the colour atlas
reads a colour map. A picture of another texture, size or storage is built beside the one shown, which
shows and lights until it is built (`modules/sky/frame/skyBackdrop.ts`); a picture that loads asks no image
drawn, its landing a write that wakes the view (a video's first frame, a picture element's `load` or
`error`, heard where its loading is seen, one hearing an element: `hearPictureLoad`,
`materials/texture/imageExtent.ts`); `visible` off keeps it held and does nothing else; a disposed texture is
let go (`textureDisposals`). The backdrop is no source of the sky light (`skyLightSource` keeps its
three): the frame hands its picture, once built (`SkyLightInputs.backdrop`), to whichever source reads
it, and Unreal's choices follow. A real-time capture draws it as the sky of its faces in the place of
the atmosphere, as a sky material's mesh is drawn (`backdropFaceMain`, `captureFaces.ts`), at its
intensity, the scene's sky meshes laid over it as the image's sky pass draws them over it — their image
letting through what they leave uncovered, the alpha of the meshes' cube (`SkyMeshes.drawFace`) —, the
distant fog and the clouds laid over it as the view lays them, on the capture's own
slices — one state machine, `schedule.ts` —, each filtered cube keeping the intensity its faces were
drawn at, its light carried to the intensity of now where it is read (`readCaptured`'s `scale`: a drag
same-frame, exact at rest, as Unreal's `SkyLight` intensity is applied where the cube is read); a
picture handed, written, turned, scaled or taken back
owes the view the cube that shows it (`oweCubes`), the rays restarted once, as the last cube it owes
is whole (`landed`); what its faces
read over it — the light's part and place, the pre-exposure, the scene's lights (`LightStore.epoch`:
the sun, the fog, the atmosphere), the fog, the clouds and, where the capture draws them
(`capturedClouds`) and they drift or storm (`cloudMaterialReadsTime`), their time — clouds that do
neither, or that it keeps out, are the same in its cube at every time —, the sky meshes' image — is
held from frame to frame while a backdrop is shown (`captureLook.ts`; a world without
one reads none of it), its move owing the cubes too — the rays restarted once a cube under way holds
it, where the capture is sliced; a cube made whole at each image follows a look that moves at each
(the clouds' drift, the eye's adaptation) as a light without a backdrop follows its sky, the rays
restarted for none of it —, and a capture whose look holds, its cubes made whole, is not stepped: a
camera that moves costs nothing. A specified cubemap given no
cube copies it in its place (`copyPanoramaFaceMain`, `capturePicture.ts`), as the HDRI Backdrop gives
its light its cubemap, on the same steps (`encodeRealTime`): whole in a frame for another picture or
turn, a write (a film's frame) over the frames on the slices, the ready cube read meanwhile, at 1, the
intensity carried by the light's colour from the frame it moves in (`skyLightColorScale`, as Unreal's
`GetEffectiveLightColor` reads the light's intensity), read alike by the programs, the fog, the rays'
restart and the bounce's big change of the lighting; another picture or turn lands (`skyEpoch`), a
write of it once the last cube it owes is whole, the picture taken back as its cube is let go: each
cube the light reads made whole with a light the rays have not read, or let go, is told by the
capture once (`SkyLightCapture`'s `landed`), the one place the sky's epoch moves for a cube, and
never at rest. A captured scene draws it in its faces and is captured again for another picture
alone, not as it turns, scales or plays (`captureSceneSchedule.ts`), as Unreal dirties a capture by the
light's own setters only. Each program is made where it is wanted and not before (`backdropSky`,
`createCubemapPipelines`' copies), its light's as soon as the part appears (`prepareBackdrop`). Known
ahead, made ahead; arrived later, swapped in: the backdrop's pass and the programs of the sky light's
capture (`askedPipelines`), its tracing of the clouds among them, hold the frames only before the
session's first image, one rule of the compile ledger (`askedWhileLoading`, `noteFirstImage`); made
after it, they are started, never a frame held — the image keeps the background and the light the
cube it had, the view drawn on while they compile (`skyBackdropPending`, `SkyLightCapture.owed`) —:
the backdrop appears from the image after they land, and the capture begins the cube under way again
with them, the view drawn on until that cube is whole, its light shown then (`restartCube`: one cube
a landing, its 16 slices and the swap with the defaults, 17 images; one image where the capture is
not sliced). A backdrop's picture
is reduced by the device's shared programs, which no session's frames wait for: the picture shown
stays until the next is built. A quality write that changes the shape
of the air makes the capture again and keeps the last one, its cube lighting the scene, until the
new one has a cube (`replaceCapture`, `settleCaptures`). A part holds its texture by its identity
(`partsKey`, `Texture.id`), and every field the module declares as data (`SKY_MODULE.data`: the
texels of the sky light's cube, of its blend's destination and of the height fog's cube) by its own,
a typed array or a plain one, none of its elements read, so a write of the backdrop's `rotation`
beside a large cube costs the sky's settings alone; every other field is keyed by its value. A saved
world reads a cube back as a `Float32Array` made once (`withModuleData`). The texture's writes reach
the frame by its version, and the world hears that texture's writes alone for a frame
while the sky runs, the sky's start, update and stop owning the hearing (`createWorldModules`'s
`pictured`, `textureJournals.hear`), which a disposal leaves heard. A picture barred — refused, or
disposed — holds nothing and owes no image (`skyBackdropPending`) until it is written again. Without a
backdrop nothing is held, nothing compiled and nothing drawn.
