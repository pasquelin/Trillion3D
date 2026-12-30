# Distance fields and chart examples

A merged chain whose coarse levels shade the far band: every merged or approximated shell has a
distance field by default (`allowDistanceField`; `false` leaves it out), which stands for its
objects in the world field while the cut draws it. The density and the most voxels along an axis
are those of the scene's meshes, the HLOD cells' included:

```js
await compile({
  source: 'district.glb',
  cache: 'cache/district',
  resourceBaseUrl: '/assets/district/',
  hlod: {
    layers: [
      { name: 'hlod0', builder: 'instanced', parent: 'hlod1' },
      {
        name: 'hlod1',
        builder: 'merge',
        parent: 'hlod2',
        lodSelection: 'lowest',
      },
      {
        name: 'hlod2',
        builder: 'merge',
        parent: 'hlod3',
        lodSelection: 'lowest',
        allowDistanceField: false, // this level alone stands in no field
      },
      { name: 'hlod3', builder: 'approximate', spatiallyLoaded: false },
    ],
    default: 'hlod0',
  },
  meshBuild: { distanceFieldDensity: 0.2, distanceFieldMaxResolution: 256 },
})
```

The world report (`worldRoots` in the compile result) gains `actorFields`, the number of HLOD cells
that got a field; the cook's step timings (`metrics.hlodStepMs`) gain `distanceField`.

What a cell's field costs: 200 bytes of `distanceFields.bin`, and its bricks, which are files of
their own, loaded one level of detail at a time. Measured on two districts:

| District                         | Cells with a field | `distanceFields.bin` | Bricks   | Processor instructions of the compile |
| -------------------------------- | ------------------ | -------------------- | -------- | ------------------------------------- |
| long blocks, up to 1.9 km a cell | 67                 | + 13 400 bytes       | + 51 MB  | + 3 %                                 |
| towers on a coast, dense meshes  | 366                | + 73 200 bytes       | + 125 MB | + 36 %                                |

On the GPU the bricks share the atlas of every field, which doubles when it is full, up to the bound
`meshFieldBrickAtlasDepth` sets: 134 to 268 MB on the second district. A layer pays none of it with
`allowDistanceField: false`; its cells are then in no reflection once they are off the screen.

A world compiled before this default opens and draws as before: its merged cells hold no field, so
they stay out of the reflections. Compile it again to give them one. The new compiler reads no cell
that another one kept ([Incremental builds](incremental-builds.md#incremental-builds)).

The old chart layout on a `merge` layer, the spectral charts on an `approximate` one:

```ts
hlod: {
  layers: [
    // Each cell's meshes merged into one atlas, a mesh baked on its own triangles laid out by the
    // old chart layout of its first texture set.
    {
      name: 'blocks',
      builder: 'merge',
      mergeMaterials: true,
      reuseLightmapUVs: false,
      uvMethod: 'legacy',
      parent: 'far',
    },
    // The far shells unwrapped by spectral charts at a looser stretch bound.
    {
      name: 'far',
      builder: 'approximate',
      spatiallyLoaded: false,
      approximation: { uvMethod: 'uvAtlas', uvAtlasStretch: 0.2 },
    },
  ],
  default: 'blocks',
}
```

A job that names no `uvMethod` and keeps `reuseLightmapUVs` on keeps its cache key and its bytes. A
job with `reuseLightmapUVs: false` has new bytes (the entries are laid out together now): recompile
it.
