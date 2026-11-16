# Picking, moving and saving

## Raycast

`await world.raycast(at)` resolves to the nearest hit under a canvas point (CSS pixels,
`event.offsetX`/`offsetY`) or along a world `Ray`, or `null`: the scene node drawn there, world
`point` and `normal`, `distance`, and `face`, the drawn triangle (its cluster × 256 + its rank).

- Always a promise, settled a frame or so later; rays cast in one tick trace together on the GPU.
- Hit = the finest detail the pool holds, in view or not, opaque or blended; skinned, morphed or
  waved mesh where this frame draws it.
- On a loaded model (`scene.load`), the node hit is the placed model's own (the one
  `model.getObjectByName` gives, under that model), not the graph its placements share: walking
  up from `hit.object` reaches the placement drawn there, each placement its own.
- A line is hit where the ray passes within `lineThreshold` world units (1; 0 never hits lines),
  and `linePixels` CSS pixels more of the view at every distance (0; a slope of the ray's way in
  perspective, a reach in orthographic), as Unreal reads its hit proxies around the pointer: a lamp
  body's outline taken a few pixels off; `normal` facing the ray; a point is hit on its dot, as wide
  as its material's `size`.
- `{ guides: true }`, or a list of guide handles, meets `world.guides` too, on the CPU at once, as
  the view draws them — at a canvas point alone, a `Ray` passing them by: the guide under the point
  (a face the ray meets, a line or a dot within half its width), else the one nearest it within
  `linePixels` CSS pixels of its drawn edge, as Unreal reads its hit proxies around the pointer. One
  of the foreground answers before anything of the scene, and no ray is traced; one of the scene's
  layer answers where it stands nearer along the ray than what the scene draws there. A hidden
  guide, one drawn for another camera's views (`camera`) or another world's, is never met; nor
  is one past `reach`. The hit is then a `GuideIntersection`: `guide` (the handle), `object` (the
  node of the object `guides.add` drew whose mesh was met, `null` for `lines` and `points`),
  `index` (the segment, dot or triangle met), `point` and `distance`. Paid when asked, never per
  frame; a guide whose box stands farther than the tolerance is passed by unread.
- `{ view }`, a view the world added (`world.addView`), reads the canvas point in its rectangle
  through its camera and measures every pixel there (`linePixels`, `guides`): each of four views
  on one canvas picks in its own. The world's main view unset.

```js
// Bones drawn as guides, picked at a click in whichever view of the quad it falls in.
const at = { x: e.offsetX, y: e.offsetY }
const hit = await world.raycast(at, { view, guides: bones, linePixels: 8 })
if (hit && 'guide' in hit) select(boneOfGuide.get(hit.guide))
```

- Sprites, hidden objects and `helper` marks are passed by (`{ helpers: true }` meets marks).
  `{ objects }` limits the subtrees, `{ skip }` passes subtrees by, `{ reach }` bounds the distance
  (a number of 0 or more, `INVALID_RAYCAST_REACH` else, as `world.raycastNow` reads its own).
  A loaded model counts one placement at a time, through the model or any node holding it: skipping
  the player's Hero still meets a decor Hero of the same manifest. A node inside a loaded model
  (`model.getObjectByName`, `model.bone`) names what it and its subtree place in that placement:
  its meshes and the objects its cells hang under it; the HLOD stand-ins of the placement count
  only through the model or a node holding it.
- Sizeless canvas refuses a point (`RAYCAST_NO_VIEW`). A ray cast while the world opens its
  session (a model loading, the session opening) waits for it and is traced once it is open; a
  world with no session open or on its way (nothing in its scene, an opening that failed), a
  disposed one, or one whose page is hidden (it opens none until shown) resolves `null`.
- `canvasRay(camera, canvas, { x, y }, out?, viewport?)`: world ray through a canvas CSS-pixel
  point (sizeless canvas throws `RAYCAST_NO_VIEW`), read in a view's `viewport` rectangle at its
  shape when given (four views on one canvas); `camera.rayThrough(x, y, aspect)`: ray through a
  picture point.
- Exact raycast, on physics collision shapes: [PHYSICS.md](../../PHYSICS.md#exact-raycast).
- An orthographic camera made with `fitAspect: true` takes its width from the canvas.
- `camera.projection` (`'perspective'` or `'orthographic'`), Unreal's Projection Mode, switches on
  the camera as it stands, its box its `left`, `right`, `top` and `bottom`: its `type`,
  `projectionMatrix` and `rayThrough` at once, the views drawn through it — their culling, shadows,
  guides and picking — from the next image, each view's temporal history cut once, as Unreal cuts a
  view whose projection changed kind. Another value throws naming it; writing the one held costs
  nothing, as for every optic, `fitAspect` and `constrainAspectRatio`: a page may write a whole lens
  at each edit. A saved scene's camera is read back with its projection.
- `camera.overscan` (`0`, held from 0 to 1) widens what the camera draws by that share on each side
  of its picture, about the same centre (a perspective's field as an orthographic box): the image,
  `projectionMatrix`, `rayThrough`, a controller's pan and a saved glTF camera all follow, as a lower
  `zoom` would. `camera.overscan = 0.1` shows a tenth more on each side.
- `camera.constrainAspectRatio` (`false`), Unreal's Constrain Aspect Ratio: on, the picture keeps
  the camera's own shape, `camera.aspect`, drawn at that shape inside the canvas or the view's
  rectangle (`world.viewport`, `addView({ viewport })`, a view's own canvas), centred, black bars
  filling the rest, as `FViewport::CalculateViewExtents` places it (whole pixels; shapes within 0.01
  of each other keep the whole rectangle). Only the picture's pixels are drawn: its targets, history
  and held image are its size. `world.raycast`, `canvasRay` and a transform control read a pointer in
  the picture; one on the bars is left alone by the control. A cine camera keeps its film's shape by
  default ([sequencer](../sequencer.md#cine-camera)).

## At once: a model's surface

`world.raycast` answers once the GPU drew the ray's image; a brush that places foliage asks in the
same call. `await model.surface()` reads a compiled model's collision surface once for every
placement of it — the triangles its cook's colliders are made of, each collider at each node placing
it, in the model's own frame (`positions`, `indices`, and per triangle its source `nodes` and glTF
`materials`) — and holds it: what a fill covers, as the reference's `ApplyPaintBucket_Add` covers a
mesh's triangles. A mesh's surface is its collision cut, within its measured tolerance of what is
drawn; a regular grid's, the grid as drawn; a node drawing through a skin places none. The nodes
stand where the file put them. Its code is a family of its own (`modelSurface`), fetched by the
first call; a model compiled with no cook, or cooked before its tiles held their surfaces (physics
cook stage 13), is refused (`MODEL_SURFACE`). The surfaces and the queries at once below are the
foliage module's ([Engine modules](../modules.md), `foliage`, on by default): while a world's
foliage is off, `model.surface()` of a model under its scene, `world.raycastNow` and
`world.overlapNow` are refused (`MODULE_OFF`), nothing fetched, and the surfaces its models held
are let go — read them again once it runs.

Then, at once, against every surface held:

- `world.raycastNow(ray, { objects, skip, reach, helpers })`: the nearest triangle the world ray meets, either
  face — `{ object, instanceId?, point, normal, distance, triangle, node, material }`, `triangle` its
  rank in `model.surface()`, `normal` facing as the triangle's winding does in the world, a mirror
  included — or `null`; the reference's line trace against complex collision. Its direction need
  not be unit; `reach` is 0 or more, as `world.raycast` reads it.
- `world.overlapNow({ center, halfExtents, rotation? }, { objects, skip, helpers })`: the first triangle the
  world box meets, or `null`; the reference's `OverlapBlockingTestByChannel`, which a foliage type's
  collision with the world tests. Its `rotation` is a quaternion made unit.

Of several copies a box meets, or copies a ray hits at one distance, the one named is the first the
walk of their boxes reaches, not the lowest `instanceId`.

Each call checks its input at once, the surfaces' code arrived or not, and refuses what it cannot
ask by name, never `null`: a ray whose origin is not finite or whose direction has no finite length
above 0, `objects` or `skip` that is no list (`INVALID_RAYCAST`), a reach below 0 or not a number
(`INVALID_RAYCAST_REACH`); a box whose centre is not finite, whose half extents are no finite numbers
of 0 or more, whose rotation is not finite or of no length, a list that is none (`INVALID_OVERLAP`).

Each model shown is tested at each world it stands at: a placement at its own, a model's instances
at each copy drawn (`instanceId` the copy): among its `count`, kept at its world's foliage density
(`enableDensityScaling`), of a scale that is not 0 — a copy hidden by a scale of 0, past the count
or left out by the density is not met, one past its `maxDrawDistance` is, as its surface stands
whatever the eye; a scale under about 1e-108 a side, whose volume no double holds, is one of 0. A
model's instances are met though they collide with nothing (`collision` is always `false` for
them): they are what a brush places and erases by. A query meets only the surfaces already read: a
model whose surface was not read (`await model.surface()`) is not there for it, so `null` does not
mean the ray or the box missed that model — read its surface first. Before any surface was read,
both answer `null` and fetch nothing. The helper marks — a light's helper, a terrain's grass — are
passed by unless `helpers` is set, as `world.raycast` passes them. What the physics holds no body
of is passed by as its own queries pass it: a placement whose `collision` is `false` — not a
model's instances, met as said above —, and a node set to collide with nothing
(`model.setNodeCollision(node, false)`) or that no placed cell of the model draws, met again once it
collides. A read of a surface stops, refused (`MODEL_SURFACE`), when every placement of its model
is destroyed meanwhile. Cost: a surface, one
file a tile read once a model, and a tree a tile built a task at a time on the page
(`O(n log n)`); a model's instances, a tree of their copies' boxes built at their first query
(`O(n log n)`), the copies written since kept in a list beside it until it outgrows `4 √n`; a
query, a box test a world — for a model's instances, the nodes of their tree and the copies whose
boxes it meets —, and a walk of each tile's tree whose box it meets. A query's walk makes nothing,
whatever the models, copies and tiles it meets: what a call makes is its checked input and its
answer.

```js
const rock = await world.scene.load('assets/rock/manifest.json')
await rock.surface()
const hit = world.raycastNow(new Ray(brushTop, down), { reach: 200 })
if (hit && !world.overlapNow({ center: hit.point, halfExtents: fernHalf }, { skip: [ferns] }))
  ferns.setMatrixAt(next++, placedAt(hit.point, hit.normal))
```

## Transform handles

`controls.transform(world, options)` puts move, turn, scale handles on one object: `attach(object)`,
`detach()`, `setMode('translate' | 'rotate' | 'scale')`, `setSpace('world' | 'local')`, `setSize`,
`snap = { translate, rotate, scale }`, events `change`, `dragStart`, `dragEnd`; one drag, one undo
step.

- Handles = unlit `helper` meshes at a share of canvas height (`size`, a quarter default;
  `setSize(0.15)` fits them again at once, a drag under way included), as thick as asked
  (`thickness`), their tips and scale cubes (`tipScale`, below 5) and plane squares
  (`squareScale`) as large as asked, each a share of the default, the tips' radius (`tipWidth`)
  and the scale cubes (`cubeScale`, below 5 ÷ `tipScale`, each scale shaft ending where its cube
  begins) a share of what `tipScale` gives, in the colours asked (`colors`: `x`, `y`, `z`,
  `center`, `active`); a share or a flag that is none is refused (`INVALID_TRANSFORM_HANDLES`).
  Unreal's look by default; as three.js draws them, if asked: each axis's tip and scale cube on
  its negative side too, with no shaft (`bothSides`), plane squares in scale mode, clear of the
  centre cube, scaling along their two axes (`scalePlanes`); plane squares and centre translucent
  (`planeOpacity`, `centerOpacity`, three.js's 0.5 and 0.25; opaque while lit); shafts as lines
  `stemWidth` CSS pixels wide; in rotate mode, a ring facing the camera that turns freely (`xyz`,
  Unreal's arcball) and an outer one half as large again that turns about the view's axis
  (`screen`; `screenRings`, colour `colors.screen`), each axis ring as its half facing the eye,
  whole while the view looks down its axis (`halfRings`); an octahedron at the centre that moves
  on the plane facing the view (`centerMove`). Drawn as guides of the foreground (`world.guides`),
  never in the scene: whole over the image, an arrow inside a wall included, as Unreal's widget.
- The handle under the pointer is picked at once and lit (`active`), a plane square with the two
  axes it moves along, by the guides' own pick — the one `world.raycast` meets `guides` with — on
  the control's guides alone: met by none, the handle nearest the pointer within `pickTolerance`
  CSS pixels (5, Unreal's hit proxy size; 0 under the pointer alone); a handle not drawn (no room
  under the guides' ceiling) is not taken. A press on one takes it before the camera controller
  hears it, whatever of the world stands in front, as Unreal's widget wins before the world. A
  touch picks at its press.
- The handles are sized and drawn for the host's camera alone, in the views that look through it,
  and the pointer is read in the host's `viewport` rectangle (a `WorldView`'s, `world.viewport`):
  four views on one canvas each carry a control of their own, as each Unreal viewport draws its own
  widget; a press outside the rectangle is left to the view there.
- In an orthographic view, the axis pointing at the camera is not drawn, nor the rings and plane
  squares seen edge on.
- A drag writes the local pose through the parents; the centre cube scales uniformly, by e per
  handle length up the screen. `attach` or `detach` mid-drag ends it with `dragEnd`.
- The control is made at once and its options are checked at once; its body — the handles built,
  drawn, picked and dragged — is a family fetched by the first control (`transformControls`): until
  it lands, `handles` is an empty group, nothing is drawn nor taken, and what the page sets
  (`attach`, a mode, a space, a size) is kept and drawn once it has, a frame or so later. A
  control made after it landed has its body at once.
- The handles are the guides module's part `transform` ([modules](../modules.md)):
  `world.modules.set('guides', { transform: false })`, or the guides module off, lets each
  control's body go — its handles off the image and the pointer, a drag under way ended with
  `dragEnd`, its listeners off the canvas — and fetches none; the control is still made and set as
  above, and back on, its handles are built again on the object, in the mode, space and size it
  holds then. The other guides draw on while the part alone is off.

## Saving a scene

`scene.toJSON(camera)` writes versioned JSON (`format: 'trillion3d-scene'`, `formatVersion: 7`):
hierarchy, poses, each shape by its building call (`geometry.box(2, 1, 1)`; changed or hand-written
ones by vertices), materials by parameters, bodies — a mesh's or a group's — as `physics` declared
them (at rest), lights, background, the sky module's word (`sky`), camera pose. Shared shapes and
materials written once, loaded models by manifest address, `helper` marks omitted. A terrain is its
own kind (`terrain`):
its options and what was written into it — heights, offsets, holes, absent components, weights,
physical materials —, never the meshes, keepers and collision it makes for itself, as Unreal saves
a landscape's height and weight maps. Textures, picture environments, shader materials and numbers
JSON cannot hold are refused (`SCENE_NOT_SAVABLE`).

`await scene.fromJSON(json, camera)` replaces content (`helper` marks kept), reloads models and
makes each terrain again in the scene's world (a scene of no world holding one is refused,
`UNSUPPORTED_SCENE_UPDATE`); its reader is a family fetched by the first read (`sceneRead`). A
terrain of the content replaced leaves its world as `terrain.dispose()` makes it, where models,
bodies and sounds are only taken out: a page that kept it and adds it again holds a disposed
terrain, so it makes a new one (`terrain.create`).
Versions 2 to 7 are read; another format or version is refused (`UNSUPPORTED_SCENE_FORMAT`)
before anything is removed. A node's body its `physics` refuses — a shape of a type the engine
makes none of, a group's body of no shape — is said on the console naming the node and left out:
the node is read without it, the rest of the scene as saved. Older versions:

- 2's air, fog and sky light move into the sky module;
- rectangle light intensity saved by 2 or 3, its radiance, reads as half that many nits;
- a spot saved before 5 with `angle` and `penumbra` reads as outer cone and inner cone = angle less
  that share, a lamp naming no unit in candelas.

Calls during a read run in order, each replacing the last.

## Exporting glTF

`await scene.exportGlb(root?, { camera?, animations? })` writes the scene, or the subtree `root`
placed where the scene shows it, as a binary glTF 2.0 file another tool reads back — an editor's
`Models/<stem>.glb`, a viewer, another engine — and resolves to `{ glb, skipped }`: `glb` the file's
bytes (`Uint8Array`), `skipped` what it left out or wrote otherwise than the engine draws it.
The export is the glTF export module's ([Engine modules](../modules.md), `gltfExport`, on by
default): while the world's module is off, `exportGlb` and `exportGltf` of its scene are refused
(`MODULE_OFF`), nothing fetched.
`animations` (none unset) writes clips as the file's animations, each track on the node the mixer
that plays it binds it to — `{ clip, root }` under its mixer's root (two models' `hip` apart), a
clip alone under `root` —, each clip as long as its `duration` and its events in its animation's
`extras.events`, which the compiler reads back into the clip the model plays ([Clip
events](../../compiler/clip-events.md#clip-events)).
`await scene.exportGltf(root?, { camera?, bufferUri?, animations? })` resolves to
`{ json, buffers, skipped }`: the `.gltf` document and the bytes of its one buffer, named
`bufferUri` (`'scene.bin'` unset). A terrain is written as each present component at its finest
level, a mesh each, as Unreal's glTF exporter writes a landscape's components at its export level
(0 by default).

```js
const { glb, skipped } = await world.scene.exportGlb(undefined, { camera: world.camera })
const file = new Blob([glb], { type: 'model/gltf-binary' }) // a download, a ZIP entry, an upload
for (const { item, reason, field } of skipped) console.warn(item.name, reason, field ?? '')
```

Written: the nodes and their poses, names, `userData` (as `extras`) and visibility; each mesh's
geometry from its vertex lists, its groups as primitives with their materials, its skin, its morph
targets and the weights it wears them at; the clips given (`animations`) with their events; an
instanced mesh's placements (`EXT_mesh_gpu_instancing`); materials as metal-rough ones with their
`KHR_materials_*` (emission past 1, transmission, ior, volume, clear coat, sheen, specular,
iridescence, anisotropy, unlit) and their pictures as PNG with their samplers and
`KHR_texture_transform`; point, spot and directional lights (`KHR_lights_punctual`, in candelas and
lux); cameras, and `camera` as a node of its own. `helper` marks are left out. A loaded model has
no vertices on the CPU: its node is written empty with its address (`extras.manifestUrl`) and listed
in `skipped` (`'loaded-model'`), what the page placed under it written like any child. Nothing is
refused: each reason (`GltfSkipReason`) and the full mapping are in
[glTF export](../../engine/gltf-export.md).
