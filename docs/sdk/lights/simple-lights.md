# Simple lights

A simple light is host-supplied, not held by the scene (particles, effects): a point light
with no shadow, light pattern, profile or source size, in all channels. It lights opaque and
see-through surfaces, the volumetric fog and, with `affectsTranslucency`, the translucent light
volume; no shadow map, bounce or ray traced pass.

`world.setSimpleLights(entries)` replaces the list, from the next image; it lasts until another is
handed, across every session the world opens, and may be handed before the first. `[]` takes the
lights away; the session keeps the room of its longest list, so an effect that stops and starts
again loses no lighting history, and gives it back as it closes. A world that hands none reserves
none. An entry out of its range throws `INVALID_SCENE_LIGHT`, and the list held stays.

```js
const world = createWorld('viewer', { controls: 'orbit' })
await world.scene.load('/cache/city/manifest.json')
const sparks = [0, 1, 2, 3].map((i) => ({
  position: [i * 2 - 3, 1, 0],
  radius: 4,
  color: [4e5, 2e5, 5e4], // 40 candelas of red under the inverse square
}))
world.setSimpleLights(sparks)
sparks[0].position[1] = 2 // the world holds a copy: hand the list again to move a light
world.setSimpleLights(sparks)
world.setSimpleLights([]) // none left
```

Entry:

- `position`, `radius`: metres.
- `color`: linear RGB times strength; at inverse square 1 = 1e-4 candela.
- `exponent` (`0`): inverse square windowed by radius; above 0, (1 - d²/radius²) to that power.
- `inverseExposureBlend` (`0`, 0 to 1); `volumetricScatteringIntensity` (`0`); `specularScale`,
  `diffuseScale` (`1`, unbounded).
- `affectsTranslucency` (`false`); `allowSampledLighting` (`false`, see below).
- `sampledCastsShadow` (`false`): sampled lighting traces a shadow ray against scene geometry.
- `lightId` (`{ localId, sourcePrimitiveId }`, whole numbers, absent by default): sampled-lighting
  history identity; none = no history; unique per list.

Radius and colour both nothing: dropped. An equal list changes nothing; a list changing every image
invalidates no cache, shadow map or cube capture.

`world.simpleLight` (also `createWorld` options), reference defaults:

- `directLights` (`true`): whether the scene's lights — the suns and the lamps — and the simple lights
  light the image; `false` counts none of them: no light list, no shadow map, no shaft, no pass of a
  light is drawn, the sky light and the emission alone light the image (the bounce of them included).
  The lights stay declared and shine again when it is back on.
- `allowCheapLights` (`true`); `hairSimpleLights` (`true`): lights hair.
- `sampledSimpleLights` (`1`): in sampled views, `0` none, `1` entries with `allowSampledLighting`,
  `2` all go sampled; the rest use the classic local pass.

```js
world.setSimpleLights(
  sparks.map((p, i) => ({
    position: p.position,
    radius: 2,
    color: [4e5, 2e5, 5e4],
    exponent: 0,
    affectsTranslucency: true,
    allowSampledLighting: true, // the sampled lighting takes it (with the default sampledSimpleLights 1)
    sampledCastsShadow: true, // and traces a shadow ray for it
    lightId: { localId: i, sourcePrimitiveId: emitter }, // its history follows it as the list reorders
  })),
)
world.simpleLight = { hairSimpleLights: false } // the strands ignore them
world.simpleLight = { allowCheapLights: false } // none are lit
world.simpleLight = { sampledSimpleLights: 2 } // the sampled lighting takes every simple light
```
