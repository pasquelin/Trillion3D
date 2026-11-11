# Families

Thirteen families describe the scene:

| Family              | What it is                                                                                      | Example                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `geometry`          | shape alone                                                                                     | `geometry.sphere(1, 64, 32)`, `geometry.tube(math.path(points), 64, 0.2)`                                            |
| `material`          | matter alone                                                                                    | `material.meshStandard({ color: 0x8899aa, metalness: 0.9 })`, `material.meshPhysical({ transmission: 1, ior: 1.5 })` |
| `object`            | shape and matter, placed                                                                        | `object.mesh(geometry.sphere(1), steel)`, `object.instanced(trunk, bark, 1e4)`, `object.group()`                     |
| `light`             | lights                                                                                          | `light.ambient({ intensity: 0.2 })`, `light.spot({ outerConeAngle: 0.4, innerConeAngle: 0.1, distance: 30 })`        |
| `camera`            | cameras, and a lens (`await camera.cine({ focalLength: 50 })`)                                  | `world.camera = camera.perspective({ fov: 55, near: 0.1, far: 500 })`                                                |
| `math`              | vectors, quaternions, boxes, paths                                                              | `math.vector3(0, 1, 0)`, `math.box3().setFromObject(set)`                                                            |
| `texture`, `loader` | pictures                                                                                        | `const albedo = await loader.texture('wood.jpg')`, `albedo.wrap = wrap.repeat`                                       |
| `helper`            | marks                                                                                           | `helper.grid(20, 20)`, `helper.axes(2)`                                                                              |
| `controls`          | mouse handles moving an object                                                                  | `controls.transform(world).attach(ball)`                                                                             |
| `animation`         | clips, mixers and sequences ([sequencer](sequencer.md#sequencer-and-cine-camera))               | `animation.createMixer(set)`, `animation.clip('bob', 2, [track])`, `await animation.sequence(world.scene, spec)`     |
| `buffer`            | hand-built geometry                                                                             | `geometry.createBuffer({ position: buffer.float32(vertices, 3), index: buffer.uint32(indices) })`                    |
| `effect`            | post-processing                                                                                 | [Canvas, camera and teardown](canvas-camera-and-teardown.md#canvas-camera-and-teardown)                              |
| constants           | `blending`, `side`, `wrap`, `filter`, `colorSpace`, `toneMapping`, one named value per constant | `steel.side = side.double`, `world.toneMapping = toneMapping.none`                                                   |

Nine more, because geometry is **cut into pages** moved in and out of memory:

| Family       | Members                                                      | What it does                          | Example                                                                                                                                            |
| ------------ | ------------------------------------------------------------ | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page`       | `createStreamer`, `createCache`, `httpSource`, `decode`      | geometry in pages                     | `page.createStreamer({ source: page.httpSource('assets/forest/', { pages, cache: createPageCache() }) })`, passed as `scene.load(url, { stream })` |
| `budget`     | `geometryPool`, `texturePool`                                | fixed envelopes                       | `world.budget.geometryPool = 512 * 1024 * 1024`                                                                                                    |
| `metric`     | `frame`, `gpuPasses`                                         | measured image cost                   | `metrics.selectedTriangles`, `metrics.residentPages` in `world.onFrame`; `metric.gpuPasses(world)`                                                 |
| `diagnostic` | `createChannel`, `presentationColor`, `transparentOcclusion` | watching the engine                   | `world.diagnostic.mode = 'clusters'` (or `'xray'`, `'triangles'`, `'beauty'`)                                                                      |
| `capability` | `detect`, `lighting`                                         | what the machine grants               | `(await capability.detect()).webgpu`                                                                                                               |
| `capture`    | `surface`, `buffer`, `graphNode`                             | an image aside, at another resolution | `capture.surface(world, { width: 3840, height: 2160 })`                                                                                            |
| `pose`       | `fromBounds`, `runPath`, `pointOfInterest`                   | named poses, framing, path replay     | `world.camera.set(pose.fromBounds(math.box3().setFromObject(set)))`                                                                                |
| `batch`      | `transformPoints`, `composeMatrix4`, `frustumKeepsBox`       | many matrices at once                 | `batch.composeMatrix4(outputs, positions, quaternions, scales, 1000)`                                                                              |
| `terrain`    | `create`                                                     | a landscape cut into components       | `await terrain.create(world, { components: [8, 8], grain: 256 })`, [Terrain](terrain.md#terrain)                                                   |

A picture file's first row is its top. `loader.texture` and `loader.data` read it turned
(`flipY`), as a page's geometry runs its coordinates up (v = 1 at the top): a normal map loaded
with `loader.data` lines up with the colour map beside it. A glTF's pictures, whose coordinates
run down (v = 0 at the top), are read as they are by the scene importer; `texture.data` reads its
pixels' first row at v = 0.

`texture.data(pixels, width, height, format)` takes bytes (`'r'`, `'rgb'`, `'rgba'`, a
`Uint8Array`), half floats (`'rgb16f'`, `'rgba16f'`, their bits in a `Uint16Array`) or floats
(`'rgb32f'`, `'rgba32f'`, a `Float32Array`): an HDR picture whose light passes white, as Unreal holds a
`PF_FloatRGBA` texture. A colour map (`map`, `emissiveMap`, a sky material's) samples it filtered, as
it is, from the colour atlas's half-float pool (16 bits a channel, floats held as half floats as
Unreal holds an HDR texture); a colour is read opaque. `needsUpdate` and `writeRows` send it again in
place, the rows written alone. Prefer `'rgba16f'`: half floats all finite go up as given, in one write;
floats bound for half floats are converted on the CPU as they go up, a band of rows at a time (by the
engine's `Float16Array` where it has one: nearest, a NaN zero, past the largest half that half), and
half floats given infinite or NaN are kept so too, the page's array left as given; no copy of the
picture is kept. A storage that is not the
format's, and floats given to a data map (normal, roughness, …), are refused by name where the
texture is filled. A session whose half-float pool holds BC6H blocks (cooked half-float chains, on a
device of BC formats) keeps them, and encodes the floats a colour map is given into BC6H blocks on the
GPU as they go up (mode 11, as Unreal adapts a texture into such a pool) — no chain taken to texels,
eight times their bytes, nothing refused; the sky module's backdrop (`scene.sky = { backdrop: { map }
}`) holds its picture apart and takes them as they are in any session.

One rule reads a texture's values wherever it is a colour — a material's colour map, a sky
material's, the sky module's backdrop —: bytes are a picture's colours, decoded from sRGB, whatever
the texture's `colorSpace`; half floats and floats are linear light. A data map reads bytes as plain
numbers. A byte of 128 is 0.22 of light on a dome and behind the surfaces alike, as Unreal's sRGB
flag, on for a colour texture, decodes it.

`metric.frame(world)` is never `null`: before the first frame it holds every metric key, totals
(`cpuFrameMs`, `pageLoads`, `pageBytesRead`) at zero and every measure `null`.

The world is not a family: it carries `scene`, `camera`, `budget`, `diagnostic`, `controls`,
`listener` (its ears: [Sound](sound.md)), `onFrame`, `render`, `invalidate` and `dispose`. The
`object` family also places sounds and rooms of sound: `object.sound(await loader.sound(url))`,
`object.audioVolume(reverb, zone)`; and the objects a session draws of its own, placed as nodes where
Unreal places their actors: `object.planarReflection(settings)`, `object.reflectionCapture(settings)`
and `object.localFogVolume(settings)` ([reflections](canvas-camera-and-teardown/ambient-cubemap-and-reflection-captures.md),
[local fog volumes](lights/height-fog-part.md#local-fog-volumes)). There is no level-of-detail object and no batched
mesh type: DAG cut, instancing and draw grouping are native — meshes of one shape and material are
one batch; `object.instanced` places one at many matrices with no node each, and
`object.instances(source, { capacity })` a mesh or a whole compiled model, one row per copy in the
batches its meshes are drawn from
([instanced meshes](canvas-camera-and-teardown/instanced-meshes.md)).

In a compiled scene, moving a node or its parent moves the reach of the bounce's rays and restarts
bounce probe convergence, with no invalidation call.
