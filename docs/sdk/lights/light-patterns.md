# Light patterns

A light wears a light pattern: a material giving a factor on its colour at each point reached.
Made as `material.lightPattern`; colour is `emissive` times `emissiveIntensity`, times `emissiveMap`
read at the light's projection coordinate across its tile (0 to 1), with the map's own wrap,
filters, repeat, offset, rotation. Default white. No world position or depth; drawn once into one
atlas read by lighting, volumetric fog and translucent layers. The map joins the colour atlas, within
the texture budget. Another member's material: `TypeError`; a mesh refuses it (`INVALID_MATERIAL`). A
[material graph](../material-graph.md#material-graph) wired to `emissive` replaces the parameters.

```js
import { material, light, Texture } from 'trillion3d'

const window = material.lightPattern({ emissiveMap: new Texture(frameImage) }) // a window's panes
const lamp = light.spot({ intensity: 60, position: [0, 4, 0], distance: 20, outerConeAngle: 0.6 })
lamp.lightPattern = window // the light now shines through it
lamp.lightPatternScale.set(4, 4, 4) // metres a tile: up, right, along the light (10.24 each by default)
lamp.lightPatternFadeDistance = 200 // metres from the eye past which it fades (1000 by default)
lamp.lightPatternDisabledBrightness = 0.5 // what the light is where it is faded out (0.5 by default)
window.emissive = 0xffcc66 // a warm tint, written to every light that wears it
sun.lightPattern = window // a sun projects it along its direction
rectLamp.lightPatternConeAngle = 30 // a rectangle: through a cone of 30 degrees (0, flat, by default)
```

Projection: spot maps its cone to the tile; point by longitude/latitude; rectangle by its face plane,
or `lightPatternConeAngle` (≤ 89 degrees) like a spot; sun by its axes, tile repeating every
`lightPatternScale`. Fades to `lightPatternDisabledBrightness` over the last fifth of
`lightPatternFadeDistance`. Declared: `world.addLight({ id, kind, ..., lightPattern: id,
lightPatternScale: [4, 4, 4] })`; scale of three numbers > 0, fade distance > 0, brightness ≥ 0,
`rect` cone angle ≥ 0; any beside no `lightPattern` is `INVALID_SCENE_LIGHT`.

`world.lightPattern` atlas settings (also `createWorld` options; reference defaults):

- `lightPatternAtlas` (`true`): whole system.
- `lightPatternSlotResolution` (128 texels a side, ≥ 32).
- `lightPatternAtlasSize` (4 slots a side, 2 to 16; a light whose material has no slot has none).
- `lightPatternMaxLights` (`-1`, no limit): nearest to the eye kept, suns first.
- `lightPatternFormat` (`'grey'`, the colour's mean; or `'colour'`).
- `lightPatternDeferred` (`true`): opaque lighting and translucent light volume injection.
- `lightPatternFog` (`true`): fog lights; a sun function absent from the atlas is drawn into a fog
  texture.
- `lightPatternFogSupersample` (`2`, > 0): that texture's side over the volume's cells along the
  sun's most-facing axis, cut to a multiple of 32.
- `lightPatternBounce` (`true`): probes' rays and view probes' scene traces.
- `lightPatternTranslucent` (`false`): translucent layers.

```js
world.lightPattern = { lightPatternAtlasSize: 8, lightPatternSlotResolution: 256 } // 64 sharper slots
world.lightPattern = { lightPatternTranslucent: true, lightPatternFormat: 'colour' } // glass, coloured
world.lightPattern = { lightPatternFog: false } // the fog's lamps shine plain; its sun keeps its function, from its own texture
world.lightPattern = { lightPatternFogSupersample: 4 } // a finer texture of the sun's function in the fog
world.lightPattern = { lightPatternBounce: false } // the bounce lights its surfaces with plain lamps
```

The bounce reads the function at the hit surface: a dimming function gives less light, a fully dimming
one casts no shadow ray. A moving (`time`) or changed function re-traces the probes each image.

The light patterns are the `lightPatterns` module ([Modules](../modules.md)), on by default: a
page that says nothing draws them as before. Off, every lamp shines as one that wears none — the
image a view that draws no light pattern shows —: no atlas is drawn, no material's program is
compiled, and neither the surface atlas nor the volumetric fog's sun evaluates one. Nothing is
refused: `lightPattern` and the other fields stay as written, worn again when the module is back
on, and the `lightPattern…` settings stay as written; while it runs they decide as before.

```js
world.modules.set('lightPatterns', false) // every lamp as one that wears none, no atlas held
```
