// The sets the prefiltered distant shadow's tests share: the same capacities, with the feature (`ON`)
// and without (`OFF`).
import {
  pagedShadowLayout,
  type PagedShadowLayout,
} from '../../../lighting/shadows/pagedShadow/layout.ts'

export const MAPS = {
  coverMode: 'suns' as const,
  fullMapCapacity: 127,
  sunMapCapacity: 35,
  poolPages: 256,
}
export const OFF: PagedShadowLayout = pagedShadowLayout(MAPS)
export const ON: PagedShadowLayout = pagedShadowLayout({ ...MAPS, prefilteredDistant: true })
