import { defineModule } from '../descriptor.ts'

/**
 * The shadows module: the shadows the lights cast — the shadow maps, the classic atlas and the field
 * shadows, the capsule, contact, first-person, per-object and ray-traced shadows —, made by code
 * fetched as a session's preparation starts where a light takes a shadow. On unless a source
 * switches it off, so a page that says nothing draws as it always did. A switch over
 * `shadowQuality`, never in its place: while it runs, the settings as every layer resolves them (a
 * saved scene, the page, the editor) decide, as before the module. Off, the image is the one
 * `shadowQuality: 0` draws — no light takes a shadow, no contact nor capsule shadow —: nothing of its
 * code is fetched and the shadows hold nothing on the GPU, the maps' pool and tables given back
 * whatever `shadowDynamicDeallocationMode` says. The settings stay as written and cast again when it
 * is switched back on. It has no parts.
 */
export const SHADOWS_MODULE = defineModule({
  name: 'shadows',
  summary:
    'The shadows the lights cast: the shadow maps, the field, capsule, contact, per-object and ray-traced shadows, fetched as a session whose lights cast is prepared.',
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { shadowQuality: 0 },
})
