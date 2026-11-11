# Graph materials

A material drawn by a graph (`MaterialGraph`, the editor's `.mtlx`) is named by the job under its
exact glTF material name, as `sky` and `responsive` are, with the image each texture node reads
and the material's own clip value where it names one:

```ts
await prepareInBrowser(
  { files, main: 'scene.t3dworld' },
  {
    resourceBaseUrl: '/assets/scene/',
    hlod: { levels: 3 },
    materials: {
      'Materials/Rust.mtlx': {
        graph: {
          graph: rust, // a MaterialGraph, or its saved form (`toJSON`)
          textures: {
            4: { image: 'Images/rust.png' },
            9: { image: 'Images/rust-n.png', colorSpace: 'linear', flipY: false },
          },
          opacityMaskClipValue: 0.5,
        },
      },
    },
  },
)
```

- `graph`: a `'surface'` graph, made with `MaterialGraph` or its saved form; `textures`: by a
  texture node's rank, its image's path from the source's folder (a world's, its folder). The
  texture is read as the node's own texture is — a saved graph holds none: a new `Texture`'s
  settings —, under what the entry names over it: `colorSpace` (`'srgb'`, the default, or `'linear'`
  for data), `wrapS`, `wrapT` (`'repeat'`, the default, `'clamp'`, `'mirror'`), `flipY` (its rows
  read from the last, `true` by default as the engine's loaders read a picture), `repeat`, `offset`,
  `rotation` and `repeatFirst` (its placement, `Texture.transform`); a setting the engine does not
  read — a flag that is no boolean, a placement that is no finite number — refuses the graph, naming
  the node. A texture of a material function the graph calls is not baked yet: the graph is refused.
  `opacityMaskClipValue`: the material's own (`Material.opacityMaskClipValue`), which its HLOD cuts
  a mask at as its objects are cut.
- **One evaluator.** The job's host — `prepare` and `prepareMany` on a machine, `prepareInBrowser`
  in a page — translates each graph before the job starts (`sdk-browser/src/materials/graph/bake`):
  the runtime's own `compileGraph` of the outputs the bake reads alone (an offset of the vertices, a
  displacement and the other outputs are not compiled, nor are the textures they read asked an
  image), its texture reads and its context the bake's (`bakeWgsl.ts`, printed into the bake as
  `graph_context.wgsl`), its footprints found at the neighbouring texels. It compiles the graph
  twice, as the runtime does for the passes that may draw it (`surfaceProgram.ts`): for the opaque
  passes — masked where the graph wires a mask — and for the transparent pass, which reads its
  opacity. A graph of closures (slabs mixed, layered or coated) is compiled into the one closure its
  tree folds into, as Unreal bakes Substrate's fully simplified material, each slab read for the
  outputs the bake reads alone: a slab's anisotropy, tangent, coat, cloth or subsurface colour is
  not compiled, asks no image and freezes nothing, as the closure the tree folds into blends none of
  them. The compiler reads that translation (`GraphBakeWire`: per compile its WGSL, its values, each
  texture slot's image and how it is read, whether its look needs its mesh, the nodes it freezes),
  never the graph: the job's options carry the translation, a graph itself is refused
  (`INVALID_OPTIONS`). As a graph's code outgrows a command line, a Node host hands the native
  compiler its job's arguments in a file (`--args FILE`,
  [Invocation](../invocation.md#invocation)). The native and the WebAssembly compilers read the
  same translation and run it on their GPU — the machine's through wgpu, the page's WebGPU device —
  so both write the same folder, a texel's byte following the GPU as for any bake.
- **The bake** (Unreal's material baking: the material's own shader rendered in the mesh's texture
  space). Every bake of a layer baking its materials — an approximated shell's views, a simplified
  layer's, a merged entry's tile — reads a source drawn by a graph through it, by its own program —
  the bake's shaders, each compile's code once and a dispatch to each one's function —, made once
  for the job and kept with the device by its text, the latest four; a job drawing no graph runs a
  program holding none of the graphs' code. A voxel layer, and a merged layer keeping its materials,
  read the glTF material, as Unreal's voxel and approximate proxies build from the mesh's own data:
  their HLOD shows no graph. A surface is read through the compile its glTF material says the
  runtime draws it by: the transparent pass's where it blends, the opaque passes' otherwise. At a
  point of a source triangle the graph is given its first two texture sets (the second standing for
  every set past it, the first where the mesh carries no second, as the engine reads it), its place
  in the world, its vertex normal and colour; each texture is read through its transform, its rows
  from the last where it says so, filtered over the footprint as the engine filters it. It gives
  each output as the runtime's passes hold it (`heldOutputs`): its base colour, roughness, metallic,
  specular, occlusion and opacity held to the unit interval, its emission at zero and above, its
  normal in tangent space — bent over the frame the engine rebuilds from the triangle's first set,
  as the runtime bends a graph's normal —, and its mask as it is. A surface the opaque passes draw
  is cut where its graph wires a mask, at its material's `opacityMaskClipValue` where the job names
  one, else at its glTF cutoff where it names one above zero, else at the runtime's default clip
  (`0.3333`) — as the runtime cuts it (`maskClipValue`) and Unreal bakes a masked material at its
  own clip value —, whatever its glTF says; a blended or transmitting surface is never cut. That cut
  is the bake's alone: the CPU's walks and a voxel layer read the glTF material's. A merged atlas
  bakes a graph reading its place, a normal, a vertex colour or a second set on its mesh, as Unreal
  does with `bUseVertexDataForBakingMaterial`, any other on its tile; a binned atlas weighs a
  graph's entry by the images the graph reads (`binByTextureSize`). A simplified layer bakes every
  material a graph draws on its objects' meshes, as it bakes a textured one: its look may change
  across them.
- **Frozen.** What depends on the view or the time is read at a fixed value, as Unreal's material
  baking reads it: the time at zero, the camera at the world's origin (`MaterialRenderItem.cpp`'s
  `ViewOrigin`) and the view direction the vertex normal (`FExportMaterialCompiler::CameraVector`:
  a fresnel, a reflection read along the normal), the pixel normal the vertex normal (the export
  proxy's `PixelNormalWS`), the object's position the world's origin. Each frozen node of the
  compile a surface is read through — through every slab and every mix of a graph of closures —
  is told once per world actor wearing the material on an object whose layers bake
  (`graph-node-frozen`, in `worldRoots.graphWarnings`), for instance:

  ```text
  world actor "<id>": material "<name>": its HLOD bakes node 4 (time), node 9 (camera vector) at a fixed value
  ```

- **Refused.** A graph the runtime refuses — a node that does not compile on a surface, a texture
  node naming no image or reading settings the engine does not — and one whose code does not compile
  on the job's device bakes as its glTF material holds it, told per actor with the node, or the
  device's reason, where there is one (`graph-material-refused`); the job goes on. Each graph's code
  is first compiled on the device in the bake's program, its own dispatch alone in it — the module,
  its layout and each pass's pipeline, under the device's out-of-memory, internal and validation
  scopes, as a bake makes them —; the program is then made of the graphs that compile. Should that
  program not compile, every graph of the job is left out and told, its surfaces baked as their glTF
  materials hold them, as Unreal falls back to the default material. Code the device left out makes
  the product that device's, not the job's: the compile cache keeps neither the cells of a layer
  baking its materials that wear the graph nor the product, which names those materials
  (`worldRoots.graphsLeftOut`) and is built again on a rerun — as Unreal saves a shader map to its
  derived data cache only once it compiled —, so a run on a device compiling it bakes it. A graph is
  checked only where a layer of the job bakes and a cell is left to build: a job whose layers bake
  nothing, or whose cells the compile cache all holds, compiles no graph on the device — its graphs
  ask no GPU of the machine — and tells what the host refused and the frozen nodes alone. The run's
  metrics count the graphs it read (`hlodGraphsRead`) and those of them it compiled on the device,
  refused or not (`hlodGraphsChecked`): a graph that compiled is known by its text for the rest of
  the process and compiled no more, one refused is compiled again at every run. A node list
  (`listNodes`, `listNodesInBrowser`) and a ragdoll's fit bake nothing, so their host translates no
  graph and hands none.
- **Near objects** keep the glTF material their file names: only the HLOD reads the graph. A layer
  baking its materials never merges a material a graph draws with an equivalent plain one; a layer
  keeping them reads no graph, and merges it as it merges equivalent plain materials. The graphs,
  and their images' bytes, are part of the cache key — the images fingerprinted with the scene's —
  and of the key of each HLOD cell wearing them whose layer bakes its materials, which fingerprints
  them again, as it does the scene's images: an edited graph or a rewritten image builds those cells
  again, every other is kept — a cell of a layer keeping its materials reads no graph. An image a
  graph reads as stored (`flipY: false`) in the colour space a texture of the source reads the same
  file in shares that texture's decode; any other is decoded once for the graphs.
