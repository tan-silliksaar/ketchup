//! Executable specs for moving a solid's vertices
//! ([`kernel::Document::move_object_points`]).

use kernel::{Document, DocumentError, Plane, Point3, ShapeError, Vec3, VertexId, WatertightState};
use proptest::prelude::*;

fn ground() -> Plane {
    Plane::from_polygon(&[
        Point3::new(0.0, 0.0, 0.0),
        Point3::new(1.0, 0.0, 0.0),
        Point3::new(0.0, 1.0, 0.0),
    ])
    .expect("ground plane is well-defined")
}

fn extrude_box(
    doc: &mut Document,
    x0: f64,
    y0: f64,
    x1: f64,
    y1: f64,
    height: f64,
) -> kernel::ObjectId {
    let s = doc.add_sketch(ground());
    let corners = [
        (Point3::new(x0, y0, 0.0), Point3::new(x1, y0, 0.0)),
        (Point3::new(x1, y0, 0.0), Point3::new(x1, y1, 0.0)),
        (Point3::new(x1, y1, 0.0), Point3::new(x0, y1, 0.0)),
        (Point3::new(x0, y1, 0.0), Point3::new(x0, y0, 0.0)),
    ];
    let sk = doc.sketch_mut(s).expect("sketch is live");
    for (a, b) in corners {
        sk.add_segment(a, b).expect("rectangle segment");
    }
    let regions = doc.extrudable_regions(s).expect("sketch is live");
    assert_eq!(regions.len(), 1);
    doc.extrude_region(s, regions[0], height)
        .expect("extrude box")
        .0
}

fn vertex_at(doc: &Document, object: kernel::ObjectId, p: Point3) -> VertexId {
    doc.object(object)
        .expect("object is live")
        .vertices()
        .iter()
        .find(|(_, v)| v.position.approx_eq(p, 1e-9))
        .map(|(id, _)| id)
        .expect("vertex at the named corner")
}

fn has_vertex(doc: &Document, object: kernel::ObjectId, p: Point3) -> bool {
    doc.object(object)
        .expect("object is live")
        .vertices()
        .values()
        .any(|v| v.position.approx_eq(p, 1e-9))
}

#[test]
fn moving_one_box_corner_keeps_a_watertight_solid() {
    let mut doc = Document::new();
    let oid = extrude_box(&mut doc, 0.0, 0.0, 1.0, 1.0, 1.0);
    let corner = vertex_at(&doc, oid, Point3::new(1.0, 1.0, 1.0));
    doc.move_object_points(oid, &[corner], Vec3::new(0.2, 0.0, 0.3))
        .expect("the corner moves");
    let obj = doc.object(oid).expect("object is live");
    assert_eq!(obj.watertight(), WatertightState::Watertight);
    obj.validate().expect("moved solid is valid");
    assert!(has_vertex(&doc, oid, Point3::new(1.2, 1.0, 1.3)));
    assert!(!has_vertex(&doc, oid, Point3::new(1.0, 1.0, 1.0)));
    assert!(
        obj.faces().len() > 6,
        "a warped quad splits so every face stays planar"
    );
}

#[test]
fn moving_a_whole_box_face_keeps_six_faces() {
    let mut doc = Document::new();
    let oid = extrude_box(&mut doc, 0.0, 0.0, 1.0, 1.0, 1.0);
    let top = [
        vertex_at(&doc, oid, Point3::new(0.0, 0.0, 1.0)),
        vertex_at(&doc, oid, Point3::new(1.0, 0.0, 1.0)),
        vertex_at(&doc, oid, Point3::new(1.0, 1.0, 1.0)),
        vertex_at(&doc, oid, Point3::new(0.0, 1.0, 1.0)),
    ];
    doc.move_object_points(oid, &top, Vec3::new(0.0, 0.0, 0.5))
        .expect("the top face moves");
    let obj = doc.object(oid).expect("object is live");
    assert_eq!(obj.watertight(), WatertightState::Watertight);
    obj.validate().expect("moved solid is valid");
    assert_eq!(obj.faces().len(), 6);
    assert!(has_vertex(&doc, oid, Point3::new(0.0, 0.0, 1.5)));
    assert!(has_vertex(&doc, oid, Point3::new(1.0, 1.0, 1.5)));
}

#[test]
fn move_object_points_undo_restores_the_corner() {
    let mut doc = Document::new();
    let oid = extrude_box(&mut doc, 0.0, 0.0, 1.0, 1.0, 1.0);
    let corner = vertex_at(&doc, oid, Point3::new(1.0, 1.0, 1.0));
    doc.move_object_points(oid, &[corner], Vec3::new(0.25, 0.0, 0.0))
        .expect("the corner moves");
    doc.undo().expect("undo");
    assert!(has_vertex(&doc, oid, Point3::new(1.0, 1.0, 1.0)));
    doc.redo().expect("redo");
    assert!(has_vertex(&doc, oid, Point3::new(1.25, 1.0, 1.0)));
}

#[test]
fn preview_matches_the_commit_and_leaves_the_document() {
    let mut doc = Document::new();
    let oid = extrude_box(&mut doc, 0.0, 0.0, 1.0, 1.0, 1.0);
    let corner = vertex_at(&doc, oid, Point3::new(1.0, 1.0, 1.0));
    let preview = doc
        .move_object_points_preview(oid, &[corner], Vec3::new(0.1, 0.2, 0.0))
        .expect("preview");
    assert!(has_vertex(&doc, oid, Point3::new(1.0, 1.0, 1.0)));
    doc.move_object_points(oid, &[corner], Vec3::new(0.1, 0.2, 0.0))
        .expect("commit");
    let live = doc.object(oid).expect("object is live");
    assert_eq!(live.faces().len(), preview.faces().len());
    assert_eq!(live.vertices().len(), preview.vertices().len());
}

#[test]
fn a_stale_vertex_is_refused_and_the_solid_stays() {
    let mut doc = Document::new();
    let oid = extrude_box(&mut doc, 0.0, 0.0, 1.0, 1.0, 1.0);
    let corner = vertex_at(&doc, oid, Point3::new(1.0, 1.0, 1.0));
    doc.move_object_points(oid, &[corner], Vec3::new(0.1, 0.0, 0.0))
        .expect("the first move rebuilds the solid");
    let err = doc
        .move_object_points(oid, &[corner], Vec3::new(0.1, 0.0, 0.0))
        .expect_err("the old vertex handle is stale after the rebuild");
    assert!(matches!(
        err,
        DocumentError::Shape(ShapeError::AmountOutOfRange)
    ));
    assert!(has_vertex(&doc, oid, Point3::new(1.1, 1.0, 1.0)));
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(32))]

    /// Translating every vertex of a box by one displacement is a rigid
    /// move: the solid stays watertight with six faces, and undo restores
    /// the original corners.
    #[test]
    fn translating_every_box_vertex_is_a_rigid_move(
        dx in -0.4f64..0.4,
        dy in -0.4f64..0.4,
        dz in -0.4f64..0.4,
    ) {
        prop_assume!(dx * dx + dy * dy + dz * dz > 1e-8);
        let mut doc = Document::new();
        let oid = extrude_box(&mut doc, 0.0, 0.0, 1.0, 1.0, 1.0);
        let verts: Vec<VertexId> = doc
            .object(oid)
            .expect("object is live")
            .vertices()
            .keys()
            .collect();
        doc.move_object_points(oid, &verts, Vec3::new(dx, dy, dz))
            .expect("the whole box translates");
        let obj = doc.object(oid).expect("object is live");
        prop_assert_eq!(obj.watertight(), WatertightState::Watertight);
        obj.validate().expect("translated solid is valid");
        prop_assert_eq!(obj.faces().len(), 6);
        prop_assert!(has_vertex(&doc, oid, Point3::new(dx, dy, dz)));
        prop_assert!(has_vertex(&doc, oid, Point3::new(1.0 + dx, 1.0 + dy, 1.0 + dz)));
        doc.undo().expect("undo");
        prop_assert!(has_vertex(&doc, oid, Point3::new(0.0, 0.0, 0.0)));
        prop_assert!(has_vertex(&doc, oid, Point3::new(1.0, 1.0, 1.0)));
    }
}
