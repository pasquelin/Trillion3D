// The bindings a volumes kernel's text declares, read whole: what the kernels' tests
// (`voxelGrid/gridBuild.test.ts`, `voxelGrid/gridRaster.test.ts`, `sparseVoxels/sparseVoxels.test.ts`,
// `sparseVoxels/boxHierarchy.test.ts`, `volumetricShadow/volumetricShadow.test.ts`) hold its layout
// to: every `@binding(n)`, whatever its group, in the order the text declares them — where
// `wgslBindingNumbers` reads one group's, ascending.

/** Every binding number `text` declares, of any group, in the text's order. */
export const declaredBindings = (text: string) =>
  Array.from(text.matchAll(/@binding\((\d+)\)/g), (m) => Number(m[1]))
