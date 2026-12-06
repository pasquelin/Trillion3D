import { PANEL_SYSTEMS } from './systems.ts'

/** The system `id` of the panel's table, for a test that names one. */
export const systemNamed = (id: string) => PANEL_SYSTEMS.find((system) => system.id === id)!
