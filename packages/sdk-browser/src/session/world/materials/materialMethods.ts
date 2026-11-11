import type { MeasuredWorld } from '../../explorer.ts'
import type { SceneMaterialPatch } from '../../../api/materialValues.ts'
import { drawing } from '../session.ts'
import type { HeadlessParts } from '../worldParts.ts'

/** The public world's page-material methods delegate to its current drawing session. */
export function worldMaterialMethods(
  session: () => MeasuredWorld | null,
  invalidate: () => void,
  headless?: HeadlessParts,
) {
  const drawn = () => drawing(session(), headless)
  const createMaterial: MeasuredWorld['createMaterial'] = ((props = {}) =>
    drawn().createMaterial(props)) as MeasuredWorld['createMaterial']
  return {
    /** Current imported materials, followed by page-created materials. */
    materials: () => drawn().materials(),
    /** One material by its listed ID. */
    material: (id: string) => drawn().material(id),
    /** Source-file values, before any page edits. */
    importedMaterials: () => drawn().importedMaterials(),
    /** Changes an imported or created material on the next frame. */
    setMaterial(id: string, patch: SceneMaterialPatch) {
      drawn().setMaterial(id, patch)
      invalidate()
    },
    /** Creates a page-owned material; with a bitmap map, await admission before assignment. */
    createMaterial,
    /** Releases an unused created material; reassign its drawables first. */
    dropMaterial: (id: string) => drawn().dropMaterial(id),
    /** Runtime map bytes held or pending, under the fixed 64 MiB ceiling. */
    materialMapBytes: () => drawn().materialMapBytes(),
    /** Gives a compiled `mesh/primitive` the page's created material. */
    assignMaterial(primitive: string, id: string) {
      drawn().assignMaterial(primitive, id)
      invalidate()
    },
  }
}
