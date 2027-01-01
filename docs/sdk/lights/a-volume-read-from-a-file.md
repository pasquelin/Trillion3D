# A volume read from a file

Smoke, fire or a cloud baked in a `.vdb` file, placed in the scene as an object. The compiler reads
the file a node of the source cites by `TRILLION3D_sparse_volume`
([`sparseVolumes.bin`](../../format/sparsevolumesbin.md)); it places nothing by itself.

```js
import { createWorld, material, object } from 'trillion3d'

const world = createWorld('viewer', { controls: 'orbit' })
await world.scene.load('/cache/smoke/manifest.json')
const g = material.graph('volume')
const density = g.channel(g.sparseVolumeTextureSample(1), 'r') // node 1 of the source cites the file
const extinction = g.multiply(density, g.scalarParameter('density', 2))
g.output('subsurfaceColor', g.appendVector(extinction, g.constant(0, 0)))
g.output('baseColor', g.constant(0.8, 0.8, 0.8))
const smoke = object.densityVolume({ source: 1, graph: g })
smoke.position.set(0, 2, -5)
world.scene.add(smoke)
```

- `source`: the rank, in the `nodes` of the source file, of the node that cites the volume; the
  manifest lists it as `sparseVolumes.volumes[].node`. A node that cites none draws nothing.
- `graph`: a graph of the volume domain that reads the file, its extinction in the red of
  `subsurfaceColor`, its colour in `baseColor`, its light in `emissive`. The engine has no graph of
  its own for a volume: **an object with no `graph` is not drawn**.
- `model`: the loaded model `source` and the graph's nodes are ranks of. Needed where several models
  bring a volume at the same node: without it, the one that joined the session first answers.
  `object.densityVolume({ model: fire, source: 1, graph: g })`, `fire` what `world.scene.load` gave.
- Playback of a sequence: `playing` (`false`), `looping` (`false`), `frameRate` (`24`),
  `startFrame` (`0`), `endFrame` (the last), `frame` (`0`), the one shown while it does not play.
- `pivotAtCentroid` (`false`): the object's origin is the volume's centre, else its lowest corner.
- `castShadow` (`true`), `visible` (`true`), `holdout` (`false`), `stepFactor` (`1` voxel),
  `shadowStepFactor` (`2`), `shadowBiasFactor` (`0.5`), `lightingDownsampleFactor` (`2`),
  `streamingMipBias` (`0`), `blockingRequests` (`false`).

Its place is the object's (`position`, `rotation`, `scale`, its parent's) over the transform the
`.vdb` file holds; the place of the source's node is not read. The source must show a mesh too: the
compiler refuses one that shows nothing else (`IMPORT_EMPTY`).

Settings are read at each image: write `smoke.settings.playing = true`, then `world.invalidate()`.
A model loaded after the world opened brings its volumes as one loaded before. `world.scene.remove(smoke)`
gives back what the GPU held of it with the next image; with the last volume, the file's bytes go
after a few images more. A world that places none fetches neither the file nor the volumes' code.
`world.modules.set('volumes', false)` draws none, and
[`world.densityVolumeRendering`](density-volumes-voxel-grids-and-the-volumetric-shadow.md) holds
the settings of all.
