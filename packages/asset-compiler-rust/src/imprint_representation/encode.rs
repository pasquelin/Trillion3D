//! `meshImprints.bin` and the manifest's `meshImprints` section.
//!
//! Little-endian: a head (`MESH_IMPRINTS_HEAD_BYTES`) — the magic, the version, the mesh count and the
//! imprint count —, a record per mesh (`MESH_IMPRINTS_MESH_BYTES`): its compiled mesh — or, the imprints of
//! an HLOD cell's actors, the cell —, its flags (`MESH_IMPRINTS_FLAG_TWO_SIDED`: mostly two-sided,
//! `MESH_IMPRINTS_FLAG_HLOD_CELL`: an HLOD cell's), the low and the high corner of the box the imprints
//! were fitted in, in metres (six `f32`; the world's space for an HLOD cell's), then the rank of
//! its first imprint and how many it has (two `u32`). After the records, the imprints of every mesh one
//! after the other (`MESH_IMPRINTS_IMPRINT_BYTES` each): the centre of the box in metres, its
//! half-extents in metres, its three axes (three `f32` each), and the direction it looks along
//! (`u32`, 0 to 5).
use super::abi::{
    MESH_IMPRINTS_FILE, MESH_IMPRINTS_FLAG_HLOD_CELL, MESH_IMPRINTS_FLAG_TWO_SIDED,
    MESH_IMPRINTS_HEAD_BYTES, MESH_IMPRINTS_IMPRINT_BYTES, MESH_IMPRINTS_MAGIC,
    MESH_IMPRINTS_MESH_BYTES, MESH_IMPRINTS_VERSION,
};
use super::build::MeshImprints;
use crate::distance_field::abi::DISTANCE_FIELD_UNITS_PER_METRE;
use crate::distance_field::Owner;
use crate::support::le::{f32_bytes, u32_bytes};
use serde_json::{json, Value};

/// A mesh's imprints and what they stand for.
pub(crate) struct PlacedImprints {
    pub owner: Owner,
    pub(super) imprints: MeshImprints,
}

impl PlacedImprints {
    /// The imprints of `owner`.
    pub(super) fn new(owner: Owner, imprints: MeshImprints) -> Self {
        Self { owner, imprints }
    }

    /// The bytes the imprints hold in memory.
    pub(crate) fn held_bytes(&self) -> usize {
        self.imprints.imprints.len() * size_of::<super::imprints::Imprint>()
    }

    /// The bytes of the imprints, their owner left out, every number as it is held (`memo::encode`):
    /// what the compile cache keeps of an HLOD cell's imprints (`hlod/chain/builds/stored.rs`).
    pub(crate) fn stored(&self) -> Vec<u8> {
        super::memo::encode(&self.imprints)
    }

    /// The imprints `bytes` hold (`stored`), standing for `owner`; none when they are not imprints.
    pub(crate) fn from_stored(owner: Owner, bytes: &[u8]) -> Option<Self> {
        super::memo::decode(bytes).map(|imprints| Self::new(owner, imprints))
    }
}

/// `values`, centimetres, as the `f32` metres of the file.
fn metres(values: impl IntoIterator<Item = f64>) -> Vec<f32> {
    let to_metres = |v: f64| (v / DISTANCE_FIELD_UNITS_PER_METRE) as f32;
    values.into_iter().map(to_metres).collect()
}

/// The record's first word and its flag bit.
fn word_and_flag(owner: Owner) -> (u32, u32) {
    match owner {
        Owner::Mesh(mesh) => (mesh, 0),
        Owner::HlodCell(cell) => (cell, MESH_IMPRINTS_FLAG_HLOD_CELL),
    }
}

/// The file holding `placed`.
pub(super) fn encode(placed: &[PlacedImprints]) -> Vec<u8> {
    let total: usize = placed.iter().map(|p| p.imprints.imprints.len()).sum();
    let records = MESH_IMPRINTS_HEAD_BYTES + placed.len() * MESH_IMPRINTS_MESH_BYTES;
    let mut head = u32_bytes(&[
        MESH_IMPRINTS_MAGIC,
        MESH_IMPRINTS_VERSION,
        placed.len() as u32,
        total as u32,
    ]);
    head.reserve(records - head.len());
    let mut table = Vec::with_capacity(total * MESH_IMPRINTS_IMPRINT_BYTES);
    for one in placed {
        let imprints = &one.imprints;
        let (word, owner_flag) = word_and_flag(one.owner);
        let sided = u32::from(imprints.mostly_two_sided) * MESH_IMPRINTS_FLAG_TWO_SIDED;
        let first = table.len() / MESH_IMPRINTS_IMPRINT_BYTES;
        head.extend(u32_bytes(&[word, sided | owner_flag]));
        head.extend(f32_bytes(&metres(
            imprints.low.into_iter().chain(imprints.high),
        )));
        head.extend(u32_bytes(&[first as u32, imprints.imprints.len() as u32]));
        for imprint in &imprints.imprints {
            let axes: Vec<f32> = imprint.axes.iter().flatten().map(|&c| c as f32).collect();
            table.extend(f32_bytes(&metres(
                imprint.origin.into_iter().chain(imprint.extent),
            )));
            table.extend(f32_bytes(&axes));
            table.extend(u32_bytes(&[imprint.direction as u32]));
        }
    }
    debug_assert_eq!(head.len(), records);
    head.extend(table);
    head
}

/// The manifest's `meshImprints` section: the file's layout and totals, and every mesh's imprints.
pub(super) fn report(placed: &[PlacedImprints], bytes: usize) -> Value {
    let mesh = |one: &PlacedImprints| {
        let (word, _) = word_and_flag(one.owner);
        let mut entry = json!({"mesh": word, "twoSided": one.imprints.mostly_two_sided,
            "imprints": one.imprints.imprints.len()});
        // The imprints of an HLOD cell's actors name their cell (`mesh`) and say so.
        if matches!(one.owner, Owner::HlodCell(_)) {
            entry["hlodCell"] = json!(true);
        }
        entry
    };
    let imprints: usize = placed.iter().map(|p| p.imprints.imprints.len()).sum();
    json!({"version": MESH_IMPRINTS_VERSION, "file": MESH_IMPRINTS_FILE, "bytes": bytes,
        "headBytes": MESH_IMPRINTS_HEAD_BYTES, "meshBytes": MESH_IMPRINTS_MESH_BYTES,
        "imprintBytes": MESH_IMPRINTS_IMPRINT_BYTES, "imprints": imprints,
        "meshes": placed.iter().map(mesh).collect::<Vec<_>>()})
}
