/** What the bounce's probes read of the image, as the last image left it (`probeInputsMoved`). */
export type ProbeInputs = {
  scene: number
  resources: number
  pages: number
  waiting: boolean
  busy: boolean
  casters: number
}

/** What no image has left yet: the first image is a move. */
export const newProbeInputs = (): ProbeInputs => ({
  scene: -1,
  resources: -1,
  pages: -1,
  waiting: false,
  busy: false,
  casters: -1,
})
