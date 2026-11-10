//! The ragdoll a compile fits to a skinned model (`compiler/tables/ragdoll.rs`), proven on a
//! humanoid this test skins (`ragdoll/body.rs`) under Mixamo's names, Unreal's mannequin's and
//! names that say nothing: its parts and their roles and sides, capsules that hold their vertices,
//! parents before children, the limits of the role table, a human's mass, and none for a model
//! with no skin.
use super::*;
use crate::compiler::args::RagdollSettings;
use crate::compiler::source::node_transform::{world_matrices, Mat4};
use crate::compiler::source::nodes::node_parents;
use crate::compiler::tables::ragdoll::ragdoll_table;
use body::Rig;
use build::{humanoid, Humanoid};

pub(crate) mod body;
pub(crate) mod build;
mod collision;
mod compiled;
mod fit;
mod fitted;
mod mesh;
mod root;
mod settings;

const RIGS: [Rig; 3] = [Rig::Mixamo, Rig::Mannequin, Plain];
use Rig::Plain;

/// Each node's world at rest in `body`.
fn worlds(body: &Humanoid) -> Vec<Mat4> {
    world_matrices(&body.gltf).expect("worlds")
}

/// The ragdoll of `body` with `settings`, its mesh published, as the tables write it; `null` for
/// none.
fn ragdoll_of(body: &Humanoid, settings: &RagdollSettings) -> Value {
    let (published, world) = (BTreeMap::from([(0, 0)]), worlds(body));
    let placed = (&published, world.as_slice());
    ragdoll_table((&body.gltf, &body.bin), placed, Some(settings)).expect("a ragdoll")
}

/// The parts of `body`'s ragdoll with the default settings, each with its bone's key.
fn parts(body: &Humanoid) -> Vec<(String, Value)> {
    parts_with(body, &RagdollSettings::default())
}

/// The parts of `body`'s ragdoll with `settings`, each with its bone's key.
fn parts_with(body: &Humanoid, settings: &RagdollSettings) -> Vec<(String, Value)> {
    let ragdoll = ragdoll_of(body, settings);
    let parts = ragdoll["parts"].as_array().expect("parts").clone();
    let key = |node: u64| {
        (body.nodes.iter())
            .find(|(_, &n)| n as u64 == node)
            .expect("a bone")
            .0
            .clone()
    };
    parts
        .into_iter()
        .map(|p| (key(p["bone"].as_u64().expect("bone")), p))
        .collect()
}

fn numbers<const N: usize>(value: &Value) -> [f64; N] {
    std::array::from_fn(|e| value[e].as_f64().expect("a number"))
}

/// The role and side each key's part should have, whatever the rig.
const BODY: [(&str, &str, i64); 17] = [
    ("pelvis", "pelvis", 0),
    ("spine3", "chest", 0),
    ("neck", "neck", 0),
    ("head", "head", 0),
    ("upperarm_l", "upperArm", -1),
    ("upperarm_r", "upperArm", 1),
    ("lowerarm_l", "lowerArm", -1),
    ("lowerarm_r", "lowerArm", 1),
    ("hand_l", "hand", -1),
    ("hand_r", "hand", 1),
    ("thigh_l", "thigh", -1),
    ("thigh_r", "thigh", 1),
    ("calf_l", "calf", -1),
    ("calf_r", "calf", 1),
    ("foot_l", "foot", -1),
    ("foot_r", "foot", 1),
    ("spine1", "spine", 0),
];

#[test]
fn a_humanoid_gets_its_pelvis_spine_head_arms_and_legs_sided_whatever_its_rig() {
    for rig in RIGS {
        let parts = parts(&humanoid(rig));
        assert!(
            (12..=20).contains(&parts.len()),
            "{rig:?}: {} parts",
            parts.len()
        );
        for (key, role, side) in BODY {
            let (_, part) = (parts.iter().find(|(k, _)| k == key))
                .unwrap_or_else(|| panic!("{rig:?}: no part on {key}"));
            assert_eq!(
                (part["role"].as_str(), part["side"].as_i64()),
                (Some(role), Some(side)),
                "{rig:?} {key}"
            );
        }
        // Fingers, toes, eyes, twist and IK bones give their vertices away; a clavicle too where
        // name says so, else it is the first part of an arm, `other`.
        for (key, part) in &parts {
            let named = BODY.iter().any(|(k, _, _)| k == key) || key == "spine2";
            let clavicle = rig == Plain && key.starts_with("clavicle") && part["role"] == "other";
            assert!(named || clavicle, "{rig:?}: a part on {key}");
        }
    }
}

#[test]
fn parents_come_before_their_children_and_stand_above_them() {
    for rig in RIGS {
        let body = humanoid(rig);
        let parents = node_parents(body.gltf["nodes"].as_array().expect("nodes")).expect("parents");
        let parts = parts(&body);
        assert_eq!(parts[0].1["parent"], json!(-1), "{rig:?}: the root first");
        for (k, (key, part)) in parts.iter().enumerate().skip(1) {
            let parent = part["parent"].as_u64().expect("a parent") as usize;
            assert!(parent < k, "{rig:?}: {key} before its parent");
            let above = parts[parent].1["bone"].as_u64().expect("bone") as usize;
            let mut at = Some(part["bone"].as_u64().expect("bone") as usize);
            while at.is_some_and(|n| n != above) {
                at = parents[at.expect("a node")];
            }
            assert_eq!(
                at,
                Some(above),
                "{rig:?}: {key} under its parent part's bone"
            );
        }
    }
}

#[test]
fn a_model_with_no_skin_or_no_body_or_asking_none_has_no_ragdoll() {
    let mut body = humanoid(Rig::Mannequin);
    let (published, world) = (BTreeMap::from([(0, 0)]), worlds(&body));
    let source = (&body.gltf, body.bin.as_slice());
    let none = ragdoll_table(source, (&published, &world), None).expect("none");
    assert_eq!(none, Value::Null, "the job asks for none");
    let unpublished = ragdoll_table(
        source,
        (&BTreeMap::new(), &world),
        Some(&RagdollSettings::default()),
    );
    assert_eq!(
        unpublished.expect("none"),
        Value::Null,
        "its skinned mesh is not published"
    );
    // Every bone holding too few vertices joins the one above: a single body is no ragdoll.
    let lone = RagdollSettings {
        min_vertices: 1_000_000,
        ..RagdollSettings::default()
    };
    assert_eq!(ragdoll_of(&body, &lone), Value::Null);
    body.gltf["nodes"][0]
        .as_object_mut()
        .expect("node")
        .remove("skin");
    assert_eq!(
        ragdoll_of(&body, &RagdollSettings::default()),
        Value::Null,
        "no skin"
    );
}

#[test]
fn each_part_names_its_bone_as_its_node_is_named_and_an_unnamed_one_by_its_rank_alone() {
    let mut body = humanoid(Rig::Mannequin);
    let named = ragdoll_of(&body, &RagdollSettings::default());
    for part in named["parts"].as_array().expect("parts") {
        let node = part["bone"].as_u64().expect("a bone") as usize;
        let name = &body.gltf["nodes"][node]["name"];
        assert!(
            name.as_str().is_some_and(|n| !n.is_empty()),
            "node {node} named"
        );
        assert_eq!(&part["boneName"], name, "the part on node {node}");
    }
    // Its head left unnamed: its part is bound by its rank alone, the others by their names.
    let head = body.nodes["head"];
    body.gltf["nodes"][head]
        .as_object_mut()
        .expect("a node")
        .remove("name");
    let unnamed = ragdoll_of(&body, &RagdollSettings::default());
    let parts = unnamed["parts"].as_array().expect("parts");
    let part = (parts.iter())
        .find(|p| p["bone"] == json!(head))
        .expect("the head's part");
    assert!(part.get("boneName").is_none(), "no name written");
    let mut others = parts.iter().filter(|p| p["bone"] != json!(head));
    assert!(
        others.all(|p| p["boneName"].is_string()),
        "the others named"
    );
}
