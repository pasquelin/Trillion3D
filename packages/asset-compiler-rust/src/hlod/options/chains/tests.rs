use super::*;
use serde_json::json;

// Behaviour: an object standing as itself is no merged layer's source — its mesh's LODs are never
// cut for one —, its neighbours' are; its object settings say so, by a rule naming its rank or by
// its own node.
#[test]
fn an_object_standing_as_itself_is_no_merged_source() {
    let hlod = Hlod::read(Some(&json!({"levels": 2}))).expect("reads");
    let g = json!({"nodes": [{"mesh": 0}, {"mesh": 1}, {"mesh": 2, "extras": {HLOD_INSTANCE_MARK: true}}]});
    let rule = json!({"objects": [{"match": {"index": 0}, HLOD_INSTANCE_MARK: true}]});
    let objects = ObjectSettings::read(Some(&rule)).expect("reads");
    let assignments = hlod.assignments(&g, &objects).expect("assigned");
    let instanced: Vec<bool> = assignments.iter().map(|a| a.instanced).collect();
    assert_eq!(instanced, [true, false, true]);
    let chosen = (0..3).collect();
    let merged = hlod
        .merged_meshes(&g, &chosen, &assignments)
        .expect("meshes");
    assert_eq!(merged, [1].into());
}
