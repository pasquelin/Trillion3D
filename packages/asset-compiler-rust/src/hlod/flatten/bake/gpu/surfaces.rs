//! The sources' surfaces as the compute passes read them (`shade.wgsl`'s `surface_of`): one record
//! per surface (`layout::SURFACE_RECORDS`), its maps naming the chains they read by rank in the
//! bake's list, each chain once however many surfaces read it, how its samplers wrap them,
//! whether it draws both faces and the graph it is drawn by (`graph.wgsl`): its entry, then the
//! records of its values and of its texture slots, laid after every surface's own; such a
//! surface cut as its graph cuts it (`GraphSurface::cut`), never as its glTF material.
use super::super::sources::{GraphSurface, Sources};
use super::layout::{GRAPH_SLOT_RECORDS, READ_SLOT_COUNT, SURFACES, SURFACE_RECORDS};
use crate::hlod::flatten::gpu::layout::NONE;
use crate::hlod::flatten::gpu::pack::float;
use crate::texture::cut::Cut;
use crate::trace::surface::material::{
    Surface, Texels, ANISOTROPY_SLOT, EMISSION_SLOT, METAL_ROUGH_SLOT, NORMAL_SLOT, OCCLUSION_SLOT,
    SPECULAR_SLOT,
};
use std::collections::btree_map::{BTreeMap, Entry};
use std::sync::Arc;

// A graph's slot is the two records `pack_graph` writes.
const _: () = assert!(GRAPH_SLOT_RECORDS == 2);

/// The texture slots the passes read, in the order of a surface's maps and transform rows: base
/// colour, metal-roughness, normal map, emission, specular, occlusion, anisotropy
/// (`material::SLOTS` ranks).
const READ_SLOTS: [usize; READ_SLOT_COUNT] = [
    0,
    METAL_ROUGH_SLOT,
    NORMAL_SLOT,
    EMISSION_SLOT,
    SPECULAR_SLOT,
    OCCLUSION_SLOT,
    ANISOTROPY_SLOT,
];

/// One surface's records but its last, its graph's (`layout::SURFACE_GRAPH`), its maps named by
/// `chain` and wrapped as `wraps` holds them (`sources::wraps_word`, in `READ_SLOTS` order),
/// drawing both faces when `double_sided`: its factor; its roughness, metallic, normal scale and
/// transmission; its cut, `cut`; its first three slots' sets and the wraps; its first three maps and
/// whether it draws both faces; two transform rows per slot read; its emission and specular
/// input; its emission and specular maps and their sets; its occlusion and anisotropy maps —
/// those `read` names; the others none — and their sets; its occlusion's strength, its
/// anisotropy's strength and rotation.
fn pack_surface(
    out: &mut Vec<u32>,
    (surface, cut, wraps, double_sided): (&Surface, Option<Cut>, u32, bool),
    read: (bool, bool),
    chain: &mut dyn FnMut(&Arc<Texels>) -> u32,
) {
    out.extend(surface.factor.map(float));
    let [rough, metal] = surface.rough_metal;
    out.extend([rough, metal, surface.normal_scale, surface.transmission].map(float));
    let (cutoff, factor, cuts) = match cut {
        Some((cutoff, factor)) => (f64::from(cutoff), f64::from(factor), 1.0),
        None => (0.0, 0.0, 0.0),
    };
    let blend = if surface.blend { 1.0 } else { 0.0 };
    out.extend([cutoff, factor, cuts, blend].map(float));
    let sets = READ_SLOTS.map(|slot| surface.sets[slot].min(1) as u32);
    out.extend([sets[0], sets[1], sets[2], wraps]);
    for map in [&surface.colour, &surface.metal_rough, &surface.normal_map] {
        out.push(map.as_ref().map_or(NONE, &mut *chain));
    }
    out.push(u32::from(double_sided));
    for slot in READ_SLOTS {
        let [a, b, c, d, e, f] = surface.transforms[slot];
        out.extend([a, b, c, 0.0].map(float));
        out.extend([d, e, f, 0.0].map(float));
    }
    let [red, green, blue] = surface.emission;
    out.extend([red, green, blue, surface.specular].map(float));
    for map in [&surface.emission_map, &surface.specular_map] {
        out.push(map.as_ref().map_or(NONE, &mut *chain));
    }
    out.extend([sets[3], sets[4]]);
    let beyond = [
        (&surface.occlusion, read.0),
        (&surface.anisotropy_map, read.1),
    ];
    for (map, wanted) in beyond {
        out.push(match map {
            Some(map) if wanted => chain(map),
            _ => NONE,
        });
    }
    out.extend([sets[5], sets[6]]);
    let strengths = [
        surface.occlusion_strength,
        surface.anisotropy,
        surface.anisotropy_rotation,
        0.0,
    ];
    out.extend(strengths.map(float));
}

/// The graph `graph` of the surface whose graph record is `out`'s word `at`, its values' words and
/// its texture slots appended to `out` — per slot `GRAPH_SLOT_RECORDS` records: its chain named by
/// `chain`, `NONE` for none, its wraps and its UV transform's six floats —, and the record naming
/// them: its entry, its values' and its slots' first records in the materials (`SURFACES` on, as
/// the surfaces lie after the head and the tables).
fn pack_graph(
    out: &mut Vec<u32>,
    (at, graph): (usize, &GraphSurface),
    chain: &mut dyn FnMut(&Arc<Texels>) -> u32,
) {
    let record = |out: &Vec<u32>| (SURFACES + out.len() / 4) as u32;
    let values = record(out);
    out.extend(&graph.values);
    out.resize(out.len().next_multiple_of(4), 0);
    let slots = record(out);
    for slot in &graph.slots {
        let [a, b, c, d, e, f] = slot.transform.map(f32::to_bits);
        out.extend([
            slot.texels.as_ref().map_or(NONE, &mut *chain),
            slot.wraps,
            a,
            b,
        ]);
        out.extend([c, d, e, f]);
    }
    out[at..at + 4].copy_from_slice(&[graph.entry, values, slots, 0]);
}

/// The records of `sources`' surfaces, in their ranks, then their graphs' (`pack_graph`) where the
/// program reads `graphs` — each surface a graph draws cut as the graph cuts it —, and the chains
/// their maps and graphs name, each once, in the order they first name them. A shell reads no
/// occlusion nor anisotropy map: `read` names which of the two a merged atlas bakes.
pub(super) fn pack_surfaces(
    sources: &Sources,
    read: (bool, bool),
    graphs: bool,
) -> (Vec<u32>, Vec<Arc<Texels>>) {
    let mut rank: BTreeMap<usize, u32> = BTreeMap::new();
    let mut chains = Vec::new();
    let mut chain = |texels: &Arc<Texels>| match rank.entry(Arc::as_ptr(texels) as usize) {
        Entry::Occupied(at) => *at.get(),
        Entry::Vacant(at) => {
            chains.push(texels.clone());
            *at.insert(chains.len() as u32 - 1)
        }
    };
    let surfaces = &sources.mesh.surfaces;
    let mut out = Vec::with_capacity(surfaces.len() * SURFACE_RECORDS * 4);
    let worn = (sources.graphs.iter()).map(|graph| graph.as_deref().filter(|_| graphs));
    let named = (surfaces.iter())
        .zip(&sources.wraps)
        .zip(&sources.double_sided)
        .zip(worn.clone());
    let mut records = Vec::with_capacity(surfaces.len());
    for (((surface, &wraps), &both), graph) in named {
        let cut = graph.map_or(surface.cut, |graph| graph.cut);
        pack_surface(&mut out, (surface, cut, wraps, both), read, &mut chain);
        records.push(out.len());
        // The graph record, its entry zero for a surface drawn as its material holds it.
        out.extend([0; 4]);
    }
    for (at, graph) in records.into_iter().zip(worn) {
        if let Some(graph) = graph {
            pack_graph(&mut out, (at, graph), &mut chain);
        }
    }
    (out, chains)
}
