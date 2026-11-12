//! The small figures the rule of a joint at rest is read on (`rest.rs`, and the turn and the skin
//! with no binds of `tests.rs`): two joints, a root and a tip, a chain of nodes from one to the
//! other, the binds an exporter writes for joints bound where they stand, and a body of one
//! vertex.
use super::*;
use crate::compiler::source::node_transform::Mat4;

/// The vertex of a figure's body.
pub(super) const VERTEX: [f32; 3] = [1.0, 2.0, 3.0];
/// A figure's root, by its node rank: the node after the body's.
pub(super) const ROOT: usize = 1;

/// A figure of one vertex, `VERTEX`, skinned by two joints: its root, standing at `at` scaled by
/// `scale`, and its tip, node `depth` — `depth` nodes from the root down to it, both counted, each
/// node under the root moved by `step` from its parent. The vertex weighs `weights` on the root
/// and the tip. With `binds` the skin binds each joint where it stands (`bound`), else it names
/// no bind.
#[derive(Clone, Copy)]
pub(super) struct Figure {
    pub at: [f64; 3],
    pub scale: f64,
    pub depth: usize,
    pub step: [f64; 3],
    pub weights: [f32; 2],
    pub binds: bool,
}

/// A figure 1.75 m tall standing at the origin, its vertex wholly on its root.
pub(super) const HUMAN: Figure = Figure {
    at: [0.0; 3],
    scale: 1.0,
    depth: 2,
    step: [0.0, 1.75, 0.0],
    weights: [1.0, 0.0],
    binds: true,
};

/// The inverse of `world` — a uniform scale, then a move — rounded to `f32`: the bind an exporter
/// stores for a joint bound where it stands.
fn bound(world: &Mat4) -> [f32; 16] {
    let scale = world[0];
    let inverse: Mat4 = std::array::from_fn(|e| match e {
        0 | 5 | 10 => 1.0 / scale,
        12..=14 => -world[e] / scale,
        15 => 1.0,
        _ => 0.0,
    });
    inverse.map(|e| e as f32)
}

impl Figure {
    /// The figure as a document and its binary: the body's node first, then the root's, each node
    /// under it after its parent's, the tip last.
    pub(super) fn build(self) -> (Value, Vec<u8>) {
        let floats =
            |values: &[f32]| -> Vec<u8> { values.iter().flat_map(|v| v.to_le_bytes()).collect() };
        let link = |k: usize| json!({"translation": self.step, "children": [k + 1]});
        let mut nodes = vec![json!({"name": "Body", "mesh": 0, "skin": 0})];
        nodes.extend((ROOT..self.depth).map(link));
        nodes.push(json!({"name": "Tip", "translation": self.step}));
        let scale = [self.scale; 3];
        nodes[ROOT]["name"] = json!("Root");
        nodes[ROOT]["translation"] = json!(self.at);
        nodes[ROOT]["scale"] = json!(scale);
        let joints = [ROOT, self.depth];
        let world = world_matrices(&json!({ "nodes": nodes })).expect("worlds");
        let binds: Vec<f32> = (joints.iter())
            .flat_map(|&joint| bound(&world[joint]))
            .collect();
        let weights = [self.weights[0], self.weights[1], 0.0, 0.0];
        // Its position, its joints (four `u16`: the root, the tip, none, none), its weights and
        // its binds, each a view of its own.
        let mut parts = vec![
            (floats(&VERTEX), 5126, "VEC3", 1),
            (vec![0, 0, 1, 0, 0, 0, 0, 0], 5123, "VEC4", 1),
            (floats(&weights), 5126, "VEC4", 1),
        ];
        let mut skin = json!({ "joints": joints });
        if self.binds {
            skin["inverseBindMatrices"] = json!(parts.len());
            parts.push((floats(&binds), 5126, "MAT4", 2));
        }
        let (mut bin, mut views, mut accessors) = (Vec::new(), Vec::new(), Vec::new());
        for (view, (bytes, component, kind, count)) in parts.into_iter().enumerate() {
            views.push(json!({"buffer": 0, "byteOffset": bin.len(), "byteLength": bytes.len()}));
            accessors.push(json!({
                "bufferView": view, "componentType": component, "type": kind, "count": count
            }));
            bin.extend(bytes);
        }
        let attributes = json!({"POSITION": 0, "JOINTS_0": 1, "WEIGHTS_0": 2});
        let gltf = json!({
            "nodes": nodes,
            "meshes": [{"primitives": [{"attributes": attributes}]}],
            "skins": [skin],
            "accessors": accessors,
            "bufferViews": views,
        });
        (gltf, bin)
    }
}
