# Guides: lines, points and helpers over the image

`world.guides` draws what a page shows _about_ its scene (axis, grid, box, measured segment, light
cone) without adding it to the scene: own pass after the image is composed, quads of fixed CSS-pixel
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
- `foreground: true` (on `add`, `lines`, `points`) draws a guide over the whole image, hidden by no
  part of the scene, as Unreal draws its editor's gizmos (`SDPG_Foreground`): a pass of its own
  after the scene's guides, the foreground's guides hiding one another by a depth of their own at
  the display's size, made while one is shown.
- Each call returns a handle: `setVisible(on)`, `setTransform(matrix)` (sixteen column-major numbers
  or a matrix), `remove()`; `world.guides.clear()` removes all. Re-placing a guide at its pose
  changes nothing, so a still view stays held.
- At most `GUIDE_VERTEX_CEILING` (65,536) vertices a world, hidden included; beyond throws
  `GUIDE_CEILING`, adds nothing. `world.guides.vertexCount` reads what is held.
- No guide shown: pass neither built nor encoded. Positions are packed relative to the first guide
  in double precision, so a far guide keeps detail. Text labels not drawn.
