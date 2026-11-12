//! The skin the fit reads (`skinned.rs`, `skeleton.rs`, `frames.rs`), on the humanoid of the scene
//! tests: a crowd's skin read once, its other skeletons left unread, no node off the skeleton
//! composed, nothing walked for a model with no skin published, a joint bound where it stands
//! skinning the file's own vertices, one posed a little off its bind keeping its offset, a real
//! turn kept with every joint at the origin, and a skin with no inverse binds skinned by its
//! joints' worlds to the bit. The bound a joint at rest is held to: `rest.rs`, on the small
//! figures of `figure.rs`.
//! And the bones and the parts the fit's other tests build their bodies of (`bone`, `part`).
use super::names::Role;
use super::select::Part;
use super::skinned::{read, Bone};
use super::*;
use crate::compiler::source::node_transform::world_matrices;
use crate::tests::scene::ragdoll::body::Rig;
use crate::tests::scene::ragdoll::build::{humanoid, Humanoid};
use figure::{Figure, HUMAN, ROOT, VERTEX};
use trillion3d_math::matrix::transform_point;
use trillion3d_math::vector::vecn::{length, sub};

mod figure;
mod rest;

/// The bone of rank `node` named `name` under `parent`, its origin `origin`, its axes the model's,
/// holding `points`.
pub(super) fn bone(
    (node, name): (usize, &str),
    (parent, origin): (Option<usize>, [f64; 3]),
    points: Vec<[f64; 3]>,
) -> Bone {
    Bone {
        node,
        name: name.to_string(),
        parent,
        origin,
        axes: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        points,
    }
}

/// The part of bone `bone` under part `parent`, holding `points` about `mean`: of no role nor
/// side yet, never forced.
pub(super) fn part(
    (bone, parent): (usize, Option<usize>),
    (points, mean): (Vec<[f64; 3]>, [f64; 3]),
) -> Part {
    Part {
        bone,
        parent,
        points,
        mean,
        forced: false,
        role: Role::Other,
        side: 0,
    }
}

/// The skin of `gltf` over `bin` as the fit reads it, its mesh 0 published, each vertex counted
/// for its dominant joint.
fn read_skin(gltf: &Value, bin: &[u8]) -> Result<Vec<Bone>> {
    let world = world_matrices(gltf).expect("worlds");
    let published = BTreeMap::from([(0, 0)]);
    read((gltf, bin), (&published, &world), false)
}

/// The bones the skin of `gltf` over `bin` gives the fit (`read_skin`).
fn bones(gltf: &Value, bin: &[u8]) -> Vec<Bone> {
    read_skin(gltf, bin).expect("a skin")
}

/// The vertices `bones` hold, all together.
fn held(bones: &[Bone]) -> usize {
    bones.iter().map(|bone| bone.points.len()).sum()
}

/// The vertices of `body`'s mesh.
fn vertices(body: &Humanoid) -> usize {
    body.tubes.iter().map(|(_, points)| points.len()).sum()
}

/// How far each vertex the bone of `key` holds, `bones` read from `body`, lies from where its file
/// has it.
fn drifts(body: &Humanoid, bones: &[Bone], key: &str) -> Vec<f64> {
    let bone = (bones.iter())
        .find(|bone| bone.node == body.nodes[key])
        .expect(key);
    let file: Vec<[f64; 3]> = (body.tubes.iter())
        .filter(|(owner, _)| owner == key)
        .flat_map(|(_, points)| points.iter().map(|p| p.map(|e| f64::from(e as f32))))
        .collect();
    assert_eq!(bone.points.len(), file.len(), "{key}");
    (bone.points.iter().zip(&file))
        .map(|(&skinned, &stored)| length(sub(skinned, stored)))
        .collect()
}

/// `body`'s node transforms rounded to `f32`, as an exporter writes them, the binds it took from
/// the unrounded ones kept.
fn rounded(body: &mut Humanoid) {
    for node in body.gltf["nodes"].as_array_mut().expect("nodes") {
        for key in ["translation", "rotation", "scale"] {
            if let Some(numbers) = node.get_mut(key) {
                let stored: Vec<f64> = (numbers.as_array().expect(key).iter())
                    .map(|n| f64::from(n.as_f64().expect("a number") as f32))
                    .collect();
                *numbers = json!(stored);
            }
        }
    }
}

/// `ranks`, each node rank moved by `by`.
fn moved(ranks: &Value, by: usize) -> Value {
    let moved: Vec<usize> = (ranks.as_array().expect("ranks").iter())
        .map(|rank| rank.as_u64().expect("a rank") as usize + by)
        .collect();
    json!(moved)
}

/// `body`'s nodes copied `copies` times after its own, each copy's skinned node bent by a skin of
/// its own over the copy's joints: a crowd each copy of which has its skeleton.
fn troupe(body: &mut Humanoid, copies: usize) {
    let nodes = body.gltf["nodes"].as_array().expect("nodes").clone();
    let skin = body.gltf["skins"][0].clone();
    for copy in 1..=copies {
        let by = copy * nodes.len();
        let placed = body.gltf["nodes"].as_array_mut().expect("nodes");
        for node in &nodes {
            let mut node = node.clone();
            if let Some(children) = node.get("children") {
                node["children"] = moved(children, by);
            }
            if node.get("skin").is_some() {
                node["skin"] = json!(copy);
            }
            placed.push(node);
        }
        let mut own = skin.clone();
        own["joints"] = moved(&skin["joints"], by);
        let skins = body.gltf["skins"].as_array_mut().expect("skins");
        skins.push(own);
    }
}

#[test]
fn a_crowd_of_one_skinned_mesh_reads_its_vertices_once() {
    let mut body = humanoid(Rig::Mannequin);
    let once = vertices(&body);
    assert_eq!(held(&bones(&body.gltf, &body.bin)), once, "one node");
    // A thousand nodes placing the mesh by its one skin.
    let nodes = body.gltf["nodes"].as_array_mut().expect("nodes");
    nodes.extend((0..999).map(|_| json!({"mesh": 0, "skin": 0})));
    assert_eq!(
        held(&bones(&body.gltf, &body.bin)),
        once,
        "a thousand nodes, one skin"
    );
}

#[test]
fn a_crowd_of_skeletons_reads_the_first_alone() {
    let mut body = humanoid(Rig::Namespaced);
    let own = body.gltf["nodes"].as_array().expect("nodes").len();
    troupe(&mut body, 3);
    let bones = bones(&body.gltf, &body.bin);
    assert_eq!(held(&bones), vertices(&body), "one skeleton's vertices");
    assert!(
        bones.iter().all(|bone| bone.node < own),
        "the first skeleton, holding as many as the others"
    );
}

#[test]
fn a_node_off_the_skeleton_is_never_composed() {
    // A prop beside the body whose transform does not read: the frames read the skeleton's nodes
    // and those above them alone, and the skin reads as without it.
    let mut body = humanoid(Rig::Mannequin);
    let world = world_matrices(&body.gltf).expect("worlds");
    let nodes = body.gltf["nodes"].as_array_mut().expect("nodes");
    nodes.push(json!({"name": "Prop", "translation": "beside"}));
    let published = BTreeMap::from([(0, 0)]);
    let bones = read((&body.gltf, &body.bin), (&published, &world), false);
    assert_eq!(held(&bones.expect("a skin")), vertices(&body));
}

#[test]
fn a_model_with_no_skinned_mesh_published_is_answered_before_its_hierarchy_is_walked() {
    // A hierarchy naming a node it does not hold: nothing skinned published, nothing walks it.
    let g = json!({"nodes": [{"mesh": 0, "children": [7]}], "meshes": [{"primitives": []}]});
    let published = BTreeMap::from([(0, 0)]);
    let bones = read((&g, &[]), (&published, &[]), false).expect("no walk");
    assert!(bones.is_empty());
}

#[test]
fn a_joint_bound_where_it_stands_skins_its_vertices_where_the_file_has_them() {
    // Its transforms rounded to `f32` after its binds were taken, as an exporter writes both: a
    // quarter turn's quaternion rounded leaves 3e-8 where the turn has a zero, and the armature's
    // scale of 0.01 has no exact `f32`. Only the weights brought to a sum of one round a vertex.
    for rig in [Rig::Mannequin, Rig::Namespaced] {
        let mut body = humanoid(rig);
        rounded(&mut body);
        let bones = bones(&body.gltf, &body.bin);
        for key in body.nodes.keys() {
            let most = drifts(&body, &bones, key).into_iter().fold(0.0, f64::max);
            assert!(most <= 1e-12, "{rig:?} {key}: {most} m");
        }
    }
}

#[test]
fn a_joint_posed_a_tenth_of_a_millimetre_off_its_bind_keeps_its_offset() {
    // The head moved 0.1 mm after its bind was taken, three times the 30 µm the rounding of its
    // eight nodes and its bind may move a point of a figure reaching 1.72 m.
    const OFFSET: f64 = 1e-4;
    let mut body = humanoid(Rig::Mannequin);
    let x = &mut body.gltf["nodes"][body.nodes["head"]]["translation"][0];
    *x = json!(x.as_f64().expect("x") + OFFSET);
    let head = drifts(&body, &bones(&body.gltf, &body.bin), "head");
    let least = head.into_iter().fold(f64::INFINITY, f64::min);
    // Its first ring weighs 0.6 on it, its other vertices all.
    assert!(least > OFFSET / 2.0, "{least} m");
}

#[test]
fn a_skin_whose_joints_all_stand_at_the_origin_keeps_a_real_turn() {
    // Both joints at the origin at rest and at bind: no reach to measure a point's move by. The
    // root turned a quarter turn about +Z off its bind is no rounding: its vertex turns with it.
    let half = std::f64::consts::FRAC_1_SQRT_2;
    let (mut gltf, bin) = Figure {
        step: [0.0; 3],
        ..HUMAN
    }
    .build();
    gltf["nodes"][ROOT]["rotation"] = json!([0.0, 0.0, half, half]);
    // The root, parents first.
    let turned = bones(&gltf, &bin)[0].points[0];
    let off = length(sub(turned, [-2.0, 1.0, 3.0]));
    assert!(off < 1e-12, "{turned:?}");
}

#[test]
fn a_skin_with_no_inverse_binds_is_skinned_by_its_joints_worlds_to_the_bit() {
    // No bind stored, none its rest could be rounded apart from: the root, turned two
    // nanoradians off the identity at the origin — less than a bind's rounding could make —,
    // still skins its vertex by its world as the file composes it.
    let (mut gltf, bin) = Figure {
        binds: false,
        ..HUMAN
    }
    .build();
    gltf["nodes"][ROOT]["rotation"] = json!([0.0, 0.0, 1e-9, 1.0]);
    let world = world_matrices(&gltf).expect("worlds");
    let want = transform_point(&world[ROOT], VERTEX.map(f64::from));
    let got = bones(&gltf, &bin)[0].points[0];
    assert_eq!(
        got.map(f64::to_bits),
        want.map(f64::to_bits),
        "{got:?}, {want:?}"
    );
}
