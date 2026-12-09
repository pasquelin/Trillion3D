//! The ragdoll as a compile publishes it: in the scene tables from version 11 on, beside the skins,
//! `null` for a model with no skin or a job that asks for none.
use super::*;
use crate::tests::scene::scene_tables::{published, tables_of};

/// The humanoid `rig` names, written as a source in a throwaway root, and the options of a
/// full-scope job reading it, its `ragdoll` `job`.
pub(super) fn humanoid_source(rig: Rig, job: Option<Value>) -> (PathBuf, Options) {
    let (root, mut options) = fixture();
    options.scope = "full".into();
    options.ragdoll = crate::RagdollOptions::read(job.as_ref());
    let body = humanoid(rig);
    fs::write(options.source.join("mesh.bin"), &body.bin).expect("write bin");
    write_gltf(&options, &body.gltf, Some(&body.bin));
    (root, options)
}

/// A full-scope compile of the humanoid `rig` names, its job's `ragdoll` `job`: the tables it
/// publishes.
pub(super) fn compiled(rig: Rig, job: Option<Value>) -> Value {
    let (root, options) = humanoid_source(rig, job);
    let tables = tables_of(&options);
    fs::remove_dir_all(root).expect("cleanup");
    tables
}

/// Whether `a` and `b` are one ragdoll, each number read back from its decimal within a
/// millionth.
pub(super) fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => {
            let (x, y) = (x.as_f64().expect("x"), y.as_f64().expect("y"));
            (x - y).abs() <= 1e-6 * x.abs().max(1.0)
        }
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(x, y)| same(x, y))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| same(v, w)))
        }
        _ => a == b,
    }
}

#[test]
fn a_compiled_skinned_model_carries_its_ragdoll_in_its_tables() {
    let tables = compiled(Rig::Namespaced, None);
    assert_eq!(tables["version"], json!(12));
    let expected = ragdoll_of(&humanoid(Rig::Namespaced), &RagdollSettings::default());
    assert!(
        same(&tables["ragdoll"], &expected),
        "the tables carry the ragdoll fitted to the skin"
    );
    // Its bones are the published nodes the skin names.
    let joints = tables["skins"][0]["joints"]
        .as_array()
        .expect("joints")
        .clone();
    for part in expected["parts"].as_array().expect("parts") {
        assert!(joints.contains(&part["bone"]), "{}", part["bone"]);
    }
}

#[test]
fn a_model_with_no_skin_or_a_job_asking_none_publishes_a_null_ragdoll() {
    let (root, tables) = published(|_| {});
    fs::remove_dir_all(root).expect("cleanup");
    assert_eq!(tables["version"], json!(12));
    assert_eq!(tables["ragdoll"], Value::Null, "a model with no skin");
    let tables = compiled(Rig::Mannequin, Some(json!(false)));
    assert_eq!(tables["ragdoll"], Value::Null, "a job that asks for none");
    let tables = compiled(Rig::Mannequin, Some(json!({"bodyForAll": true})));
    let parts = tables["ragdoll"]["parts"].as_array().map_or(0, Vec::len);
    assert_eq!(parts, 23, "a job's settings reach the fit");
}
