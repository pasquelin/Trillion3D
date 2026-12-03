import { defineModule } from '../descriptor.ts'

/**
 * The tyre marks module: the rubber a sliding tyre leaves on the ground — wheelspin, a locked wheel,
 * a slide, a drift — and the print a loaded tyre or track presses into soft ground (sand, snow,
 * grass, mud), laid by the world's vehicles as strips of nodes in one ring after each physics step
 * (`./layMarks.ts`) and drawn over the opaque surfaces before they are lit, by code fetched with the
 * first image that holds a mark. On unless a source switches it off, so a page that says nothing
 * sees its vehicles mark the ground. Off, it holds nothing: no node laid, no buffer, no program, no
 * code fetched; the marks laid are let go. It has no parts.
 */
export const MARKS_MODULE = defineModule({
  name: 'marks',
  summary:
    'The tyre marks: the rubber a sliding tyre leaves and the print a loaded one presses into soft ground, laid by the vehicles and drawn over the surfaces before they are lit, their code fetched with the first image that holds one.',
  enabledByDefault: true,
  requires: [],
  parts: [],
})
