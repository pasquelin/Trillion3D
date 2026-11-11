# Sky module

The sky is one module (`packages/sdk-core/src/modules/sky/descriptor.ts`, `SKY_MODULE`): the air, the
sun, the sky light, the height fog and the clouds of a new world's level, and a backdrop, six parts
each switched alone, off by default. The module manager (`modules/manager.ts`) holds one decision per source
(editor, page, quality, scene) and resolves a module as the strongest source says, per part and per
field (`mergeModuleParts`). A world builds its manager with the sky and stats modules
(`session/world/worldModules.ts`) and starts or stops each, in registration order and the reverse, at
every write of `scene.sky` or `world.modules`.

A module that is off holds nothing. The sky's start is the only place its lights are made and its
parts resolved (`resolveSky`); off, `WorldModules.sky` is `NO_SKY` (no resolved part, no light), the
display carries no fog and no atmosphere, and a pass reading a part reads it from
`modules.sky.resolved`, where an absent part is the pass's gate: no resource made, no pass encoded.
The module's lights hang from no scene (`session/world/skyLights.ts`): the sun is one directional
light aimed by the part's `rotation` (`sunDirection`), the sky light one light of kind `sky`; each
sync shows them after the scene's lights (`session/world/lights.ts`).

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
the sky pass, one triangle at the far plane tested against the scene's depth (`encodeBackdrop`), its
ray the air's (`ndcRayStart`, `ndcRayDir`): the sky surfaces lie over it, the atmosphere skips its
pixels (`skyDrawn`), the fog and the clouds lie over it. Its bytes are colours decoded from sRGB, its
floats linear, as the colour atlas reads a colour map. A picture of another texture, size or storage
is built beside the one shown, which shows and lights until it is built (`frame/render/skyBackdrop.ts`);
`visible` off keeps it held and does nothing else; a disposed texture is let go (`textureDisposals`).
Where it shows a picture, a real-time sky light and a specified cubemap given no cube read it
(`skyLightSource` is `'backdrop'`); where it hands none, the light keeps its own source
(`skyOfLight`). The picture is copied into the light's cube where the view reads it
(`copyPanoramaFaceMain`, `BACKDROP_READ_WGSL`), then filtered as a specified cubemap is
(`captureBackdrop.ts`): a picture or a cube side the light has not lit with is made whole in a frame
and lands (`skyEpoch`, the rays start again); the same picture written or turned is made over the
real-time capture's slices into the other filtered cube and read once whole, the rays reconverging,
nothing landed; its intensity makes no cube — the cube holds the picture at 1 and the light's colour
carries the intensity from the frame it moves in (`effectiveSkyLightColor`, as Unreal's
`GetEffectiveLightColor` scales an HDRI with no recapture), read alike by the programs, the fog, the
rays' restart and the bounce's big change of the lighting —; nothing at rest. A captured scene draws
it in its faces and is captured again for another picture alone, not as it turns, scales or plays
(`captureSceneSchedule.ts`), as Unreal dirties a capture by the light's own setters only. A part
holds its texture by its identity (`partsKey`, `Texture.id`): its writes reach the frame by its
version, and the world hears them for a frame while the sky runs, the sky's start, update and stop
owning the hearing (`createWorldModules`'s `pictured`), heard among the texture records' writes
(`textureJournals.hear`), which a disposal leaves heard. A picture barred — refused, or disposed —
holds nothing and owes no image (`skyBackdropPending`) until it is written again. Without a backdrop
nothing is held and nothing drawn.
