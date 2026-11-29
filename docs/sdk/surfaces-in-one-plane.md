# Surfaces in one plane

Two objects whose faces lie exactly in one plane and overlap — a poster flat on a wall, two sheets
crossed, a decal mesh laid on a floor — would show one or the other pixel by pixel, a pattern every
camera move changes. The engine picks **one winner, the same on every pixel and every image**, with
nothing to set: the object placed later shows. `renderOrder` chooses otherwise.

```js
const wall = object.mesh(geometry.plane(4, 3), material.meshStandard({ color: '#8090a0' }))
const poster = object.mesh(geometry.plane(1, 1.4), material.meshStandard({ map: art }))
poster.position.copy(wall.position) // in the wall's plane: placed later, the poster shows
world.scene.add(wall, poster)
wall.renderOrder = 1 // now the wall shows over the poster
```

## Who shows

- Two faces fight when they lie in one plane (normals within float rounding, offsets within a
  millionth of their distance from the world's origin, at most a millimetre: a sheet one
  millimetre above another is another plane and is drawn by its depth), **face the same way** (or
  one is two-sided: a one-sided face never fights the back of another), and **overlap** (a face that
  only shares an edge with the other does not).
- Of two that fight, the greater `renderOrder` shows; equal orders, the one placed later — added to
  the scene later, or seated anew on another object. A move does not change who was placed first.
- A face over a face over a face goes up a step each: a poster on a poster on a wall. Fourteen steps
  at most (`DEEPEST_PLACED_LAYER`), one under the fifteen a surface is drawn on at most
  (`MAX_DEPTH_LAYER`), so that a line keeps a step over the last; a pile deeper shares the last
  step, and the engine says so once a session through its diagnostics (`coplanar-layers-clamped`,
  a warning).
- A line — a guide, a debug line, a wireframe — shows over every face it lies on, a step above it
  whatever that face's step: it takes the deepest step a face is drawn on — an object's, or the one
  the compiler stacked a model's own surfaces to, a decal compiled onto a wall — and its own one
  more. Where nothing is stacked, it draws exactly as before; over a compiled stack of fifteen steps,
  its top is drawn level with the line.
- `renderOrder` changes nothing else for an opaque object; among see-through things and decals it
  still orders what is laid last over a pixel.

Each winner is lifted by its step on every path that draws or reads the surface: both rasterizers,
the imprints the indirect light captures, and the pick (`world.raycast` names the object the image
shows). Shadow maps keep the depth alone: both surfaces cast the same shadow, so none is needed.

## When it is decided

When an object is placed, moved, shown, hidden or given another `renderOrder` — never per image. An
order an animation plays orders the see-through things at every image; the winner of a plane takes
it when the object is next looked at (moved, shown, or an order or a switch written). A
still world pays nothing; an image with no such pair is drawn bit for bit as without the feature.
An image looks at the objects marked until it has spent two budgets (`FLUSH_COST`): cells and
entries of its plane maps visited, and faces placed and walked. It looks at as many objects as
their faces alone allow, and more where they visit little: the objects that kept their pose since
the image before first, then those still moving, each kind marked first first. A move is decided
the image it comes in; a crowd moving at once (ten thousand falling crates) is decided some hundred
objects an image, a pile come to rest before the bodies still in flight, the view drawing on
(`coplanarPending` among the reasons of `world.diagnostic.why`) until the last is. The budgets
bound how many objects an image looks at, not what their changes do to the objects lying over
them: those steps are found again in the same image, whatever it costs, for a step left over a
changed one would put two surfaces at one depth, and they would fight. A ground under ten
thousand tiles given a greater `renderOrder` steps every tile again in that image. An object whose
faces lie in planes no other object's face lies in — a crate tumbling — costs one probe a face.

Cost: one placement or move among ten thousand objects lying in one plane takes about 3 µs of the
main thread and allocates nothing once warm. Memory: one table of at most 64 flat faces per
runtime geometry, one entry per face of a placed object.

## What is not decided

- **Compiled assets**: their primitives carry no flat-face table yet, so a compiled model's faces
  are not matched against others (the compiler stacks the coplanar surfaces of one asset itself,
  its coplanar cuts, [compiler internals](../compiler/internals.md)).
- See-through (blended) surfaces, deformed meshes (skin, morph, a geometry the host rewrites) and
  points: they are sorted or drawn by their own passes.
- Curved surfaces fight only where their flat facets do: a table keeps the 64 largest planes of a
  geometry.
