# Spline meshes

The page's side is [SDK.md](../sdk/canvas-camera-and-teardown/spline-meshes.md#spline-meshes). The
code lives under `sdk-core/world/spline/`, reached only through the `splineMesh` family
(`api/splineMeshCode.ts`, `session/host/families.ts`): the CDN core holds none of it
(`scripts/build/core-sources.ts`, `NOT_IN_CORE`).

The source is read once (`sourceShape.ts`, `readSource`): each vertex as a share of the source's
length, an offset across from the middle of its width and a height, its normal and tangent in that
frame, its triangles run after run, and the distinct shares a cross-section of vertices stands at.
The points resolve into segments of sixteen numbers each (`curve.ts`, `resolveSegments`), Hermite
curves whose lengths are measured over 64 chords (`lengthTable`) and read back as parameters
(`parameterAt`). A segment's copies are tiled as Unreal's landscape spline tiles them (`slices.ts`,
`tileShares`); each copy's distinct shares make slices (`sliceAt`: the point, the frame turned by
the roll, the scales across and up), and every vertex of a cross-section is laid from its slice
(`bake.ts`, `bakeSegment`), its normal through the inverse of the slice's scales.

A segment is one mesh under the `SplineMesh` node (`splineMesh.ts`), keyed by its sixteen numbers.
Writing the points resolves them again and keeps every segment whose key it finds, its mesh, lists
and body untouched; a segment whose key changed is baked into the mesh that stood at its rank, in
place while it holds as many copies (`segmentGeometry.ts`, `heldLists`, `rewritten`), its lists
replaced otherwise (`shapeSegment`). The world reads a rewritten segment as any page geometry: cut
again with its levels, or written in place once rewritten on two frames in a row
([Dynamic geometry](dynamic-geometry.md#dynamic-geometry)); the physics makes its static body again
from the new triangles. Nothing runs per frame: the spline holds no frame hook.
