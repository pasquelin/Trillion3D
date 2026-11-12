//! The humanoid (`body.rs`) as a glTF document and its binary: a skinned mesh node, the rig's
//! bones posed so their worlds stand where the humanoid's joints do, inverse bind matrices that
//! bind the mesh where it stands, and the tubes as rings of twelve vertices.
use super::body::{bones, segments, Bone, Rig, Tube};
use super::mesh::{floats, push, tube, Mesh};
use super::*;
use crate::compiler::source::node_transform::world_matrices;

/// The humanoid as a document: its glTF, its binary, each bone's node by key, and each tube's
/// bone — the one its vertices weigh on, the nearest bone the rig has — with its vertices.
pub(crate) struct Humanoid {
    pub gltf: Value,
    pub bin: Vec<u8>,
    pub nodes: BTreeMap<String, usize>,
    pub tubes: Vec<(String, Vec<[f64; 3]>)>,
}

type Quat = [f64; 4];

fn mul(a: Quat, b: Quat) -> Quat {
    [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}

fn conj(q: Quat) -> Quat {
    [-q[0], -q[1], -q[2], q[3]]
}

pub(super) fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

pub(super) fn rotate(q: Quat, v: [f64; 3]) -> [f64; 3] {
    let u = [q[0], q[1], q[2]];
    let t = cross(u, v).map(|e| 2.0 * e);
    let c = cross(u, t);
    std::array::from_fn(|e| v[e] + q[3] * t[e] + c[e])
}

/// The turn of `+x` onto the direction `to`.
fn arc_from_x(to: [f64; 3]) -> Quat {
    let n = (to[0] * to[0] + to[1] * to[1] + to[2] * to[2]).sqrt();
    let to = to.map(|e| e / n);
    if to[0] < -0.999_999 {
        return [0.0, 1.0, 0.0, 0.0];
    }
    let q = [0.0, -to[2], to[1], 1.0 + to[0]];
    let n = q.iter().map(|e| e * e).sum::<f64>().sqrt();
    q.map(|e| e / n)
}

/// The inverse of `m`, a turn and a uniform scale before a move.
fn inverse_similarity(m: &[f64; 16]) -> [f64; 16] {
    let s2 = m[0] * m[0] + m[1] * m[1] + m[2] * m[2];
    let mut inv = [0.0; 16];
    for r in 0..3 {
        for c in 0..3 {
            inv[4 * c + r] = m[4 * r + c] / s2;
        }
    }
    for r in 0..3 {
        inv[12 + r] = -(0..3).map(|c| inv[4 * c + r] * m[12 + c]).sum::<f64>();
    }
    inv[15] = 1.0;
    inv
}

/// The rig's bones and the nodes they make: each named bone a node after the mesh's (and the
/// armature's), its world turn (`+x` along it in the mannequin), and the bone each key's
/// vertices weigh on, the nearest named one at or above it.
struct Skeleton<'a> {
    bones: &'a [Bone],
    nodes: BTreeMap<String, usize>,
    turns: BTreeMap<String, Quat>,
}

impl Skeleton<'_> {
    fn bone(&self, key: &str) -> &Bone {
        self.bones.iter().find(|b| b.key == key).expect("a bone")
    }
    /// The nearest bone at or above `key` the rig names.
    fn owner(&self, key: &str) -> Option<String> {
        let mut at = key.to_string();
        while !self.nodes.contains_key(&at) {
            at = self.bones.iter().find(|b| b.key == at)?.parent.clone();
        }
        Some(at)
    }
}

/// The node of each bone `rig` names, and its pose: under the armature for Mixamo.
fn joints(rig: Rig, bones: &[Bone], first: usize) -> (Skeleton<'_>, Vec<Value>) {
    let named: Vec<(&Bone, String)> = (bones.iter().filter_map(|b| b.name(rig, 0).map(|_| b)))
        .enumerate()
        .map(|(rank, b)| (b, b.name(rig, rank).expect("named")))
        .collect();
    let nodes: BTreeMap<String, usize> = (named.iter().enumerate())
        .map(|(k, (b, _))| (b.key.clone(), first + k))
        .collect();
    let mut skeleton = Skeleton {
        bones,
        nodes,
        turns: BTreeMap::new(),
    };
    let scale = if rig == Rig::Mixamo { 0.01 } else { 1.0 };
    let mut written = Vec::new();
    for (bone, name) in &named {
        let child = bones.iter().find(|c| {
            c.parent == bone.key && c.at != bone.at && skeleton.nodes.contains_key(&c.key)
        });
        let turn = match (rig, child) {
            (Rig::Mannequin, Some(c)) => arc_from_x(std::array::from_fn(|e| c.at[e] - bone.at[e])),
            _ => [0.0, 0.0, 0.0, 1.0],
        };
        skeleton.turns.insert(bone.key.clone(), turn);
        let parent = skeleton.owner(&bone.parent).filter(|p| *p != bone.key);
        let (origin, parent_turn) = match &parent {
            Some(p) => (skeleton.bone(p).at, skeleton.turns[p]),
            None => ([0.0; 3], [0.0, 0.0, 0.0, 1.0]),
        };
        let offset = rotate(
            conj(parent_turn),
            std::array::from_fn(|e| bone.at[e] - origin[e]),
        );
        let children: Vec<usize> = (bones.iter())
            .filter(|c| {
                skeleton.nodes.contains_key(&c.key)
                    && skeleton.owner(&c.parent).as_deref() == Some(bone.key.as_str())
                    && c.key != bone.key
            })
            .map(|c| skeleton.nodes[&c.key])
            .collect();
        written.push(
            json!({"name": name, "translation": offset.map(|e| e / scale),
            "rotation": mul(conj(parent_turn), turn), "children": children}),
        );
    }
    (skeleton, written)
}

/// `bones` with each twist bone carrying its limb's next segment: the forearm under the upper
/// arm's twist bone, the calf under the thigh's.
fn chained(bones: &mut [Bone]) {
    for bone in bones.iter_mut() {
        if bone.key.starts_with("lowerarm") || bone.key.starts_with("calf") {
            bone.parent = bone
                .parent
                .replace("upperarm", "twistarm")
                .replace("thigh", "twistleg");
        }
    }
}

/// The humanoid as rig `rig` names and builds it.
pub(crate) fn humanoid(rig: Rig) -> Humanoid {
    humanoid_wearing(rig, &[])
}

/// The humanoid as rig `rig` names and builds it, wearing the tubes `worn` beside its own — a hat
/// weighing on its head, a staff on a hand —, each weighing on the bone its key names.
pub(super) fn humanoid_wearing(rig: Rig, worn: &[Tube]) -> Humanoid {
    let mut bones = bones();
    if rig == Rig::Numbered {
        chained(&mut bones);
    }
    let first = if rig == Rig::Mixamo { 2 } else { 1 };
    let (skeleton, joint_nodes) = joints(rig, &bones, first);
    let mut order: Vec<(usize, String)> = skeleton
        .nodes
        .iter()
        .map(|(k, &n)| (n, k.clone()))
        .collect();
    order.sort();
    let rank = |key: &str| order.iter().position(|(_, k)| k == key).expect("a joint");
    let (mut mesh, mut tubes) = (Mesh::default(), Vec::new());
    for (key, a, b, radii) in segments().into_iter().chain(worn.iter().cloned()) {
        let owner = skeleton.owner(&key).expect("an owner");
        let above = skeleton.owner(&skeleton.bone(&owner).parent);
        let (points, rings) = tube(a, b, radii);
        mesh.tube((&points, rings), rank(&owner), above.as_deref().map(rank));
        tubes.push((owner, points));
    }
    let tops: Vec<usize> = (bones.iter().filter(|b| skeleton.nodes.contains_key(&b.key)))
        .filter(|b| skeleton.owner(&b.parent).is_none())
        .map(|b| skeleton.nodes[&b.key])
        .collect();
    let mut nodes = vec![json!({"name": "Body", "mesh": 0, "skin": 0})];
    if rig == Rig::Mixamo {
        nodes.push(json!({"name": "Armature", "scale": [0.01, 0.01, 0.01], "children": tops}));
    }
    nodes.extend(joint_nodes);
    let scene: Vec<usize> = match rig {
        Rig::Mixamo => vec![0, 1],
        _ => std::iter::once(0).chain(tops).collect(),
    };
    let mut gltf = json!({"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": scene}],
        "nodes": nodes, "materials": [], "images": [], "accessors": [], "bufferViews": []});
    let mut bin = Vec::new();
    let primitive = mesh.write(&mut gltf, &mut bin);
    gltf["meshes"] = json!([{ "primitives": [primitive] }]);
    let worlds = world_matrices(&gltf).expect("worlds");
    let binds = (order.iter()).flat_map(|(node, _)| inverse_similarity(&worlds[*node]));
    let binds = push(
        &mut gltf,
        &mut bin,
        floats(binds),
        (5126, "MAT4", order.len()),
    );
    let skin_joints: Vec<usize> = order.iter().map(|(node, _)| *node).collect();
    gltf["skins"] = json!([{"joints": skin_joints, "inverseBindMatrices": binds}]);
    gltf["buffers"] = json!([{"uri": "mesh.bin", "byteLength": bin.len()}]);
    let nodes = skeleton.nodes.clone();
    Humanoid {
        gltf,
        bin,
        nodes,
        tubes,
    }
}
