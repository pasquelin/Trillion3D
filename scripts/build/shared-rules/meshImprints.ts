// The constants of a mesh's imprints product, written once in TypeScript
// (`packages/sdk-core/src/contracts/meshImprintsAbi.ts`) and printed into the compiler's Rust
// (`../generate-shared-rules.ts`): the file's name, its magic and version, its records and its
// flags.
import * as imprints from '../../../packages/sdk-core/src/contracts/meshImprintsAbi.ts'
import { header, rustConsts } from './statements.ts'

/** The mesh imprints' shared constants, `imprint_representation/abi.rs`. */
export function meshImprintsAbiRust() {
  return `${header(['packages/sdk-core/src/contracts/meshImprintsAbi.ts'], '//!')}

/// The file, the magic, the version, the records, the flags and the directions of \`meshImprints.bin\`.
${rustConsts({
  MESH_IMPRINTS_FILE: [imprints.MESH_IMPRINTS_FILE, '&str'],
  MESH_IMPRINTS_MAGIC: [imprints.MESH_IMPRINTS_MAGIC, 'u32'],
  MESH_IMPRINTS_VERSION: [imprints.MESH_IMPRINTS_VERSION, 'u32'],
  MESH_IMPRINTS_HEAD_BYTES: [imprints.MESH_IMPRINTS_HEAD_BYTES, 'usize'],
  MESH_IMPRINTS_MESH_BYTES: [imprints.MESH_IMPRINTS_MESH_BYTES, 'usize'],
  MESH_IMPRINTS_IMPRINT_BYTES: [imprints.MESH_IMPRINTS_IMPRINT_BYTES, 'usize'],
  MESH_IMPRINTS_FLAG_TWO_SIDED: [imprints.MESH_IMPRINTS_FLAG_TWO_SIDED, 'u32'],
  MESH_IMPRINTS_FLAG_HLOD_CELL: [imprints.MESH_IMPRINTS_FLAG_HLOD_CELL, 'u32'],
  MESH_IMPRINTS_DIRECTIONS: [imprints.MESH_IMPRINTS_DIRECTIONS, 'usize'],
})}
`
}
