# `meshImprints.bin`

The imprints of the meshes that kept some, and of the HLOD cells whose layer allowed a distance field
(`rust/imprint_representation/encode.rs`, read by `sdk-core/src/lighting/meshImprintsFile.ts`; settings in
[COMPILER.md](../compiler/mesh-imprints.md#mesh-imprints)). An imprint is a box looking at the mesh along one of
the six axis directions; a mesh's imprints cover its surface. Words are little-endian, lengths are metres
in the mesh's object space (the world's for an HLOD cell's).

- Head, 16 bytes: magic `T3MC`, version (1), number of meshes, number of imprints.
- A 40-byte record per mesh: two words (owner, flags), the low and high corners of the box the imprints
  were fitted in (six `f32`), the rank of the mesh's first imprint in the imprint table and its imprint count
  (`u32` each).
- Then the imprint table, 64 bytes an imprint, each mesh's imprints in the records' order: the box centre (three
  `f32`), its half-extents along its own axes (three `f32`), its three axes (three `f32` each: unit
  vectors, the third facing out of the mesh) and the direction it looks along (`u32`).

| Direction | Faces out along | Direction | Faces out along |
| - | - | - | - |
| 0 | `-x` | 3 | `+y` |
| 1 | `+x` | 4 | `-z` |
| 2 | `-y` | 5 | `+z` |

The record's third word holds flags:

| Bit | Name | Meaning |
| - | - | - |
| 0 (`1`) | `MESH_IMPRINTS_FLAG_TWO_SIDED` | a quarter of the triangles or more are two-sided (or the build asked for all): the mesh was covered as foliage is, by its outer imprints alone |
| 1 (`2`) | `MESH_IMPRINTS_FLAG_HLOD_CELL` | an HLOD cell's imprints: the first word names a cell of the world's chain of HLOD cells ([World HLOD](prepared-scene-tables.md#world-hlod)), not a compiled mesh, and lengths are in the world's space, not the mesh's object space |

A mesh whose build keeps no imprint (`maxMeshImprints` 0) has no record; a mesh the imprints found none for has
a record of no imprint. The manifest's `meshImprints` section names the file and lists, per record,
`{ "mesh": <mesh or cell>, "twoSided": <bool>, "imprints": <count> }`, with `"hlodCell": true` on an HLOD
cell's:

```json
{
  "meshImprints": {
    "version": 1,
    "file": "meshImprints.bin",
    "imprints": 14,
    "meshes": [
      { "mesh": 0, "twoSided": false, "imprints": 6 },
      { "mesh": 5, "twoSided": false, "hlodCell": true, "imprints": 8 }
    ]
  }
}
```

The section also carries `bytes`, `headBytes`, `meshBytes` and `imprintBytes`. A scene whose meshes keep
no imprint writes neither file nor section. Constants: `MESH_IMPRINTS_VERSION`, `MESH_IMPRINTS_MAGIC`,
`MESH_IMPRINTS_HEAD_BYTES`, `MESH_IMPRINTS_MESH_BYTES`, `MESH_IMPRINTS_IMPRINT_BYTES`, `MESH_IMPRINTS_DIRECTIONS`,
`MESH_IMPRINTS_FLAG_*` (`packages/sdk-core/src/contracts/meshImprintsAbi.ts`).
