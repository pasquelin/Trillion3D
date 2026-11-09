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

// Behaviour: a world actor's layer assigns its node below the node's own mark and the job's rules,
// over the default; it is no mark — a node no HLOD takes is never told for it —; an object out of
// the HLOD takes none, and a layer the job does not name refuses it, naming the actor's setting.
#[test]
fn an_actors_layer_assigns_as_a_mark_but_is_never_told_unplaced() {
    let chain = json!({"layers": [
        {"name": "near", "builder": "instanced", "parent": "far"},
        {"name": "far", "builder": "instanced"}],
        "assign": [{"match": {"node": "ruled"}, "layer": "near"}]});
    let hlod = Hlod::read(Some(&chain)).expect("reads");
    let layer = crate::ACTOR_LAYER_EXTRA;
    let g = json!({"nodes": [
        {"mesh": 0, "extras": {layer: "far"}},
        {"mesh": 0, "extras": {HLOD_MARK: "near", layer: "far"}},
        {"mesh": 0, "name": "ruled", "extras": {layer: "far"}},
        {"mesh": 0, "extras": {layer: "far", HLOD_INCLUDE_MARK: false}},
        {"mesh": 0, "extras": {"actor": "a", layer: "nowhere"}}]});
    let objects = ObjectSettings::default();
    let assigned = |node| hlod.assigned(&g, node, &objects).expect("assigned");
    let (near, far) = (Some(0), Some(1));
    assert_eq!(assigned(0).layer, far);
    assert_eq!(assigned(1).layer, near, "the node's own mark wins");
    assert_eq!(
        (assigned(2).layer, assigned(2).overruled),
        (near, None),
        "the rule wins"
    );
    assert_eq!(assigned(3).layer, None, "out of the HLOD");
    let refused = hlod.assigned(&g, 4, &objects).expect_err("no such layer");
    let named = "world actor \"a\": settings.hlod names nowhere";
    assert!(refused.message.contains(named), "{}", refused.message);
    // A layer the job does not name refuses the actor whatever decides its node: a rule's too.
    let mut typo = g.clone();
    typo["nodes"][2]["extras"][layer] = json!("nowhere");
    assert!(
        hlod.assigned(&typo, 2, &objects).is_err(),
        "a typo under a rule"
    );
    // An actor whose nodes draw nothing names a layer of the job too.
    let bare = json!({"nodes": [{"extras": {"actor": "b", layer: "nowhere"}}]});
    assert!(
        hlod.assignments(&bare, &objects).is_err(),
        "a node drawing nothing"
    );
    let marked: Vec<bool> = (0..5)
        .map(|node| crate::compiler::args::marked(&g, node))
        .collect();
    assert_eq!(marked, [false, true, false, false, false]);
    // A job naming no HLOD builds none: the actor's layer names nothing, a mark refuses it.
    let none = Hlod::default();
    let nothing = none
        .assigned(&g, 0, &objects)
        .expect("an actor's layer is no refusal");
    assert_eq!(nothing.layer, None);
    assert!(none.assigned(&g, 1, &objects).is_err(), "a mark is");
}
