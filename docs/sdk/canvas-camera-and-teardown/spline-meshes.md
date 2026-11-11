# Spline meshes

`await object.splineMesh(source, options)` lays a mesh along a curve, as Unreal's landscape spline
lays its segment meshes: a road, a river bank, a fence. The curve passes through control points; a
cubic Hermite segment joins each point to the next. Each segment is a mesh of its own under the
spline node (`spline.segments`, `segment k` from point `k` to point `k + 1`), wearing the source's
material and fields. It is drawn, shadowed and met by rays as any mesh. With `collision`, it is a
static body of its triangles. The spline's code is a family fetched by the first call: a page that
lays none downloads none.

```js
const tile = object.mesh(asphaltTile, asphalt) // 2 m along x, 8 m across z, y up
const road = await object.splineMesh(tile, {
  points: [
    { position: [0, 0, 0], width: 8 },
    { position: [40, 2, 10], width: 10, roll: 0.05 },
    { position: [90, 3, 0], tangent: [60, 0, -20] },
  ],
})
world.scene.add(road)
road.setPoint(1, { position: [42, 2.5, 12], width: 10 }) // bakes segments 0 and 1, no other
```

| Point field | Meaning                                                                                                                       | Default                                                                                       |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `position`  | `[x, y, z]` in the spline's frame; with a `ground`, `y` is the height above it                                                | required                                                                                      |
| `tangent`   | the Hermite tangent there, per segment, as Unreal's spline mesh `StartTangent`                                                | Catmull-Rom: half the step from the point before to the point after, the whole step at an end |
| `width`     | metres across, above 0: the source's side extent scaled to it, its length with it, its height unless `scaleHeight` is `false` | the source's own                                                                              |
| `roll`      | radians about the curve, right-handed: a bank                                                                                 | 0                                                                                             |

Between two points, the width and the roll ease by Unreal's half cosine, so two segments meet with
no kink. A copy is laid by its share of the segment's length, not by the curve's parameter: a
segment that runs faster at one end stretches no copy more than another.

| `SplineMesh` field | Meaning                                                                                                                                                                                                                                   | Default  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `source`           | the mesh laid, wearing a page's material: its geometry bent, its material and fields worn by every segment; a compiled model's geometry is laid as `object.mesh(geometry, material)`, its vertices fetched first                          | required |
| `points`           | the control points, frozen copies; writing a list bakes only the segments it changes                                                                                                                                                      | `[]`     |
| `forwardAxis`      | the source's axis laid along the curve                                                                                                                                                                                                    | `'x'`    |
| `upAxis`           | the source's axis kept up, the spline's `+y` turned by the roll; the third axis is its side, centred on the curve                                                                                                                         | `'y'`    |
| `tile`             | copies laid end to end along each segment, as many as its length holds (the nearest whole number, 20 at most, Unreal's), each stretched a little to fit; `false`: one copy stretched over each segment, as Unreal's spline mesh component | `true`   |
| `scaleHeight`      | whether a width scales the height too (`false`: Unreal's No Z Scaling)                                                                                                                                                                    | `true`   |
| `collision`        | each segment a static body of its own triangles                                                                                                                                                                                           | `true`   |
| `ground`           | `{ heightAt(x, z) }`, a terrain's heights in the spline's frame: each slice of the curve stands on it, its slope following it; where it gives no finite height, the points' alone                                                         | `null`   |
| `segments`         | read only: each segment's mesh, in order                                                                                                                                                                                                  | —        |

`setPoint(index, point)` moves one point. `groundChanged(minX, minZ, maxX, maxZ)` says the ground
changed in that box of the spline's frame: the segments spanning it are laid on it again. Each
normal is turned by the slice's frame and divided by its scales: a stretched or widened copy is lit
as its bent surface faces. A tangent is turned and scaled with the surface. Every other list (`uv`,
`color`…) is copied, copy by copy. A source of several materials keeps one run per material across
every copy.

**Cost.** The bend is baked once on the CPU, where the physics needs it too. A still spline costs
no frame anything: each segment is a static mesh, cut with its coarser levels as a page's own. An
edit bakes again only the segments whose numbers changed: a moved point bends the two segments it
joins, and the two beyond whose automatic tangents it moved. Their lists are written in place while
they hold as many copies; every other segment keeps its mesh, its pages and its body. A segment
rewritten on two frames in a row is uploaded in place from then on
([geometry rewritten every frame](geometry-rewritten-every-frame.md)). A setting written bakes every
segment again.

**Refusals.** A point whose position or tangent is not three finite numbers, whose width is not
above 0 or whose roll is not finite, an axis other than `'x'`, `'y'` and `'z'`, the same forward
and up axes, or a source with no length along its forward axis: `RangeError`. Points that are not a
list, a ground with no `heightAt`, a source that is not triangles, bends by bones or morph targets,
wears an engine surface, or whose index names, in a corner the segments read, a vertex its positions
do not hold: `TypeError`. Nothing is laid.

**Saving and copies.** `scene.toJSON()` keeps each segment as the mesh it is, not the curve; a page
keeps its points itself. `spline.clone()` lays a copy of its own on the same source; `object.clone`
leaves a spline mesh out, as it leaves a loaded model.
