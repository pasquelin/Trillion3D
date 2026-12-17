# Guides: lines, points and helpers over the image

`world.guides` draws what a page shows _about_ its scene (axis, grid, box, measured segment, light
cone, ground grid) without adding it to the scene: own pass after the image is composed, quads of fixed CSS-pixel
width, hidden by what stands in front, outside temporal accumulation.

```js
const grid = world.guides.add(helper.grid(20, 20), { width: 1.5 }) // any helper; it follows it
const cone = world.guides.add(helper.spotLight(spot)) // follows the light, no update() needed
const ruler = world.guides.lines({ positions: [0, 0, 0, 4, 0, 0], color: '#ffd24a', width: 3 })
const marks = world.guides.points({ positions: [0, 0, 0, 4, 0, 0], color: '#ffd24a', size: 8 })
ruler.setVisible(false) // kept, not drawn
grid.setTransform(model.matrixWorld) // placed by the page: it stops following its node
marks.remove()
```

- `add(object, { width, size, faces, foreground })` reads an object's line and point meshes (every
  `helper` builds them) in their colours, the nodes hidden when it is added left out, its triangles
  only with `faces: true` (flat in their first material's colour), and follows its world transform (a light's or camera's
  helper: that light's or camera's) until `setTransform` hands it to the page. `lines` takes two
  ends per segment, `points` one position per dot.
- `foreground: true` (on `add`, `lines`, `points`) draws a guide over the whole image, hidden by no part of the scene: a pass of its own
  after the scene's guides, the foreground's guides hiding one another by a depth of their own at
  the view's display size, made while one is shown, a view's own. Faces of a `transparent`
  material are blended at its `opacity` after the opaque ones, hidden by those in front.
- `camera` (on `add`, `lines`, `points`) draws a guide in the views that look through that camera
  alone — the world's own for its main view, a view's (`world.addView`) for that view —; every view draws it unset. Packed apart, it draws again the
  views of that camera alone when it changes; a transform control draws its handles so.
- Each call returns a handle: `setVisible(on)`, `setTransform(matrix)` (sixteen column-major numbers
  or a matrix), `remove()`; `world.guides.clear()` removes all the page drew — a transform
  control's handles and an arm camera's lag markers stay, drawn (and pressed), theirs to take away.
  Re-placing a guide at its pose changes nothing, so a still view stays held.
- `lines` and `points` take `colors`, one linear `r, g, b` an end or a dot in place of `color` (a
  segment shades from one end's to the other's), and their handle is rewritten in place:
  `setPositions(positions)`, `setColors(colors | null)`, `setColor(color)`. A rewrite that keeps the
  count of vertices writes the guide's instances again where they lie and uploads them alone, never
  its layer whole — a brush's dots or a sculpted mesh's edges each stroke; another count packs its
  layer again. A count of colours that is not one a vertex is a `TypeError`, nothing changed.

```js
const brush = world.guides.points({ positions: dots, colors: falloff, size: 6 })
brush.setColors(nextFalloff) // in place: the brush's instances alone go up
brush.setPositions(movedDots) // same count: in place too
```

- `grid(options)` draws a ground grid as one surface over the plane `y = 0` of its pose (the
  world's ground until `setTransform`), bounded by the screen, not by the ground it covers: one
  triangle over the image, each pixel's point on the plane and its footprint worked out from the
  view, no line geometry and no vertex against the ceiling, whatever its extent.

```js
const grid = world.guides.grid({ step: 0.5 }) // every member below its default where unset
grid.fadeWays = 1.5 // each member read and written on the handle, drawn at the next image
grid.setTransform(lifted) // its plane raised or turned; setVisible and remove as every guide
```

Its lines keep their width on the screen at every distance — their widths are pixels of the screen
at every density, as the desktop editor draws them —, drawn through a tent two pixels
wide so that a line falling between pixels keeps its ink, its distance to each pixel exact
(a line of the plane is straight on the screen), and laid over the image in light, not in its
encoded numbers, so that a line keeps its brightness wherever it falls. The finest lines are `step` metres
apart, each size above holds every tenth line of the one below, up to `levels` sizes; a size
shows whole while its lines stand `fadeWhole` CSS pixels apart, fades smoothly to nothing at
`fadeGone`, and the size above takes over, a major line while the size under it shows, a line
once it has gone. Close to the horizon, where the space between lines shrinks fast from one
row of pixels to the next, a size starts to fade sooner, so that no row stands out. Each way of lines (across x, across z) fades by the space of its own lines on
the screen, never as if they stood more than `fadeWays` times farther apart than the other way's:
a band of lines one way alone stays short and soft. The axes x (`z = 0`) and z (`x = 0`) are
drawn in their colours, faded by the horizon alone. Everything fades towards the horizon evenly
on the screen, from `hazeWhole` to `hazeGone` heights of the eye above the plane. In the scene,
hidden where the scene stands in front; `foreground` and `camera` as the other guides. The
view's numbers are worked out in double precision about the eye, so a grid seen 10 km from the
origin keeps its lines where they are.

| Member       | Default    | Bounds          | What it is                                                                  |
| ------------ | ---------- | --------------- | --------------------------------------------------------------------------- |
| `step`       | 1          | over 0          | metres between two of the finest lines                                      |
| `levels`     | 5          | 1 to 8, whole   | sizes of cells, each ten times the one before                               |
| `color`      | `0x45484e` | a colour        | a line                                                                      |
| `majorColor` | `0x2c2e33` | a colour        | a major line                                                                |
| `axisXColor` | `0xe03131` | a colour        | the x axis                                                                  |
| `axisZColor` | `0x1971c2` | a colour        | the z axis                                                                  |
| `width`      | 1          | over 0, to 64   | a line, pixels of the screen at every density (under one: one pixel, paler) |
| `majorWidth` | 2          | over 0, to 64   | a major line, pixels of the screen                                          |
| `axisWidth`  | 3          | over 0, to 64   | an axis, pixels of the screen                                               |
| `fadeWhole`  | 4          | over 0, to 4096 | CSS pixels between lines from which a size shows whole                      |
| `fadeGone`   | 2          | over 0, to 4096 | CSS pixels between lines at which it is gone                                |
| `fadeWays`   | 1.1        | 1 to 64         | most times one way of lines fades as farther apart than the other           |
| `hazeWhole`  | 20         | 0 to 10⁶        | heights of the eye ahead from which the grid fades                          |
| `hazeGone`   | 1000       | 0 to 10⁶        | heights of the eye ahead at which it is gone                                |
| `hazeLeast`  | 5          | over 0, to 10⁶  | least eye height the haze counts, metres                                    |

A value of the wrong kind or out of its bounds is a `TypeError`, nothing changed;
`GUIDE_GRID_LOOK` holds the defaults. Its cost: one triangle and a uniform written an image,
a fixed count of operations a covered pixel, two sizes a way.

- At most `GUIDE_VERTEX_CEILING` (14,913,080) vertices a world, hidden included: what one vertex
  buffer of the largest size every WebGPU device makes (256 MiB) holds, two vertices a segment of
  36 bytes — and two a dot, drawn as a whole segment's instance. Beyond, or a rewrite past it,
  throws `GUIDE_CEILING` and changes nothing. `world.guides.vertexCount` reads what is held. The
  buffers grow on demand to what is drawn, never past the device's largest buffer, each growth
  admitted by the memory budget (`world.budget.gpu`): one it refuses, or a layer past that largest
  buffer, is said once as `content-refused` (`what: 'guides'`), the layer drawing what it held until
  there is room, and the session goes on.
- Picked as drawn: `world.raycast(point, { guides: true })` — or a list of handles, `{ guides:
  [bone, joint] }` — meets them at a canvas point, on the CPU at once, the foreground's before the
  scene, a line within `linePixels` CSS pixels of its drawn edge; the hit names the handle
  (`guide`), the node of the object `add` drew whose mesh was met (`object`), and the segment, dot
  or triangle (`index`) ([picking](picking-moving-and-saving.md#raycast)). A transform control
  picks its handles so.
- No guide shown: no pass encoded. A world that holds a guide, hidden or not, has the guides' code
  fetched and its pass compiled ahead, no image waiting for a hidden one, so a guide shown later is
  drawn at once; a world that holds none fetches nothing, and `world.raycast` with none shown picks
  none and fetches nothing. Positions are packed relative to the first guide in double precision,
  so a far guide keeps detail, in place — arrays grown, never reallocated per image — and uploaded
  once a change. Text labels not drawn.
- The guides are a module, on by default ([modules](../modules.md)):
  `world.modules.set('guides', false)` keeps every guide as the page made it and draws none — no
  pass, no target, no pipeline, no code fetched, no frame asked for one, none followed, and
  `world.raycast` meets none —, the guide pass given back; `add`, `lines`, `points` and the
  handles' calls are taken as when it runs (the ceiling counted, `GUIDE_CEILING` refused), and back
  on, the guides are drawn as they stand then. Its part `transform` switches the transform
  controls alone ([transform handles](picking-moving-and-saving.md#transform-handles)); an editor
  keeps the guides of its own viewport with `world.modules.editor.set('guides', true)`.
