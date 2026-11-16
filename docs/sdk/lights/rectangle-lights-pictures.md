# Rectangle lights' pictures

A `rect` light may map a picture on its face (colour multiplied by it):

- `sourceTexture`: registered picture id.
- `sourceTextureScale` (`[1, 1]`, each above 0 to 1): share shown.
- `sourceTextureOffset` (`[0, 0]`, each 0 to 1): share start.

On a `light.rectArea` node the picture is a texture: `panel.sourceTexture = texture` (`null` default) draws
its image into the atlas, again at each `texture.needsUpdate = true`; its x runs along the node's x, its
top edge toward its y. Other kinds refuse it.

Picture runs along `right`, top edge toward `cross(direction, right)`. Other kinds, or scale/offset
without `sourceTexture`: `INVALID_SCENE_LIGHT`. `world.setRectLightTexture(id, image)` registers an
`ImageBitmap` or image (`null` forgets it; unregistered = plain rectangle);
`world.refreshRectLightTexture(id)` flags in-place change. One square atlas, slot per picture and
share.

Read by: diffuse, specular, thin transmission, surface cache cards, sampled lighting; fog with
`volumetricFogRectLightTexture` on (`false`); translucent forward programs with 17 sampled textures
a stage (16: plain). Not the translucency lighting volume; reflection and bounce rays use surface
cache light.

`world.rectLightAtlas` settings (also `createWorld` options), reference defaults:

- `rectLightAtlasMaxResolution` (`4096`, 64 to 16384): texels a side; past it, mips pack smaller.
- `rectLightAtlasFilterQuality`: `0` 2 by 2 box, `1` Gaussian.
- `rectLightAtlasMaxTextureRatio` (`2`, 1 to 16): most aspect ratio unstretched.
- `rectLightAtlasFormat`: `0` 11/11/10 bits (16-bit floats if undrawable); `1` four 16-bit floats.
- `sampledLightsTexturedRectLights` (`true`).
- Off/0 switches: `rectLightAtlasForceUpdate`, `rectLightAtlasResetOnChange`, `rectLightAtlasClear`,
  `rectLightAtlasDebugClear`, `rectLightAtlasDebug`, `rectLightAtlasDebugMipLevel`.

```js
world.setRectLightTexture('window', await createImageBitmap(blob))
world.addLight({
  id: 'window-light',
  kind: 'rect',
  position: [0, 2.5, 0],
  direction: [0, -1, 0],
  right: [1, 0, 0],
  size: [2, 1],
  range: 12,
  intensity: 8,
  sourceTexture: 'window', // the picture registered above
  sourceTextureScale: [0.5, 1], // the left half of it
  sourceTextureOffset: [0, 0],
})
world.rectLightAtlas = { rectLightAtlasMaxResolution: 2048, rectLightAtlasFilterQuality: 1 }
world.rectLightAtlas = { rectLightAtlasDebug: true } // draws the atlas over the image
world.volumetricFogRectLightTexture = true // the fog's cells tint a rectangle's light by its picture
```

The pictures are the `rectLightPictures` module ([Modules](../modules.md)), on by default: a page
that says nothing draws them as before. Off, every rectangle shines as one that names no picture —
the image a scene whose rectangles name none draws —: no atlas is made nor drawn, and the lit
programs are those of a scene with no pictured rectangle. Nothing is refused: `sourceTexture` and
its share stay as written, a picture registered while it is off stays registered, both worn again
when the module is back on, and the `rectLightAtlas…` settings stay as written.

```js
world.modules.set('rectLightPictures', false) // every rectangle plain, no atlas held
```

A rect has four **barn doors** hinged on its edges, each `barnDoorLength` metres long (`0.2`, at
least 0) and opened `barnDoorAngle` degrees from the face's normal (`88`, 0 to 90): they shade the face
from each point they stand between it and, so the beam narrows as they close, its light and its
picture both (the part of the picture the point still sees). From 88 degrees up, or at length 0, they
lie flat and shade nothing: such a rect costs nothing more. Read by the direct light, the sampled
lights, the ray-traced shadows and the light shapes; not by the path tracer, the translucency lighting
volume nor the fog. Other kinds refuse the fields (`INVALID_SCENE_LIGHT`).

```js
const panel = light.rectArea({ width: 1, height: 1, intensity: 30, distance: 10 })
panel.barnDoorAngle = 30 // the doors half closed: a narrower beam
panel.barnDoorLength = 0.4 // longer doors, a sharper cut
world.addLight({ id: 'box', kind: 'rect', position: [0, 3, 0], direction: [0, -1, 0], right: [1, 0, 0], size: [1, 1], range: 10, intensity: 30, barnDoorAngle: 45 })
```

`transmission` (`false`): light shines through subsurface-profile surfaces it shadows; `movable`
shadow-casting only. Non-boolean: on a light, the `TypeError` of `Fields.set`
(`light.transmission: must be a boolean, ...`), written or given to its maker; declared,
`INVALID_SCENE_LIGHT`.

```js
const lamp = light.point({
  intensity: 20,
  position: [0, 3, 0],
  distance: 12,
  castShadow: true,
  mobility: 'movable',
})
lamp.transmission = true // the profile surfaces it shadows glow where its light goes through them
```

Declared: `addLight({ ..., mobility: 'movable', transmission: true })`.

`mobility`: `'static'` (baked; no dynamic shadow), `'stationary'` (**default**; colour and intensity
may change) or `'movable'`. Other: on a light, the `TypeError` of `Fields.set`
(`light.mobility: must be one of ...`), written or given to its maker; declared,
`INVALID_SCENE_LIGHT`. Read by the volumetric lightmap
(`mobilityOf(light)`, `scene/light/fields.ts`).

```js
const lamp = light.point({ intensity: 20, position: [0, 3, 0], distance: 12 })
lamp.mobility = 'movable' // 'static' | 'stationary' (the default) | 'movable'
world.addLight({
  id: 'lamp2',
  kind: 'point',
  color: [1, 1, 1],
  intensity: 20,
  castsShadow: false,
  position: [0, 3, 0],
  range: 12,
  mobility: 'static',
})
```

A rect light shadows like a point light (cube out to `range`); none behind its plane. Penumbra: cone
toward its centre, radius half its width (`shadowRayCountLocal`, `shadowSamplesPerRayLocal`). Node
`distance` = declared `range`:

```js
const panel = light.rectArea({
  width: 2,
  height: 1,
  intensity: 30,
  position: [0, 3, 0],
  distance: 12,
  castShadow: true,
})
panel.rotation.x = -Math.PI / 2 // a node's face looks down its −z: turned to look down −y
panel.shadowsFog = true // its shadow map also shadows the fog volume
world.addLight({
  id: 'panel',
  kind: 'rect',
  position: [0, 3, 0],
  range: 12,
  direction: [0, -1, 0],
  right: [1, 0, 0],
  size: [2, 1],
  color: [1, 1, 1],
  intensity: 30,
  castsShadow: true,
  shadowsFog: true,
})
```

`shadowResolutionScale` (`1`, 0 or more; point, spot, rect; refused on a sun) scales shadow
resolution, gating shadow and fade (see [Local lights' shadow
gates](../../shadows/local-lights-shadow-gates-and-distant-lights.md#local-lights-shadow-gates-and-distant-lights)):
`0` none, above 1 keeps far shadows longer, below 1 drops them sooner.

```js
const lamp = light.point({ intensity: 20, position: [0, 3, 0], distance: 12, castShadow: true })
lamp.shadowResolutionScale = 2 // keeps its shadow farther than a lamp left at 1
world.addLight({
  id: 'far',
  kind: 'point',
  position: [0, 3, 90],
  range: 12,
  color: [1, 1, 1],
  intensity: 20,
  castsShadow: true,
  shadowResolutionScale: 0.5,
})
```

Forward light (volumetric fog, clouds' shade on translucent surfaces,
[ENGINE.md](../../engine/transparent-surfaces.md#transparent-surfaces)) = the directional light of
highest `forwardShadingPriority` (whole, at least `0`, default `0`); ties: greatest colour times
intensity, then first added. Invalid: on a light, the `TypeError` of `Fields.set`
(`light.forwardShadingPriority: ...`), written or given to its maker; declared, invalid or
non-directional: `INVALID_SCENE_LIGHT`. The sky's sun part
takes it.

```js
const sun = light.directional({ intensity: 10, position: [-50, 70, 0] })
const lamp = light.directional({ intensity: 30, position: [20, 40, 0] }) // brighter: the fog follows it
world.scene.add(sun, lamp)
sun.forwardShadingPriority = 1 // the sun now, whatever the lamp's brightness; a write reaches the world at once
world.scene.sky = { clouds: true, sun: { forwardShadingPriority: 1 } } // the sky's own sun, the same field
```

A 16×16 screen tile lists up to 64 lights. Past 64 shadow slices a caster is unshadowed
(`shadowCastersUnsliced`). Pool: [SHADOWS.md](../../shadows/memory.md#memory).