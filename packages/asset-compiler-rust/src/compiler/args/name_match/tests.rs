use super::*;
use serde_json::json;

// Behaviour: a match naming a node's rank takes that node alone, named or not, whatever names it
// shares with others; a rank beside a name must meet both; a rank that is no whole number is
// refused by name.
#[test]
fn a_rank_takes_its_node_alone_named_or_not() {
    let g = json!({"nodes": [{"name": "Tree"}, {"name": "Tree"}, {}]});
    let ranked = |value| NameMatch::read(&value, "voxelize.match").expect("reads");
    let taken = |matcher: &NameMatch| -> Vec<usize> {
        (0..3)
            .filter(|&node| matcher.matches(&NodeNames::of(&g, node)))
            .collect()
    };
    assert_eq!(taken(&ranked(json!({"node": "Tree"}))), [0, 1]);
    assert_eq!(taken(&ranked(json!({"index": 1}))), [1]);
    assert_eq!(
        taken(&ranked(json!({"index": 2}))),
        [2],
        "an unnamed node is taken by its rank"
    );
    assert_eq!(
        taken(&ranked(json!({"index": 2, "node": "Tree"}))),
        Vec::<usize>::new()
    );
    assert_eq!(taken(&ranked(json!({"index": 9}))), Vec::<usize>::new());
    let refusal = NameMatch::read(&json!({"index": -1}), "voxelize.match").expect_err("refused");
    assert!(
        refusal.message.contains("voxelize.match.index"),
        "{}",
        refusal.message
    );
}
