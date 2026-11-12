# Classic shadow maps' depth atlas

With `shadowVirtualEnable: false` the lights' classic shadow maps are drawn into a depth atlas (a tile a map, a layer for the movable casters and one for the static casters) and joined to the page pool the readers sample. Eight options, with the reference defaults:

- `shadowCsmCaching` (`false`): a still sun's cascades are kept as drawn, and drawn again whole on an image that moves what they show: the view, its size or its target, the sun's light, a light added or removed, a shadow setting, a caster, the texels a caster's cutout reads (a texture tile landed, a picture copied in: a model's image, a page's canvas or video), the casters' level of detail (`pixelError` among it). Another light's change keeps them. `true` keeps the pages a sliding cascade still covers, until it has slid so far that less than `shadowCsmScrollingOverlapAreaThrottle` of its cached area is covered (`0.75`), or the last slide had to draw more than `shadowMaxCsmScrollingStaticSubjects` static casters again (`5`); it then draws its cache again whole. While cascades are cached their casters take no slope bias.
- `shadowCacheWholeScene` (`true`): the static depths are kept from one image to the next.
- `shadowCachedCastFromMovable` (`true`): `false` leaves the movable casters out of the point and spot lights' shadows.
- `shadowMaxPointCacheUpdatesPerFrame`, `shadowMaxSpotCacheUpdatesPerFrame` (`-1`, no limit): past the limit a light whose resolution changed keeps its previous resolution that frame.
- `shadowWholeSceneCacheMb` (`150`): memory of every atlas of both layers, counted as 32-bit depth. Maps that do not fit are drawn into the pool without a tile; a sun's cascades never go without: their resolution `shadowMaxCsmResolution` is held to the atlas side less one page, so a cascade the atlas cannot hold is drawn in a coarser clipmap level.

The atlas is drawn into only while the maps are classic.

Each light filters its classic shadow with three numbers of its own, saved with the world, refused out
of range — on a light with the `TypeError` of `Fields.set` (`light.shadowBias: ...`), written or
given to its maker; declared with `INVALID_SCENE_LIGHT` — and read by no virtual shadow map, which
places its own bias (as in the reference):

- `shadowBias` (`0.5`, 0 to 4): factor on the constant depth bias; more pushes the shadow off its
  casters, against a surface shadowing itself.
- `shadowSlopeBias` (`0.5`, 0 to 4): factor on the bias a surface grazing the light takes.
- `shadowSharpen` (`0`, 0 to 1): narrows the filtered penumbra around its middle,
  `saturate((s - 0.5) * (shadowSharpen * 7 + 1) + 0.5)`; `0` leaves it as filtered.

The three ride in the light's existing bias word: a light that keeps them costs nothing more.

```js
const world = createWorld('viewer', { shadowVirtualEnable: false }) // classic maps, drawn into the atlas
world.shadows = { shadowCsmCaching: true } // cascades reuse the pages they still cover as they slide
world.shadows = { shadowCsmScrollingOverlapAreaThrottle: 0.5, shadowMaxCsmScrollingStaticSubjects: 10 } // slide further before the cache is drawn again
world.shadows = { shadowMaxSpotCacheUpdatesPerFrame: 2 } // at most two spot lights change their resolution a frame
world.shadows = { shadowCachedCastFromMovable: false } // movable casters leave the point and spot lights' shadows
world.shadows = { shadowWholeSceneCacheMb: 300 } // a larger atlas: more room for the lights' tiles
const lamp = light.spot({ intensity: 30, distance: 15, castShadow: true })
lamp.shadowBias = 1 // the shadow pushed further off the surfaces that cast it
lamp.shadowSharpen = 0.5 // a penumbra four and a half times narrower round its middle
world.addLight({ id: 'key', kind: 'point', position: [0, 3, 0], range: 12, castsShadow: true, shadowSlopeBias: 2 })
```
