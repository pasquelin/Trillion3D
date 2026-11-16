import { defineModule } from '../descriptor.ts'

/**
 * The deformation module: the skinned, morphed, wave-carried and soft geometry moved on the GPU —
 * a skeleton's pose, morph weights, waves, a soft body's vertices and the animation banks' tracks —,
 * by code fetched the first time a session's roots deform. On unless a source switches it off, so a
 * page that says nothing draws its characters as it always did. Off, it holds nothing: no record, no
 * result, no pass, no code fetched; every deformed model is drawn at its rest pose, and what a page
 * declares — skeletons, morph weights, waves, soft bodies — stays declared and is drawn deformed again
 * when it is switched back on. The animation is another module: its clips advance whatever this one
 * says, and a pose a page writes by hand is drawn while this one runs. It has no parts.
 */
export const DEFORMATION_MODULE = defineModule({
  name: 'deformation',
  summary:
    'The skinned, morphed, wave-carried and soft geometry moved on the GPU, its code fetched with the first session whose models deform.',
  enabledByDefault: true,
  requires: [],
  parts: [],
})
