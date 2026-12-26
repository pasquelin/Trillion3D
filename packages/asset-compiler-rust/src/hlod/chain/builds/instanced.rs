//! The objects standing as themselves in an HLOD actor — every object a cell of an instanced
//! layer's builder takes (an instanced layer's own HLOD 0 is its source meshes, the placed
//! objects' pages, with no actor of its own), one keeping its cluster DAG (`disallowClusterDag`
//! makes it a merged layer, which builds the fallback of each object, `options/layer.rs`), those
//! marked `hlodInstance` in any other layer's (`HLOD_INSTANCE_MARK`), every object that moves
//! (`Instance::follow`) —: nothing is built of them. The actor names each one's source mesh and
//! world matrix (`ActorRow`) — a moving one's core node and its pose there, as its cell row hangs —,
//! a row the runtime places on that mesh's rows as a cell file's node, its own pages instanced, and
//! draws while its cell draws the actor. Each cell's rows are one
//! bundle of the binary its cell holds with its actor's root pages (`row_bytes`): they stream with
//! the actor, never whole.
use super::*;
use crate::compiler::source::node_transform::Mat4;
use crate::hlod::chain::records::{index, nullable};
use crate::HlodBuilder;

/// One object standing as itself in an actor: its mesh, by its published rank, and its world
/// matrix — an instanced skinned object's its skin frame's, with the item of the animation banks
/// it plays (`track`); one that moves, the core node it hangs under (`parent`) and its matrix there,
/// and whether that node's host mesh is its animation source (`source`), as its cell row says.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct ActorRow {
    pub mesh: u64,
    pub matrix: Mat4,
    pub track: Option<usize>,
    pub parent: Option<usize>,
    pub source: bool,
}

/// Each HLOD cell's rows, by its rank in the chain: none for a cell whose actor builds every
/// object.
pub(crate) type ActorRows = Vec<Vec<ActorRow>>;

/// A cell's objects `members` as its layer's `builder` takes them — every one but those that stand
/// as themselves in every actor their chain builds (`Instance::instanced`); none of an instanced
/// layer's, each standing as itself — and those, apart.
pub(super) fn split(
    instances: &[Instance],
    members: &[usize],
    builder: HlodBuilder,
) -> (Vec<usize>, Vec<usize>) {
    if builder == HlodBuilder::Instanced {
        return (Vec::new(), members.to_vec());
    }
    members
        .iter()
        .copied()
        .partition(|&i| !instances[i].instanced)
}

/// The rows of the objects `standing` of `instances`: one per object — its primitives share it —,
/// in the order of their nodes. Each stands on its fallback mesh where it has one when the actor's
/// layer disallows the cluster DAG (`fallback`), on its source mesh otherwise; one that moves hangs
/// where its cell row does (`Follow`), under the scene root at its world matrix any other.
pub(super) fn actor_rows(
    instances: &[Instance],
    standing: &[usize],
    fallback: bool,
) -> Vec<ActorRow> {
    let by_node: BTreeMap<usize, ActorRow> = (standing.iter())
        .map(|&i| {
            let Instance {
                node,
                mesh,
                matrix,
                track,
                fallback: on,
                follow,
                ..
            } = instances[i];
            let mesh = on.filter(|_| fallback).unwrap_or(mesh);
            let row = match follow {
                Some(f) => ActorRow {
                    mesh,
                    matrix: f.local,
                    track: f.track,
                    parent: f.parent,
                    source: f.source,
                },
                None => ActorRow {
                    mesh,
                    matrix,
                    track,
                    parent: None,
                    source: false,
                },
            };
            (node, row)
        })
        .collect();
    by_node.into_values().collect()
}

/// Bytes a row takes in its cell's rows bundle (`row_bytes`), little-endian: its mesh's published
/// rank, the item of the animation banks it plays and the core node it hangs under (`u32::MAX` for
/// none: the scene root, its matrix its world), and its flags (bit 0: that node's host mesh is its
/// animation source), as `u32`s, then its matrix as sixteen `f64`.
pub(crate) const ROW_BYTES: usize = 4 * 4 + 16 * 8;
/// A row's flag: the node it hangs under is its animation source (`ActorRow::source`).
const ROW_SOURCE: u32 = 1;

/// The bytes of a cell's `rows`, its rows bundle, none for none: they lie in its head, between its
/// records and its root bundles, so an actor's instances stream with it, as its pages do.
pub(in crate::hlod::chain) fn row_bytes(rows: &[ActorRow]) -> Result<Vec<u8>> {
    let mut bytes = Vec::with_capacity(ROW_BYTES * rows.len());
    for row in rows {
        let flags = if row.source { ROW_SOURCE } else { 0 };
        let words = [
            index(row.mesh as usize)?,
            nullable(row.track)?,
            nullable(row.parent)?,
            flags,
        ];
        for word in words {
            bytes.extend_from_slice(&word.to_le_bytes());
        }
        for value in row.matrix {
            bytes.extend_from_slice(&value.to_le_bytes());
        }
    }
    Ok(bytes)
}
