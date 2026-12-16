# GPU deformation

Imported glTF and FBX clips are `model.animations`. `animation.createMixer(root)` binds clips to
names below `root` (a loaded model: its tracks and morph weights); `mixer.clipAction(clip)` has
`play()`, `stop()`, `seek(seconds)` (the pose now, playing or not, kept by a stopped action until a
playing one writes over it; root motion's bone held, see
[Animation graph](animation-graph.md#animation-graph-fades-montages-and-root-motion)), `weight`,
`timeScale` and `blendMode`;
`animation.weightsTrack(path, times, values)` holds all morph weights at each key;
`animation.skeleton(bones, inverseBindMatrices?, ranks?)` without matrices uses the current bind
pose; `ranks` gives each bone's rank in its file (a glTF skin's `joints`), what a ragdoll's asset
names it by when it names no bone ([Ragdolls](../physics/ragdolls-make-and-members.md#ragdolls)), each bone's rank in `bones`
when left out.

FBX clips are evaluated by ufbx, keys and span kept, curves subdivided to a chord error of 2.5e-7
and Euler steps of 15 degrees at most, so whole turns survive. `IMPORT_UNSUPPORTED_ANIMATION`
refuses skins with unbound vertices or more than 65,536 joints, stepped or extrapolated curves,
intermediate shapes, layered or constrained animation, sheared world transforms, more than 36,000
distinct keys and times colliding at float32; a clip is never truncated. Skin weights stay exact
float32 source values.

```ts
const model = await world.scene.load('/character/cache/native/full/manifest.json')
const mixer = animation.createMixer(model)
const walk = mixer.clipAction(model.animations[0]).play()
walk.weight = 0.8
walk.timeScale = 1.2
// Stop at a repeatable pose, for inspection or a reference comparison.
walk.stop().seek(0.5)
world.invalidate()
```

A world's step advances its mixers while its `animation` module runs, on by default
([Modules](modules.md)): `world.modules.set('animation', false)` holds every mixer under its scene
in its pose — its calls still taken —, and switched back on each goes on from where it stood. The
animation banks' clocks are the deformation's: they advance whatever the module says.

`model.skeleton` is the file's reference skeleton, one per manifest whatever the placements:
`bones` lists each node the model holds by rank (`index`, the node list's), with the `name`
`getObjectByName` finds it by, its `parent` rank (-1 at the top) and its rest `position`,
`quaternion` and `scale`, its file's, which no clip, page or body writes; `skins` gives each skin's
`joints` by rank, a copy of its `inverseBindMatrices` and the `nodes` it bends; `ragdoll` is the
ragdoll its compile fitted to its skin ([Ragdoll](../compiler/ragdoll.md#ragdoll)), or `null`
([Ragdolls](../physics/ragdolls-make-and-members.md#ragdolls)).
`model.bone(rank)` or `model.bone(name)` (the first of that name by rank) is the bone as this
placement poses it — each placement its own pose, joint matrices and morph weights, so two
placements of one manifest play two clips or two ragdolls —, `null` for one the skeleton lacks:
the socket. The same object at every call, `getObjectByName`'s for a name the file gives once, it carries
what a page adds under it with the animation (`model.bone('hand').add(sword)`); a pose is reset by
writing the rest into it. `helper.skeleton(model, color?)` draws a line from each node to its
parent, posed again at each `update()`.

A page-created mesh uses `mesh.skeleton = animation.skeleton(bones, inverseBindMatrices)` with
four-component `skinIndex` / `skinWeight` attributes; morph targets go in
`geometry.morphAttributes.position` (optionally `.normal`), then `mesh.updateMorphTargets()`;
`node.morphTargetInfluences` is animated by `animation.weightsTrack` or written. Each placement of a
shared geometry reads its own palette and weights.

Actions blend by `weight`; `action.blendMode = 'additive'` adds the difference from the clip's first
key. Fades, layers, bone masks, montages, clip events, root motion and the animation graph:
[Animation graph](animation-graph.md#animation-graph-fades-montages-and-root-motion). `animation.twoBoneIK(root, mid, end, target, pole?, weight?)` solves a bone chain after
sampling; `animation.windClip(bones, options?)` loops bones (`direction: [x, z]`, `angle` in
radians, `frequency` in Hz). `mesh.waves` shares the physics' waves with a water mesh
([PHYSICS.md](../PHYSICS.md)).

An instanced skinned object a compile named (`objectSettings.skinnedInstance`,
[COMPILER.md](../compiler/the-partitions-grids.md#object-settings)) plays its baked clip on the GPU
by itself, from the scene's load: no mixer moves it
([ENGINE.md](../engine/animation-banks.md#animation-banks)).

The GPU deforms vertices before culling and drawing
([ENGINE.md](../engine/gpu-deformation.md#gpu-deformation)). `metrics.gpuDeformationMs` is the
latest measured WebGPU deformation time, `null` without a timestamp sample.

The GPU deformation is a module, on by default: `world.modules.set('deformation', false)` draws
every deformed model at its rest pose, fetches and runs nothing of it and gives back what the GPU
held; the skeletons, mixers, morph weights and waves stay as written, and the models are deformed
again once it is back on ([Modules](modules.md)). The mixers advance whatever it says: that is the
`animation` module's word.
