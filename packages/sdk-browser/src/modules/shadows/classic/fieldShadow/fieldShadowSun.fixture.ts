/** The lights of a field shadow test's runtime: the lights on, the sun projected second of a run of
 *  two, the forward sun (`forwardFieldSun`) at its slot. */
export const forwardSunLights = () => ({
  lampsOn: true,
  pagedShadow: { plan: { projected: [{ id: 'moon' }, { id: 'sun' }] } },
  store: { forwardDirectionalSlot: 3, slotOf: (id: string) => (id === 'sun' ? 3 : 1) },
})
