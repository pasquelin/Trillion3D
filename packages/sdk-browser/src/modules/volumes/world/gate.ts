/**
 * THE VOLUMES MODULE'S WORD ON A WORLD'S HETEROGENEOUS VOLUMES, one for the world's life, held with
 * what the world holds for its sessions and handed by reference to every session it opens
 * (`EngineContext.volumesGate`), so each reads it live. `drawn`: whether the module lets a session
 * draw the volumes its store declares — written in place by the module's life
 * (`createVolumesLife`), on before it. Off, a session draws none, asks none of their code, reads
 * none of their file and holds nothing of them; the volumes stay declared in its store.
 */
export interface VolumesGate {
  drawn: boolean
}

/** A world's gate (`VolumesGate`), its volumes drawn: the module's life turns it. */
export const createVolumesGate = (): VolumesGate => ({ drawn: true })
