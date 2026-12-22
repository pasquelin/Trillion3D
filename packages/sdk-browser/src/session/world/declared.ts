/**
 * WHAT THE SCENE DECLARES AHEAD OF ITS CUTS (#1677). A world's session opens without waiting for its
 * scene's meshes to be cut: each mesh joins it as its cut lands. Its preparation still chooses its
 * programs by every mesh the scene holds, cut or not: the surface each will wear, the attributes its
 * pages will carry, whether it blends, whether it deforms (`DeclaredSurface`). The shade census
 * reads them beside its pages (`../../visibility/passes/shadeCensus.ts`), so the image a mesh joins
 * finds its programs made, as the image of a session opened on its pages would.
 *
 * The list is the one the opening took (`declare`), kept until each of its meshes landed or left
 * and their joins settled (`settle`): then it empties, its revision moves, and the census counts
 * the pages alone.
 */
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { firstMaterial } from '../../../../sdk-core/src/contracts/material.ts'
import { deforms } from '../../../../sdk-core/src/world/geometry/drawnDeformation.ts'
import { drawnTwoSided } from '../../../../sdk-core/src/physics/soft/engine.ts'
import type { DeclaredSurface, DeclaredSurfaces } from '../../visibility/passes/shadeCensus.ts'
import type { createWorldMaterials, MaterialEntry } from './materials/materials.ts'
import { readingOf } from './cutContent.ts'

type Materials = Pick<ReturnType<typeof createWorldMaterials>, 'entryOf' | 'surfaceOf'>

/** Whether `geometry` holds the list `name` for each of its vertices: what the cut reads of it
 *  (`readList`), never read here. */
const listed = (geometry: Geometry, name: string) => {
  const list = geometry.attributes[name],
    position = geometry.attributes.position
  return !!list && !!position && list.count >= position.count
}

/**
 * What `mesh` brings to the session once cut, read off its geometry and material alone, before
 * the cut (`drawnTriangles`): the surface its batch will wear (`MaterialsTable.surfaceOf`) and the
 * attributes its pages will carry — normals always (read, or computed), the uv where faces read
 * one or a dashed line measures its length, the colours where it holds one per vertex —, whether
 * it blends and whether it deforms; `worn` hears the material entry it wears. None for a mesh with
 * no corner or no material.
 */
function declaredSurfaceOf(
  mesh: Mesh,
  materials: Materials,
  worn: (entry: MaterialEntry) => void,
): DeclaredSurface | undefined {
  const material = firstMaterial(mesh.material),
    { geometry, primitive } = mesh
  if (!material || !geometry.attributes.position?.count) return undefined
  const entry = materials.entryOf(material)
  worn(entry)
  const { options, blended } = readingOf(mesh)
  const lines = primitive.startsWith('line') || (primitive === 'triangles' && options.wireframe)
  const faces = !lines && primitive !== 'points'
  const colors = listed(geometry, 'color')
  const drawn = { lines, spriteRadius: primitive === 'sprite' ? 0 : undefined, colors }
  const twoSided = drawnTwoSided(mesh.physics?.soft?.type)
  return {
    surface: materials.surfaceOf(entry, drawn, twoSided),
    geometry: {
      hasUv: faces ? listed(geometry, 'uv') : lines && options.dashed,
      hasNormal: true,
      hasTangent: false,
      hasColor: colors,
      hasExtraUv: false,
    },
    blended,
    deforms: deforms(geometry),
  }
}

/** The surfaces the scene declares (`DeclaredSurfaces`), as a world's contents keep them. */
export function createDeclared(materials: Materials) {
  const surfaces: DeclaredSurfaces & { revision: number; surfaces: DeclaredSurface[] } = {
    revision: 0,
    surfaces: [],
  }
  let waiting = new Set<Mesh>(),
    settling = false
  const entries = new Set<MaterialEntry>()
  return {
    /** The list the session reads, live. */
    surfaces: surfaces as DeclaredSurfaces,
    /** The material entries the declared surfaces are worn from: kept by the table while they are
     *  declared (`keepWornEntries`), so the batch each mesh lands on wears the surface declared. */
    entries: entries as ReadonlySet<MaterialEntry>,
    /** The meshes `meshes` the opening found on their way — in the scene, their cut not landed —
     *  declared, in place of the list before. */
    declare(meshes: Iterable<Mesh>) {
      waiting = new Set(meshes)
      settling = false
      surfaces.surfaces = []
      entries.clear()
      const worn = (entry: MaterialEntry) => void entries.add(entry)
      for (const mesh of waiting) {
        const declared = declaredSurfaceOf(mesh, materials, worn)
        if (declared) surfaces.surfaces.push(declared)
      }
      surfaces.revision++
    },
    /** After a seat: the meshes `done` says landed or left no longer wait; once none does, the list
     *  empties as the joins then in flight (`joining`) settle. */
    settle(done: (mesh: Mesh) => boolean, joining: () => Promise<unknown> | undefined) {
      if (!waiting.size || settling) return
      for (const mesh of waiting) if (done(mesh)) waiting.delete(mesh)
      if (waiting.size) return
      settling = true
      const empty = () => {
        if (waiting.size || !settling) return // declared again meanwhile
        settling = false
        surfaces.surfaces = []
        entries.clear()
        surfaces.revision++
      }
      const flying = joining()
      if (flying) void flying.then(empty, empty)
      else empty()
    },
  }
}
