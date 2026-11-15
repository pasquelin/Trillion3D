# Instanced meshes

Meshes sharing one shape and one material are drawn as one batch on their own, each a row of it. A
forest or a field of rocks needs no node per placement: `object.instanced(geometry, material,
capacity)` is one mesh drawn at up to `capacity` placements, each a matrix in the mesh's own frame —
it stands at the mesh's world times its matrix —, culled and its detail chosen on its own as any
row; one material, one `visible`, one `castShadow` for all. Its placements start at the mesh's pose
(identity), every one drawn until `count` says fewer (the first ones).

- `setMatrixAt(index, matrix)` writes one placement, `setMatrices(matrices, start)` a run of them
  from a `Float32Array` (sixteen numbers each, column after column), `getMatrixAt(index, target)`
  reads one; a hand write of `instanceMatrix.array` ends with `instanceMatrix.needsUpdate = true`,
  the runs written named first by `addUpdateRange` (every placement when none is). Only the
  placements written are written again before the next frame. Moving the mesh sends its world
  alone, its placements composed on the GPU whatever their number; hiding it or changing how it
  casts writes them all.
- `setVisibleAt(index, visible)` (`boolean`, every placement `true` at first) hides one placement or
  shows it again, its matrix kept: hidden, it is culled as one past `count` — drawn in no view,
  casting no shadow, projecting no decal —, and only its row is written and sent; `getVisibleAt`
  reads it, a copy (`clone`) keeps it, a glTF export leaves a hidden placement out. A lamp of many
  turned on or off is one call, never a `setMatrices` that reorders the placements.
- Motion — what the motion blur and the temporal antialiasing read — follows a placement, not its
  rank. A page that writes a placement at another rank — a list kept compact as it culls, a pool
  that reuses its places — needs to say nothing: the engine compares the matrices written. A rank
  whose new matrix is, all sixteen numbers to the bit, the one another rank held at the last drawn
  frame takes that rank's former pose as its own: the placement changed rank, not place, and moves
  by the mesh's own move alone. A rank whose matrix no rank held is a new placement, drawn with no
  motion, when it was not drawn then or when the placement it held then now stands at another rank;
  otherwise its placement moved where it stands. Equal matrices are one look: of the ranks that
  held it, the one that took it last is followed. A placement that both moved and changed rank in
  one write cannot be followed: that frame it is drawn with no motion when its rank's former
  placement stands elsewhere now or its rank was not drawn, and otherwise is measured from the pose
  of the placement its rank held — as a move in place. The comparison costs one per placement
  written whose matrix stayed, a few lookups per one whose matrix changed, nothing for the others.
- A ray that meets one answers the mesh as `object` and the placement's rank as `instanceId`.
- A write past the capacity, a count that is no whole number up to it, matrices that are not
  sixteen numbers each, or a visibility that is no `boolean` are refused (`INVALID_INSTANCES`).
- Its placements are no body of the physics and merge into no cell of the static placements
  (`assemblies/`); as a loaded model's, its parent's children are written by the CPU rather than
  composed on the GPU.

```js
const trees = object.instanced(trunk, bark, 10_000)
const placed = new Float32Array(10_000 * 16)
for (let i = 0; i < 10_000; i++)
  placed.set(math.matrix4().makeTranslation(x(i), 0, z(i)).elements, i * 16)
trees.setMatrices(placed)
world.scene.add(trees)
const hit = await world.raycast(ray) // hit.object === trees, hit.instanceId: the tree hit
```

## Copies of a mesh or of a compiled model

`object.instances(source, { capacity })` takes either source and holds the same placements API
(`setMatrixAt`, `getMatrixAt`, `setMatrices`, `count`, `instanceMatrix`):

- a mesh gives an instanced mesh over its shape and material, as `object.instanced` does;
- a compiled model (`scene.load`) gives a `ModelInstances`: every mesh of the model drawn at each
  copy, as the reference's instanced static mesh component. It is one more placement of the model,
  holding `capacity` ranks rather than one: each mesh of the model draws one more row per copy in
  the batch its other placements are drawn from — the same pages, images and buffers. Nothing is
  made per copy but its rows: no node, no placement object, no light of the file, no body.

Each copy is culled and its detail chosen on its own. `maxDrawDistance` (0, none) is tested per copy
at the centre of the whole copy's bounds — every mesh of a copy of several (a tree's trunk and crown)
at that one point, the point its fade is measured to —, as the reference culls an instance whole at
its bounds' centre (`InstanceEndCullDistance` under Nanite), and stands in for the distance each mesh
of the file names; `visible`, `castShadow` (`true`: the meshes cast as the file
says) and a material set in a slot (`setMaterial`) are one for all. A ray that meets a copy answers
the object and the copy's rank as `instanceId`; an outline or a ray filter naming the object names
every copy. A copy written at another rank keeps its motion as an instanced mesh's placement does
(above): every mesh of it follows the rank whose matrix it took.

What each copy carries to its surfaces' graphs, as the reference's instanced static mesh:

- `instancingRandomSeed` (a whole 32-bit number; `InstancingRandomSeed`): copy `i` draws the
  `i`-th number in `[0, 1)` of the sequence it starts (`FRandomStream.GetFraction`), which a graph
  reads as `perInstanceRandom()`. 0, the default, as the reference's, seeds the copies anew: the
  model's address and the object's rank among its placements mixed, the same in every world built
  alike. Written, every copy is written again.
- `enableDensityScaling` (`false`; `bEnableDensityScaling`): copy `i` is drawn only where its random
  number is not above the world's foliage density (`world.foliage.foliageDensityScale`, the
  `foliage` quality group's: 0, 0.4, 0.8, then 1), as the reference keeps an instance under
  `foliage.DensityScale`; a new density writes those copies again.
- `instanceStartCullDistance` (0) and `setCullDistances(start, end)` (`SetCullDistances`, `end`
  written to `maxDrawDistance`): a graph reads `perInstanceFadeAmount()`, 1 nearer than the start, 0
  at the end, the eye's distance taken to the centre of the whole copy's bounds — every mesh of a
  copy of several (a tree's trunk and crown) measured to that one point, the reference's instance
  `LocalBoundsCenter` —, both at the view distance's scale — an offset shrinking a copy by it, its colour or its mask fades it out before
  `maxDrawDistance` culls it: the fade and the cull share that one point and that one band, so no
  mesh of a copy goes before another, nor before its fade took it whole. Shadows: a copy's cached shadow pages keep the fade they were drawn with, as the reference's
  (`ShadowCacheInvalidationBehavior` `Auto` invalidates for a transform or an offset, never for a
  fade); `copies.shadowCacheInvalidation = 'always'` draws its pages again every image, as the
  reference's `Always`.

Cost: each copy's row carries five floats (`PlacementRows.instanceData`: its number, its object's
fade group, and the whole copy's centre in the row's mesh frame, found once a mesh of a write); its
placement's record takes no word more (the number in its last free word, the group above the custom
depth's bits); the groups — one a pair of distances — are a table of a word each per world, sent
again at a new view distance scale alone. A page that places no copy downloads none of this code.

**A world that draws no copy runs the programs, records and bindings it ran before copies**,
chosen per world (`WebgpuVisState.drawsCopies`, from the first record of a copy made): the decode of
seven buffers, the path tracer's 96-byte hits, the scene trace's parameters and table, a translucent
item's 28 words, every graph's context, the cut's, the tree leaves', the casters' and the scene trace's culls by the
draw distances (their texts and layouts those of before copies, byte for byte). The only text that moved is the name two words of padding
take in the drawn cluster's and the placement's record structs (`PageInfo.random`, `fade`;
`PlacementInfo.random`): no byte more, no instruction more. Once a world draws a copy:

- the decode binds an eighth buffer, the fade groups' table, and reads a copy's number, group word
  and centre for a record that names a number or a group alone; its variant compiles as soon as the
  copies' code arrives, and until it is ready the copies draw with neither, never a frame held;
- once a copy that fades is drawn (`fadesCopies`: a copy whose `maxDrawDistance` names an end), the
  camera's cut binds the placements' records (a fifteenth binding), the placement tree's leaves
  likewise (a seventh) and the sun's casters' candidates too (a ninth), and each measures such a copy
  to its whole copy's centre for its draw distance, as the scene trace's culling does from its copy
  words. A leaf of such a copy holds that centre in its box, so a group of the tree holds every
  point its placements are measured to, as the reference's chunk holds its instances' bounds, and
  the groups are culled by their farthest distance as before copies: a world of copies tests the
  placements a world of none does. Each variant compiles off the frame, the culls as before until it
  is ready, never a frame held; the cut takes its own once every leaf holds those centres. A device
  that grants a shader stage eight storage buffers, WebGPU's guarantee, keeps the casters' candidates
  of before copies, a mesh's shadow measured at its own point. A world whose copies fade none runs
  the culls of before copies;
- the distance fields' shadows, occlusion and mesh traces list such a copy's meshes at its whole
  copy's centre too, each mesh's bounds centred there and grown to hold it, and every object's draw
  distances at the view distance's scale, as the cut culls them (the reference's
  `MaxCullDistance * ViewDistanceScale`): a copy's far shadow lasts as long as the copy;
- the scene trace's table holds five words a placement past its materials (number, group word,
  centre), written for the ranks a copy moved or a root came, an accumulation restarting only where
  a word changed; a ray's mask reads them only for a mask whose graph reads a copy
  (`maskReadsCopy`);
- where a graph reads a copy, the path tracer's hits take 112 bytes a path, the trace writes a
  copy's two words past every record and the shade of such a graph alone reads them;
- a raster's cutout test gives a mask the drawn cluster's copy values only where that mask's graph
  reads them (`maskReadsCopy`);
- where a translucent graph reads a copy, every translucent item's record takes 32 words (16 bytes
  more), and a stage whose graphs read one hands a copy's values over in a fourth lane of its
  barycentric weights.

A graph that reads a copy holds the values in a private of its own (`mgInstance`), not in its
context: a graph that reads none compiles as before.

The drawn cluster's record holds them in words it already padded. A pixel reads them only where its
graph does.

| What                                 | Cost, `S` the meshes of the model, its one cell's nodes among them                |
| ------------------------------------ | --------------------------------------------------------------------------------- |
| a frame where nothing is written     | none on the CPU: the rows are read in place, each copy `S` roots of the cut       |
| `setMatrices` of `k` copies          | `k` matrices copied, then `k · (S + 1)` matrix products and `k · S` rows sent     |
| a new `count`                        | the flags of the copies it draws or stops drawing                                 |
| a move, show, shadow, distance, slot | every copy's rows written again on the CPU: `capacity · (S + 1)` products         |
| memory per copy                      | one row in each of the `S` batches (sixteen numbers and its flags), and its roots |

A full-scope compile partitions a model by default: a small one is a single cell of the main grid,
its whole content, which every copy draws whatever the view, beside the meshes the model keeps out
of its cells — the nodes of that cell hidden with the node they hang under, a hit naming the copy;
a slot's material does not reach them, as for any placement's cells (`setMaterial` says so). That
cell is read by the first copies of the model, with the code that copies it: a model never copied
reads nothing more, and the cell's rows join a copies' world once read. A model whose objects lie in
several cells, or for which HLOD actors stand far away, streams by cells: it is refused by name
(`INVALID_INSTANCES`, "source streams by cells") — at once where its partition's root says so, else
by its world once the first copies read its page —; compile it with `partitionGrid: false`
([the partition's grids](../../compiler/the-partitions-grids.md)) to copy it, or place it again with
`scene.load`.

The copies are decoration: `collision` is `false` and a `true` is refused. A saved scene (`toJSON`)
keeps no copy's matrix, as for an instanced mesh: it reads the object back as one placement of the
model. Destroyed, the object's rows are parked and its ranks are the next placement's.

```js
const fern = await world.scene.load('assets/fern/manifest.json')
fern.visible = false // the source itself need not be drawn
const ferns = object.instances(fern, { capacity: 50_000 })
ferns.setMatrices(placed) // sixteen numbers per copy, in the object's frame
ferns.count = placed.length / 16
ferns.maxDrawDistance = 120 // each copy past 120 m is not drawn
world.scene.add(ferns)
ferns.setCullDistances(90, 120) // its graph's perInstanceFadeAmount falls from 1 at 90 m to 0 at 120
const g = material.graph('surface')
g.output('baseColor', g.lerp(green, yellow, g.perInstanceRandom())) // each copy its own tint
```
