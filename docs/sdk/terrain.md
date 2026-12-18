# Terrain

`terrain.create(world, options)` makes a landscape: a height field cut into
components, each drawn at the level of detail its screen size asks and stitched to its neighbours,
written in place by region, loaded and let go by distance. Its code is a family of its own
(`terrain`), fetched by the first `create`: a page that makes no terrain downloads none of it.

The terrain is a module, `terrain`, on by default, its grass a part, `grass`
([Modules](modules.md)): `world.modules.set('terrain', false)` lets every terrain of the world go —
its components, meshes, textures, collision, grass copies and frame steps —, each left in the scene
with its heights and what was written into it, and built again as it was when the module is back
on. While it is off, `terrain.create` and `terrain.grass` are refused before any code is fetched
(`MODULE_OFF`), as `terrain.grass` alone is while its part is off
(`world.modules.set('terrain', { grass: false })`); a saved scene read meanwhile keeps its terrains
as read, and builds them when the module starts. Until then each is a placeholder node, which the
terrain replaces at the start: a page that holds it looks the terrain up again after the start
(by its name, `getObjectByName`).

```ts
import { createWorld, terrain } from 'trillion3d'

const world = createWorld('view')
const land = await terrain.create(world, { components: [8, 8], grain: 256, quad: 1, heights })
land.writeHeights({ x: 1000, z: 900, width: 21, depth: 21 }, brush) // the vertices it moved alone
land.writeHoles({ x: 400, z: 380, width: 4, depth: 3 }, new Uint8Array(12).fill(1)) // a cave's mouth
land.setComponent(3, 5, false) // an absent component: neither drawn nor solid
land.loadingRange = 1500 // components past 1.5 km of the eye, seen from above, let go
const partition = await world.partition()
partition.addSource({ object: player }) // and those near the player held, as a partition's cells
```

A terrain streams by the world's streaming sources, as its partitioned models do
([A partitioned scene](../engine/a-partitioned-scene.md#streaming-sources)): the eye of every view
it is drawn in while the camera is a source (`worldStreamingCameraSource`, on by default), and the
shapes of each source the page added (`world.partition()`, `addSource`) that streams and asks the
cells activated, read at each frame: each shape where it stands (its node when it names none) — a
terrain has no component loaded and not drawn, so a source that only loads builds none. A view's
eye reaches the terrain's own `loadingRange`; a shape reaches that range times its `rangeScale`, or
its own `radius` when it takes no grid's range. A shape's sector and a source's target grids shape a
partition's cells alone.

## Options

| Field              | Default             | What it is                                                                                                                   |
| ------------------ | ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `components`       | required            | Components along x and along z, whole numbers above 0.                                                                       |
| `grain`            | `64`                | Quads along a component's side: 16, 32, 64, 128 or 256. Any other is refused (`TERRAIN_GRAIN`): the terrain never resamples. |
| `quad`             | `1`                 | Metres between two neighbouring samples.                                                                                     |
| `heights`          | flat at 0           | `components[0] · grain + 1` by `components[1] · grain + 1` heights in metres, row by row along x, copied.                    |
| `material`         | grey `meshStandard` | What every component wears.                                                                                                  |
| `loadingRange`     | `Infinity`          | Metres from a streaming source (a view's eye, a source's shape scaled) past which a component is let go.                     |
| `layers`           | `[]`                | Painted layers, at most 16 ([Painted layers](#painted-layers)).                                                              |
| `physicalMaterial` | the world's         | What a quad no layer dominates is made of.                                                                                   |
| `collision`        | `true`              | Whether its components are solid ([Collision](#collision)).                                                                  |

A bad shape is refused by name (`INVALID_TERRAIN`). The terrain is added to the world's scene; move,
turn or scale it as any node.

## The terrain

| Member                                                                | What it does                                                                                          |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `grid`                                                                | `componentsX`, `componentsZ`, `grain`, `quad`, `levels` (`log2(grain) + 1`), `samplesX`, `samplesZ`.  |
| `material`                                                            | Read and set: every component wears it.                                                               |
| `loadingRange`                                                        | Read and set, above 0 (`INVALID_TERRAIN` otherwise).                                                  |
| `writeHeights(region, heights)`                                       | Heights over the samples of `region` (`{ x, z, width, depth }`), row by row along x.                  |
| `readHeights(region, out?)`                                           | The heights of `region`, into `out` when given.                                                       |
| `writeOffsets(region, offsets)`                                       | Each sample's horizontal offset, x then z, in metres.                                                 |
| `writeHoles(region, holes)`                                           | One flag a quad over the quads of `region`: non-zero a hole, neither drawn nor hit; zero solid again. |
| `setComponent(x, z, present)`                                         | A component absent (nothing drawn, nothing solid, nothing held) or present again.                     |
| `hasComponent(x, z)`                                                  | Whether it is present.                                                                                |
| `levelOf(x, z)`                                                       | The level it wears now, 0 its finest; -1 while not loaded.                                            |
| `onStreaming(listener)`                                               | Hears `{ x, z, loaded }` for each component loaded or let go; returns its remover.                    |
| `layers`                                                              | Its painted layers, in order.                                                                         |
| `writeWeights(layer, region, weights)` / `readWeights(layer, region)` | A layer's weights, 0 to 1, over the samples of `region`.                                              |
| `blendLayers(g, inputs, heights?)`                                    | Mixes one wire a layer in a material graph by the painted weights.                                    |
| `physicalMaterial`, `setComponentPhysicalMaterial(x, z, material)`    | What quads no layer dominates are made of, terrain-wide and by component.                             |
| `surfaceAt(x, z)`                                                     | The quad under a local point, the layer dominating it and what it is made of.                         |
| `heightAt(x, z)`                                                      | The world height of the ground drawn under a world point; `undefined` where none is drawn.            |
| `solidAt(x, z)`                                                       | A promise resolved once the collision under a world point is in the scene.                            |
| `dispose()`                                                           | Lets every component go and leaves the world, its grass ending with it; `destroy()` leaves it alike.  |

A write outside the terrain, with values of another length, or with a height or an offset that is no
finite number, is refused (`INVALID_TERRAIN`) and writes nothing; so are such heights at `create`.

`scene.toJSON` saves a terrain as its own kind — its options and what was written into it, never
the meshes it draws with — and `scene.fromJSON` makes it again in the scene's world;
`scene.exportGlb` writes each present component at its finest level
([Saving a scene](canvas-camera-and-teardown/picking-moving-and-saving.md#saving-a-scene)).

## Painted layers

`layers` (at most 16) are painted a weight a sample, 0 to 1 (`writeWeights`, `readWeights`), taken
as painted: a page painting weight-blended layers keeps a sample's weights summing to 1. Each layer names how the surface mixes it (`blend`: `'weight'`,
`'height'`, `'alpha'`), what
its quads are made of where it dominates (`physicalMaterial`: `name`, `friction` 0 and up,
`restitution` 0 to 1, and what a tyre leaves there, `rubber` (1) and `print` (0), each 0 to 1
([Tyre marks](../engine/tyre-marks.md)) — any other is refused, `INVALID_TERRAIN`, as it is for the
terrain's and a component's) and the least weight that lets it dominate (`minimumWeight`).

A layer `mask: true` is painted only to be read by what names it — a grass's `layer` or
`heightLayer`: a mown strip, a path, a roadside —, never drawn: `blendLayers` takes no input for it
(left out or `undefined` at its rank; one given is never read) and leaves it out of the mix and of
the height layers' renormalising, it dominates no quad (`surfaceAt`, the physics), and it takes
no `blend`, `physicalMaterial` nor `minimumWeight` (each refused by name, `INVALID_TERRAIN`). Its
weights are written and read as any layer's and ride in the components' weight textures; a
terrain's surface graph with masks is the graph of its drawn layers alone, and a four of masks
alone is never read.

The agents' tools (`trillion3d_create_terrain`, `trillion3d_write_terrain_*`,
`trillion3d_set_terrain_*`, `trillion3d_get_terrain_surface`, `trillion3d_dispose_terrain`) name
their terrain by the `id` it was created with, as a light's do.

```ts
const land = await terrain.create(world, {
  components: [4, 4],
  layers: [{ name: 'grass' }, { name: 'rock', blend: 'height' }],
})
const g = material.graph('surface')
g.output('baseColor', land.blendLayers(g, [grassColour, rockColour], [undefined, rockHeight]))
land.material = material.meshStandard({ graph: g }) // each component wears it with its own weights
land.writeWeights(1, { x: 40, z: 40, width: 3, depth: 3 }, new Array(9).fill(1))
land.surfaceAt(41, 41) // { quad, layer: 1, name: 'rock', physicalMaterial }
```

`blendLayers(g, inputs, heights?)` mixes one wire a layer drawn, by its rank (a layer drawn
without its input is refused by name, `INVALID_TERRAIN`): a weight layer adds its input times its
weight, a height layer's weight is `clamp(lerp(-1, 1, w) + height, 0.0001, 1)` and every weighted
layer is then renormalised by their sum, an alpha layer is laid over the others by its weight. The
weights are read under the texture parameters `terrainWeights0`… : each component wears an
instance of the terrain's material holding its own RGBA texture a four layers (`grain + 1` texels a
side), one program for all. Cost: per pixel one texture read a four layers, and each layer's own
inputs; per component `4 · (grain + 1)²` bytes a four layers (264 KB at 256 quads); a write paints
the texels of the components it covers again and uploads the rows of texels it crossed alone
(`Texture.writeRows`).

`surfaceAt(x, z)` (local metres) gives the quad under the point, the layer dominating it (most
weight over its four samples, at least its `minimumWeight`; -1 none) and what it is made of: that
layer's physical material, else its component's (`setComponentPhysicalMaterial`), else the
terrain's (`physicalMaterial`); `null` off the terrain, over a hole and over an absent component,
where a ray or a body meets nothing.

`heightAt(x, z)` (world metres) gives the world height of the ground the terrain draws under the
point: where the world's vertical meets its surface, the terrain moved, turned and scaled as it
stands. The surface is its samples' at its finest level, each quad two triangles cut from its sample
nearest the origin to the farthest, as its meshes and its collision cut them — what bodies and the
character stand on; a coarser level drawn far away lies within `pixelError` of it, and the samples'
horizontal offsets are left out, as the collision leaves them. It reads the samples, loaded or not,
a write at once; `undefined` off the terrain, over a hole, over an absent component and under a
terrain stood on its side. It allocates nothing.

```ts
const y = land.heightAt(120, 80)
if (y !== undefined) tree.position.set(120, y, 80)
```

## Collision

Each loaded component is solid: a hidden static mesh under the terrain, at the component's corner,
whose body is a height field of its `grain + 1` samples a side (`PhysicsHeightField`, Jolt's
`HeightFieldShape`). Each quad is of the
friction and restitution of the layer dominating it, else of its component's, else of the
terrain's physical material; one left out is the terrain material's matter. A hole is a quad of
none: bodies fall through it, rays, vehicles' wheels and the character pass it; shape casts and overlaps still meet it. A write sends the region
it moved alone — heights, or the ranks of the quads a hole or a painted weight touches —, and the
bodies over the ground it changed wake; ground it raises under a body or the character lifts it
by what it rose there. A changed physical material makes the bodies of the components it names
again. The samples' horizontal offsets stay out of the collision. A ray or a contact gives back the collider mesh; `surfaceAt` at its point names the
layer and material.

`solidAt(x, z)` (world metres) resolves once the terrain is solid under the point: the collision
of the component there is in the scene, its body made at the physics' next frame, before its next
step. A character or a body set down there waits for it rather than fall through ground not loaded
yet: at once where it is, else when the streaming loads it (an absent component once present and
loaded). A hole there stays passed through. It is refused (`INVALID_TERRAIN`) at once off the
terrain and on a terrain made with `collision: false`; on `dispose`, `destroy` or `world.dispose()`
before it is solid, and at once when asked after them. The terrain module switched off keeps the
wait: switched on again, it loads the collision and the promise resolves. Nothing waiting, it costs
nothing a frame.

```ts
await land.solidAt(start.x, start.z)
hero.position.set(start.x, land.heightAt(start.x, start.z)!, start.z)
```

Cost: per loaded component, at most `4 · (grain + 1)² + grain²` bytes of static collision (330 KB at
256 quads) counted against `budget.physics.memoryBytes`, and one ADD of `(grain + 1)² + grain²`
words; a write sends `7` words and one value a sample or a quad. `collision: false` makes none.

## Levels of detail

Each component is drawn at the coarsest level whose error — the farthest a sample lies from the
surface the level draws, an offset it drops and a hole's outline it rounds included — shows under the
world's `pixelError` at the component's nearest point: the cluster cut's own rule, so a level changes
below a pixel. Level `L` keeps one sample in `2^L` of each axis, never resampled. A component's side
next to a coarser neighbour is drawn on that neighbour's grid, positions and normals the very floats
it draws: no crack, whatever the two levels, and during a switch too. The level is chosen for every
view the world draws — the main one and each `world.addView` —, at the zoom each is drawn with (its
overscan included): one mesh draws a component in all of them, at the finest level any of them asks. Every view's eye is a streaming source too.
Still views and sources cost one comparison each a frame.

## Builds over frames

What a component is made of is built over frames: a loaded component's collision, box, level errors and weight textures
(its load), then the lists of each level it keeps, one row of samples a piece. A world's terrains
spend the engine's main-thread share of a frame on them (2 ms, its first piece always admitted);
before the world's first image, the whole frame. The components drawing nothing come first, then
those whose level is not built yet, then the levels kept ahead, each the nearest a streaming source
first. A component is drawn and solid once its load is through — its coarsest level first —, and
draws the level it wears until the one the views ask is built whole: a camera cut never stalls a
frame, and the image converges to the levels the views ask. A write over a level being built lands
in it.

## Grass

`terrain.grass(world, land, options)` grows grass where a layer is painted, fed by the layer's weight. Its code is a family of
its own (`terrainGrass`), fetched by the first call; a world without grass steps nothing more.

```ts
const meadow = await terrain.grass(world, land, {
  layer: 'grass', // by name or rank
  varieties: [
    { model: blades, density: 400, endCullDistance: 60, startCullDistance: 40, scaleX: [0.8, 1.2] },
    { model: flowers, density: 20, useGrid: false, alignToSurface: false, castShadow: false },
  ],
})
meadow.instanceCount // the copies grown now
world.foliage = { grassDensityScale: 0.5 } // grown anew at half the density
meadow.dispose()
```

Each variety names a compiled model and its fields, with their defaults: `density` copies per
100 m² where the layer weighs 1 (400, at most 1000), `useGrid` a jittered grid (`true`; `false`, a
Halton sequence) and its `placementJitter` (1), the `startCullDistance` its copies' fade begins at
and the `endCullDistance` past which they are not drawn (100 m each; a start past the end is read
as the end, a sharp cut there, never refused), the `allowedDensityRange` of weights it
grows at (`[0, 1]`), its `scaling` (`'uniform'`, `'free'` or `'lockXZ'`) and `scaleX`, `scaleY`
(up), `scaleZ` ranges, `randomRotation` and `alignToSurface` (`true`) and `castShadow` (`true`).
Any other value — out of its range, or of another kind: a range that is no list of two numbers, a
flag that is not `true` or `false`, a `name` that is no text — is refused by name with its option
(`INVALID_GRASS`) before it is read; a model streamed by cells as `object.instances` refuses it
(`INVALID_INSTANCES`). The grass keeps its own copy of each range: the page's list written later
changes nothing. `enableDensityScaling` (`true`) makes the grass follow
`world.foliage.grassDensityScale` (the foliage quality group).

A variety that gives `blades` in place of `model` is one of blades, which the GPU sows and draws
from its fields rather than copies the CPU places:

```ts
const lawn = await terrain.grass(world, land, {
  layer: 'grass',
  varieties: [{ blades: { height: [0.03, 0.08], heightLayer: 'mown' }, density: 4000 }],
})
lawn.instanceCount // 0: a variety of blades grows no copy
```

Its `blades` take, with their defaults, in real units:

- `height`, the range a blade's height is drawn within, in metres (`[0.25, 0.6]`): a mown lawn
  stands 0.03 to 0.08 m, a meadow 0.2 to 0.8 m; `width`, its width at the root (`[0.004, 0.009]`);
- its shape, each from 0 to 1: `tipTaper` (0.8: 1 a sharp point, 0 a round end), `bend` (0.35),
  `lean` at rest (0.15), `twist` along its length (0.2) and `stiffness` (0.5);
- its wake under a step: `trampleHold`, the seconds a trodden blade stays laid (2.5 s),
  `trampleDuration`, the seconds after which it stands again at the default `stiffness` (5 s), each
  from 0 to 8 s, a duration under the hold read as it; and `trampleDepth`, how far it lies, 0 upright
  to 1 flat (0.5, some 45°: a path read by the grass bent and ruffled, never a strip flattened);
- `clumping` (0.5, 0 to 1): the blades of a clump share their height, facing and colour;
  `heightVariation`, slow swells of the height over wide stretches, their `scale` in metres, above
  0, and the `amount` of height they take away (`{ scale: 25, amount: 0.3 }`); `heightLayer`, a
  painted layer of the terrain, by its name or its rank, whose weight multiplies the height — a
  mown strip, a path, a roadside —, none by default or `null`: a layer the terrain does not paint
  is refused. It shortens the blades, never the grass's cover of the ground: mown grass tillers
  and closes again, so a lawn at a tenth of the meadow's height hides the ground as the meadow
  does — the short blades drawn hold a tenth of their leaf area, the ground under them takes the
  rest (below) —, with no blade more sown;
- its colours in linear red, green and blue from 0 to 1: `rootColor` (`[0.03, 0.08, 0.012]`),
  `tipColor` (`[0.22, 0.35, 0.045]`) and `dryColor`, straw (`[0.45, 0.36, 0.13]`), with
  `dryness` (0.1), `drynessVariation` in patches (0.3), `colorVariation` (0.15) and `groundTint`
  (0.6), each from 0 to 1;
- how it takes the light, each from 0 to 1: `roughness` (0.7), `transmission` (0.5) and
  `opacity` (0.6); and `shadowDistance` (30 m), past which the blades cast no shadow.

The variety takes `density` blades per 100 m² where the layer weighs 1 (2500, at most 500 000),
`startCullDistance` (60 m) and `endCullDistance` (100 m; 0 draws none) — a start past the end
read as the end, a sharp cut there: two settings a form moves apart are never refused for their
order —, `allowedDensityRange` (`[0, 1]`), `castShadow` (`true`), `clearUnderObjects`
(`true`, below), `groundCover` (0.85, below), `tuftCards` (`false`, below) and its own
`enableDensityScaling`, its grass's where it gives none. A field of a variety given `null`, as a
page's JSON writes it, takes its default as one left out: a variety read back from the grass, its
`heightLayer` `null` for none, is taken again as it is.

A blade's real size — its height, its width — never follows the distance nor the quality. The two
cull distances are distances of thinning, not of shrinking: from `startCullDistance` to
`endCullDistance` the blades thin out, the same ones always taken first, and their colour goes to
the ground's. The quality changes the number of blades alone.

Near the eye the blades are sown denser than `density`, by default: seen from above, the ground
would show between them. Within the distance where the variety's own blades, seen from the eye's
height, hide less than `nearCover` of the ground (`0.6`, from 0 to 1; 0 adds none) — their leaf
area, their mean height times their mean width, making it —, the density rises as one over the
distance, so they hide about that share at every distance, and it comes back smoothly to
`density` by the near zone's end: no farther than where the mean blade narrows to a pixel, so it
follows the view's focal length. The added blades follow the same law of size as the others and
never cast a shadow; each comes and goes as the eye moves by its coverage, never popping: drawn
whole at its size, in its own colour, with a share of its pixels cut by the image's blue noise,
which the temporal pass averages. `world.foliage.grassDensityScale` thins them as it thins the
others.

Far off, a blade a few pixels tall is drawn as one triangle, and one seen by its edge, whose width
across the ray is under a pixel, is kept by the chance of that width and drawn a pixel wide: the
coverage stays its own. `tuftCards` (`false`), set by hand alone — no quality and no automatic
setting turns it on —, draws the farthest blades as tufts: from where a blade stands 8 pixels
tall down to 4, blade by blade, each goes to a tuft, and one in four is drawn as a card facing the
eye with four blade silhouettes on it, the others not drawn — the same colour, wind and push as
the blades, the same coverage on average, its pixels cut by the image's blue noise where the
silhouettes do not cover them, which the temporal pass averages. Fewer things are drawn far off,
for a coarser grain there; a blade's real size is the same.

The ground under the blades reads as the bottom of the grass, never as the terrain's bare
material: the blades an image draws hide only a share of it — a few per cent at 5 m at the
default density, less as the rings thin them far off and the fade takes them to
`endCullDistance` —, and where the variety's layer weighs, the terrain's surface takes the rest of
the canopy. Its colour goes toward the blades' mean colour — the root's mixed with the tip's a third
of the way up, tinted by the ground by `groundTint`, dried by `dryness`, darkened as deep in the
canopy as the layer's weight makes it — and its roughness toward the canopy's, the blades' widened
by the spread of their faces about the ground, as far blades of every yaw averaged lay them (so a
far meadow under a low sun keeps a sheen, never a sheet of water's glare), by `1 − exp(−λ)`, `λ` the
depth of the canopy the image does not draw: the variety's leaf area, seen at the view's angle
over the ground, its weight, less what the blades drawn there cover at that distance, after the
world's density, the rings, the fade and the `heightLayer`'s weight, which shortens them and keeps
the canopy whole, the rings' radii those of the view that draws the pixel
(its own focal length, at the size its image is drawn). The blades drawn and this cover make the
whole canopy at every distance and weight, in every view, so no edge shows where the rings thin nor
where the fade ends, and a meadow past `endCullDistance` stays a meadow. The blades take their root
tint and their fade from the ground drawn under them, cover included: the cover's colour is the
blades' mean over that covered ground, so the two read as one canopy. Several varieties on a layer
lay theirs by their share of the canopy.

The cover takes the light as that canopy does, not as a level ground. A far blade's face turns
toward the eye and its normal goes 80 % toward the ground's; the faces the eye sees of a far meadow
lean toward it, dark against a low sun — the light comes through them, by `transmission` — and
bright with the sun behind the eye. So the cover leans its normal toward the eye by its share of the
pixel, as far as those blades' mean, and lets the light through as a thin sheet of their colour,
`transmission` and `opacity` (each variety's weighted by its depth); a blade fading into it takes
that same normal, roughness and light. The blades seen and the cover they fade into send the eye the
same light, within 2 % under a sun 10.9° or 60° high ahead, to the side or behind, seen from 3° to
30° over the ground, 9 % at most at any height (a sun 20° high ahead), where a ground lit as a level sheet sent four times the blades' light against a
low sun — a bright, glossy ground under the last blades — and half of it with that sun behind. It
costs some twenty operations a covered pixel and no texture read; a covered pixel is lit as a
blade's, its thin transmission with it. A page whose material names its `shadingModel` (any but
`fromMaterialExpression`), or whose graph picks its own or gives its own `subsurfaceColor`, keeps
them, its cover lit as a level ground.

Under the blades a fine grass grows too, as in a real meadow: a variety's `groundCover`, from 0 to
1 (0.85), is the share of the ground it hides, at every distance, where its layer weighs fully —
less where it weighs less. Near the eye, where every blade is drawn, the ground shows that share
of grass between the blades; farther, the canopy the image no longer draws is laid over it, so the
cover only grows with the distance: in all, it hides `1 − (1 − groundCover · weight) · exp(−λ)` of
the ground, the blades drawn over it as ever. At 0 no fine grass is laid, and the terrain's own
material shows between the blades near the eye, where every blade is drawn; farther, the canopy
not drawn is still laid, the whole of it past the fade, so far off the ground reads as the meadow
at 0 too.

The cover keeps the ground's grain. The page's base colour is read a second time with each of its
textures five levels coarser — its mean over some thirty pixels about the point; the terrain's
weights and a read at a level of its own are not read again —, and the canopy's colour is the
blades' mean times the ground's luminance over that mean's, each lifted by 0.01, at most 4. Under a
closed canopy the photos' light and dark show as the meadow's own, tinted and darkened to the
blades' colour, and over a few dozen pixels they average to that colour, which the blades drawn far
off meet without a seam. Where nothing is covered the ground is the page's, bit for bit; a base
colour that reads no texture is covered as before, flat.

The cover is laid after the page's own graph, on its `baseColor` and `roughness` outputs —
`blendLayers` or a graph of its own alike —, in a copy of the terrain's `material` its components
wear while blades grow on it. The copy follows
the page's material in place — a value of its graph, a number, a colour; a texture it shares tells
it itself —, and is made again, its program with it, only for a graph of another program or a
field given another object, a texture or a graph; a graph the page gives later is covered then.
Without blades the components wear the page's material itself. A plain material — no graph — is
covered as the graph of its own fields: its `color` times its `map` (read at the map's `channel`),
its `roughness`, `metalness` and emission, the same image where no grass grows; that is a
`meshStandard` or `meshPhysical` one, opaque, uncut, untinted by its vertices, of no other map nor
other field of the physical model (a normal or occlusion map, a coat, a sheen, a transmission, a
specular, an `ior` but 1.5…), which no graph of its fields reproduces exactly. Such a material, a
graph of no `baseColor` or one of closures takes none.

Each field is refused by name as the other options are (`INVALID_GRASS`), and so is a field of the
other kind: `model`, `useGrid`, `placementJitter`, `scaling`, a scale range, `randomRotation` or
`alignToSurface` in a variety of blades, `enableDensityScaling` or `clearUnderObjects` in a variety
of copies. The grass
keeps its own frozen copy of every field. It grows no copy on the CPU: while its grass grows — the
terrain module and its part `grass` on — each variety of blades is held among the world's blades
— its terrain, its layer, its fields —, which every session of the world reads, and is let go as
its grass's copies are: the module or its part switched off, the grass, its terrain or its node
gone. `world.foliage.grassDensityScale` is a factor the GPU reads from the session's settings for
the varieties that scale with it: a new density grows nothing again. A variety's rank among those
the page wrote seeds its pieces and names it in a notice, whatever kind the others are.

`meadow.setVariety(index, changes)` changes the variety of blades the page wrote at rank `index`
live: `changes` is laid over it as if the page had written it so — a field left out keeps its
value, one given as `undefined` goes back to its default, `blades` field by field — and checked as
at the making, each bad field refused by name (`INVALID_GRASS`) with nothing changed. Its shape,
colours, light, density, distances, shadows and `heightLayer` change; no blade is grown again and
no clipmap sent again: the world's blades hold the new fields from the next frame, their
`revision` one more. Another `heightLayer` alone makes the terrain's covered material again, its
program compiled once, for its ground reads that layer's weights. Refused by name too: an `index` naming none of its varieties, a variety of
copies (grow the grass again), `layer` (the grass's: grow the grass again), a grass disposed.

```ts
meadow.setVariety(0, { density: 4000, blades: { tipColor: [0.3, 0.4, 0.05], height: undefined } })
```

Each image, for each view, the GPU sows the blades about the eye and draws them as the surface
they are: a strip curved from its root, standing on the terrain as drawn, written into the image
like any opaque surface — lit, shadowed and fogged as the ground under it is, a thin sheet the sun
shines through from behind (`transmission`, `opacity`), its normal rounded across its width and
blended into the ground's as it narrows on screen — the spread of faces that blend averages away
kept in its roughness, so a far blade nearly flat to the eye never mirrors a low sun —, its colour from `rootColor` (tinted by the
ground's colour by `groundTint`) to `tipColor`, dried by `dryness`, joining the ground's — and the
canopy's light the ground lays there — past `startCullDistance`. The canopy shades each blade down to its root by Beer's law, from the
variety's leaf area — its blades a square metre times their mean height and root width — times the
layer's weight at its root (the share the seeding keeps at a density scale of 1), never below a
floor: a denser or taller meadow is darker at its foot, while a sparse one — the defaults, 25
blades a square metre — is lit nearly to its root (0.98 of the full light there, 0.99 on average
along the blade). A blade a step lays down lies in the open, its shade lifted by its tilt, the
full light once flat. A blade thinner than a pixel is drawn a
pixel wide and kept by the chance of its width, so a far meadow keeps its coverage, never shimmers out. The wind bends the blades
([Wind](wind.md): its gusts and swirls), the softer (`stiffness`) the more, on the world's clock: a
paused world's grass stands still, and a still camera over waving grass is drawn again each image
while the wind blows. A blade's size is the world's metres whatever the terrain's own scale: a
terrain stretched along x or z keeps its blades as tall, as wide and as many to a square metre.
A component the terrain holds but does not draw yet grows no blade.

The bodies that move — the physics' moving bodies and the character in hand, with no call — lay
the blades down as they pass, along the way they move and away from their path, leaving a wake:
under the sole the blades lie `trampleDepth` over for `trampleHold` seconds, then stand back up in a
soft lift, upright by `trampleDuration` — on the world's clock, the lift half again as long for the
softest `stiffness` and half as long for the stiffest. The rim of a step is brushed rather than
crushed and stands first, so a wake narrows as it fades; a step again on it lays it anew. The fine
grass under them (`groundCover`) lies down by the same wake, under the blades laid over it: its
colour on average stays the meadow's — no lighter path painted on the ground —, its surface a little
rougher, leaves pressed flat crossing and curling over one another, so neither it nor a laid blade
mirrors a low sun, until it stands back up with the blades. It shows its blades as it lies: streaks a blade wide and long along the
way it was pushed, in tufts, each blade of its own tone (`colorVariation`) and brighter along its
middle, the path's rim ragged where some tufts lie and others stand — drawn from the ground's
place alone, the same wherever the eye stands, and evened out to their mean where a pixel spans
more than half a blade, a blade as wide and long as the drawn ones whatever the terrain's scale,
the rim's tufts lying on average by the push itself however near the eye. Only the fine grass the
cover laid is laid: a terrain the cover leaves bare lays none, and blades of no width or no length
lay none. It lies on the ground alone: never on a body that moves, nor on what rests on the
meadow a few centimetres off it, a plank or a stone. A page
adds its own: `meadow.addPusher(node, { radius })` makes `node` bend the meadow's blades as a sphere of `radius` metres about its origin does, where it meets them between the ground and their tips — a node higher over the tips than its radius treads none; `radius` above 0, at most 8 m, else
refused by name (`INVALID_GRASS`) —, its speed the way it moves on the world's clock; added again,
it takes its new radius; destroyed, it pushes no more; `meadow.removePusher(node)` stops it. Each
view takes the 64 nearest pushers within 32 m of its eye, a push fading out over its last 2 m.

```ts
meadow.addPusher(ball, { radius: 0.3 }) // the ball lays the blades down as it rolls
meadow.removePusher(ball)
```

### The blades' shadows

A variety with `castShadow` casts its blades' shadows into the sun's shadow maps, on the ground,
on the other blades and on anything under them: the very blades the image draws — the same
places, sizes, holes, layer weights and objects over them —, their width turned toward the sun.
They reach the level of the sun's clipmap holding `shadowDistance` times
`world.foliage.grassShadowDistanceScale` (1, from 0 to 4; 0 casts none): out to between that
distance and twice it, the edge of a level, which moves with the eye. Past it the contact shadows
and the ambient occlusion shade the grass; a variety with `castShadow: false` casts none.

Near the eye, the shadows move with the wind and with what pushes the blades, image after image;
farther, they are drawn once in the blades' pose under the wind's mean speed and kept in the maps'
cache — the gusts and the swirls never draw them again, so a still or a steady meadow costs its
shadows nothing once drawn. The shadows move at the levels of the sun's clipmap where the blades'
sway under the wind spans several texels: `world.foliage.grassWindShadowLevelBias` (3, a whole
number from 0 to 8) levels finer than the first level whose texel spans the sway — more keeps more
of them still and costs less —, and never past a third of the shadow's distance (10 m of the
default 30). Still air moves none; a push moves them out to that third about the blades it bends
alone — the ground its bodies crossed since the grass last stood, grown to steps of 4 m, so a body
that walks on draws the still shadows about it again only as it crosses a step —, and they are
still again, drawn once in the pose of the rest, the image its wake stands back up. The still shadows lean under the wind's mean held to steps of half a metre a second and a
sixty-fourth of a turn: a wind turned a little at each image draws none of them again. A change of a
variety, of the density, of the wind's mean past a step, of the terrain's place or of the two
settings draws the shadows again once; a brush's stroke, or an object's underside drawn into the
grass, draws again the shadows over the ground it changed alone.

Each image casts at most 2048 pieces of a page and 262 144 cells of the lattice a variety, the
shadows moving with the wind half of them at most: an image that clears more pages — the first, a
cut of the camera — casts what fits and the rest at the next images, and never costs more than
that. A page takes half of them at most: under a sun low over high relief its far blades are cut
there rather than drawn again at every image.

```ts
world.foliage = { grassShadowDistanceScale: 0.5 } // the blades' shadows to half their distance
world.foliage = { grassWindShadowLevelBias: 5 } // fewer levels of shadows moving with the wind
```

### No grass under the objects standing on it

A blade grows nowhere an object comes lower than its tip: a rock, a floor, a slab or a deck clear
the grass under them, a high table keeps it — a 0.5 m blade stands under a 0.72 m top — and its
legs clear what they stand on. What clears it is said twice:

- the variety's `clearUnderObjects` (`true`): the objects that leave it to them clear its blades;
- each object's `grassUnder` (`'auto'`): `'auto'` clears them where the object is fixed and opaque
  and the variety says `clearUnderObjects`; `'clear'` always clears them, whatever the object is
  and whatever the variety says; `'keep'` never does, the grass shown under it even in auto.

Fixed: its `mobility` is not `'movable'` — what a page says of an object it moves often, as for
its shadows —, no node from it up holds a dynamic, kinematic or soft body, and a mesh's geometry
is not `'dynamic'`. Opaque: every surface it wears, its file's or the page's (`setMaterial`, a
mesh's `material`), is drawn opaque — none blended (`transparent`), none cut out (`alphaTest`); a
material made see-through or opaque, written in place or swapped, counts from the next image. A glass table, a hedge of cut-out leaves, a rolling
ball keep the grass under them in auto; set them `'clear'` to clear it. A hidden object, one under
a hidden node, and the engine's own nodes (a grass's copies, the helpers) clear nothing.

A compiled model clears by its collision surface (`model.surface()`), each placement and each
copy of its instances, read once a model the first time; a model compiled with no cook, or in a
world whose foliage module is off, clears nothing — each placement by its own world's module, a
model drawn in two worlds clearing in the one whose module runs; its surface is let go once no
object clears by it, and read again as one asks. A surface refused for a cause
that may pass (the network, the cache, a 401, 403 or 404 of a tile, a page served in the place
of its cook, the module stopped during the read) is asked again after an image, then twice as long each time it is refused again, up to about
half a minute; one refused for good (no cook, a cook that does not read, an address cut off, any other 4xx) is
asked again only as the module turns on or for a new load of the model. A skinned part holds no collision surface and
clears nothing. A page's mesh (`object.mesh`, `object.instanced`) clears by
the triangles it draws, each copy of an instanced one: its geometry is read once, and again only
when its `version` moves, never copied at an image; a mesh bent by a skin, a morph or the waves
clears nothing. A copy clears only where it is drawn: one past `count`, one hidden
(`setVisibleAt`) and one a model's instances leave out at the world's foliage density
(`enableDensityScaling`) clear nothing. A copy or an object past its `maxDrawDistance` still
clears: what clears is the world's, shared by every view whatever its eye, so the grass under it
does not flicker as the eye comes and goes across that distance.

```ts
rock.grassUnder = 'auto' // the default: a fixed, opaque rock clears the blades under it
glassTable.grassUnder = 'clear' // see-through, yet no grass through its top
bridge.grassUnder = 'keep' // the grass shown under it even in auto
terrain.grass({ layer: 'grass', varieties: [{ blades: {}, clearUnderObjects: false }] })
```

How it is drawn: the objects that clear are seen from below, orthographically, in the terrain's
own metres, into eight nested levels of 256² texels about the eye, the finest a texel of 1/16 m
(16 m across), each level twice the last (the eighth 2 048 m across). A texel holds the lowest
point of the objects over it — a lower bound, never above any triangle — and how far its centre
lies inside or outside their outline: read between four centres, the outline falls where the
triangles' edge does, within a hundredth of a metre at the finest level, never at a texel's
border, so a rock has no empty ring about it and no blade rooted inside its edge pierces it. An
object thinner than a texel (a post, a rail, a leg) clears the texel that holds it and no more.
A blade's tip stands where it stands in the world: on a terrain stretched up, a blade is as tall
as on any other, and clears by that height.
A blade is tested where it is sown, before it takes a place, and so are the blades the shadows
sow: a cleared blade casts no shadow. A tile of the first pass whose every root lies under an
object lower than it is dropped whole.

The map is drawn on the processor and sent only as it changes: an object that comes, goes, moves
or changes its `grassUnder`, its mobility, its material or its visibility is drawn again about
where it stood and where it stands; a level's window follows the eye once it lies more than a
texel from its middle, drawing the rows and columns it brings in, so an eye that shakes about a
texel's border redraws nothing and flips no blade; a still eye over still objects draws and sends
nothing, an image costing a look at each object (under a microsecond for a hundred) and
allocating nothing. The drawing is spread over the images, about a millisecond each, the finest
level first and, within it, the nearest the eye: a drag in a dense scene never stalls an image.
Until a texel is drawn, the blades there read the next level that knows it, or none: where an
object stood the grass grows back at once; where one comes the grass shows a moment under it,
never a hole where nothing stands. Each view holds 2.7 MB on the device and 2.6 MB on the
processor for each terrain whose varieties read it, and 1.2 MB more once it first draws.

`terrain.grassBladeDefaults` and `terrain.grassModelDefaults` hold every field of a variety of
blades and of copies (but its `model`) at its default, frozen to their lists, read without
fetching the grass's code: what a form or a preset starts from, the values above in one record.
`terrain.grassModelDensityMost` is the most a variety of copies' `density` takes (1000), what a
form bounds its field by.

Grown as follows: each variety over each component, cut
into subsections a side past 65 536 copies, `⌈√(area · density / 100)⌉` cells a side; each cell's
point jittered by two numbers of the piece's (its seed the grass's name, the
component's place, its subsection's and its variety's rank), kept where the layer's weight —
bilinear between the four samples about it — lies in the range and is not below the next number
drawn, never over a hole; set on the triangle of its quad as drawn, then scaled, turned about its
up and its up laid along the triangle's normal. On the grid: an
offset moves the drawn surface, not the grass, as it moves no collision. Each piece is one model's
instances (`object.instances`) under `meadow.node`, a child of the terrain: drawn, culled and faded
per copy on the GPU (`perInstanceRandom`, `perInstanceFadeAmount`), decoration, passed by a pick
and a query (`world.raycast`, `world.raycastNow`; `helpers` meets it): neither selectable nor colliding, never saved — a page grows its grass again.

A piece grows once a view's eye comes within 1.3 times its variety's end cull distance and its
component is drawn, and is let go past 1.4 times (`grass.GuardBandMultiplier`,
`grass.GuardBandDiscardMultiplier`). The nearest grows first: a search for it, then one column of
its grid, each a step in the world's terrain budget ([Builds over frames](#builds-over-frames)),
and it is placed once whole. A write of heights, weights or holes over a component grows its pieces
again, written into the copies they had where those hold them; outgrown, made anew with a quarter more room, the copies before drawn until
the new ones are: never an image without them.

A frame the terrain works — an eye moved, a write — walks the components within the farthest grow
band of each eye, each once, and begins a lap of the pieces whose copies stand: 64 of them looked
at a frame, those past their band let go, the frames asked until the lap ends (a world draws on
demand). A piece past its band a few frames longer costs memory alone: its copies past their end
cull distance are drawn by none. A still camera over grown grass walks nothing and allocates
nothing; a moving one allocates nothing.

A variety whose model can be copied no more — destroyed, or found to stream by cells once its one
cell was read — is told once on the world's notices (`grass-variety-left-out`: `grass`, `variety`,
`reason`) and left out, its copies let go; the rest of the grass grows on. `meadow.dispose()` lets
every copy go, those standing and the outgrown ones waiting, and destroys `meadow.node`; a second
call does nothing. Its terrain disposed or destroyed, or its node destroyed, the grass ends with
it at once, whether the terrain module runs or not.

## Costs

Measured in Node on an Apple M-series, a terrain of 8 × 8 components of 256 quads, 4 km²:
choosing the levels while the eye moves costs 2.4 µs a frame (median; 51 µs at the 99th
percentile), 0.3 µs a still frame; building a level costs up to 53 ms for a component's finest
(66 049 vertices), spread over frames ([Builds over frames](#builds-over-frames)). A brush dab of
21 × 21 samples writes in 0.06 ms; the frame that uploads it, the world's dynamic read included,
3.9 ms (median) for 176 KB sent. Loading the 64 components costs 0.3 to 0.9 s of main thread (as
busy as the machine is), spread over frames, their collision about 0.1 s of it with 4 layers — 34
MB of ADD words for the physics worker, packed in 25 to 60 ms; a dab then sends it 1.9 KB (0.02 to
0.03 ms).

Grass, in Node on the same machine: a piece of 16 384 cells (a 64 m component at 400 a 100 m²)
grows in 3.3 ms (203 ns a cell), 13 µs a step; with every piece grown, a still frame costs 0.2 µs
and a moving eye's 3.5 µs for 64 pieces. Each copy is one row of its model's batch, as an
instanced static mesh's: no node, no placement, no light nor body of its own.

The blades' ground cover costs one more program for the terrain's material, compiled as a grass
of blades starts or stops on it; per pixel of the terrain some fifty arithmetic operations a
variety and no texture read where the page's graph reads the layer's weights already
(`blendLayers`), one where it does not; per image, a comparison a variety, its four vectors written
again only when its fields or the world's density change.
