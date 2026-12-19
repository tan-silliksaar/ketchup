//! Move one or more vertices of a solid by a shared displacement.
//!
//! Faces that stay planar keep their polygons. A face the move warps is
//! split into triangles, then neighbouring coplanar triangles are joined
//! again ([`planarize`]). The result is validated and refused if it would
//! pass through itself. Surface claims and blend tags drop, as they do
//! after any non-similarity reshape.

use std::collections::{BTreeMap, BTreeSet};

use crate::ids::VertexId;
use crate::math::{Plane, Point3, Vec3};
use crate::patch::{EdgeMeta, TriSoup, planarize, self_intersection_charged};
use crate::shape_error::ShapeError;
use crate::tol;
use crate::topo::{Object, WatertightState};
use crate::triangulate::triangulate_face;

impl Object {
    /// Moves `vertices` by `delta` and rebuilds the solid.
    ///
    /// # Errors
    /// [`ShapeError::ShapeNeedsSolid`] if the object is open;
    /// [`ShapeError::AmountOutOfRange`] if `delta` is not finite, no
    /// vertex is named, or a named vertex is not on this object;
    /// [`ShapeError::ShapeDegenerate`] if the rebuilt mesh is invalid;
    /// [`ShapeError::SelfIntersecting`] if the result would pass through
    /// itself.
    pub fn moved_points(&self, vertices: &[VertexId], delta: Vec3) -> Result<Object, ShapeError> {
        if self.watertight() != WatertightState::Watertight {
            return Err(ShapeError::ShapeNeedsSolid);
        }
        if vertices.is_empty()
            || !delta.x.is_finite()
            || !delta.y.is_finite()
            || !delta.z.is_finite()
        {
            return Err(ShapeError::AmountOutOfRange);
        }
        let moving: BTreeSet<VertexId> = vertices.iter().copied().collect();
        for &v in &moving {
            if !self.vertices().contains_key(v) {
                return Err(ShapeError::AmountOutOfRange);
            }
        }
        if delta.x == 0.0 && delta.y == 0.0 && delta.z == 0.0 {
            return Ok(self.clone());
        }

        let mut index: BTreeMap<VertexId, u32> = BTreeMap::new();
        let mut soup = TriSoup::default();
        for (vid, v) in self.vertices() {
            index.insert(vid, soup.points.len() as u32);
            let p = if moving.contains(&vid) {
                v.position + delta
            } else {
                v.position
            };
            soup.points.push(p);
        }

        let loop_ids = |lid| -> Vec<u32> {
            self.loop_half_edges(lid)
                .map(|h| index[&self.half_edges()[h].origin])
                .collect()
        };

        for (fi, (_, f)) in self.faces().iter().enumerate() {
            let outer = loop_ids(f.outer_loop);
            let holes: Vec<Vec<u32>> = f.inner_loops.iter().map(|&l| loop_ids(l)).collect();
            let attrs = f.attrs();
            let pos = |ids: &[u32]| -> Vec<Point3> {
                ids.iter().map(|&i| soup.points[i as usize]).collect()
            };
            let outer_pts = pos(&outer);
            let hole_pts: Vec<Vec<Point3>> = holes.iter().map(|h| pos(h)).collect();
            let normal = face_normal(&outer_pts, f.plane.normal())?;
            let all: Vec<u32> = outer
                .iter()
                .chain(holes.iter().flatten())
                .copied()
                .collect();
            let tris = triangulate_face(&outer_pts, &hole_pts, normal)
                .map_err(|_| ShapeError::ShapeDegenerate)?;
            if tris.is_empty() {
                return Err(ShapeError::ShapeDegenerate);
            }
            for t in tris {
                soup.tris
                    .push(([all[t[0]], all[t[1]], all[t[2]]], fi as u32, attrs));
            }
        }

        for (eid, e) in self.edges() {
            let Some((a, b)) = self.edge_vertex_ids(eid) else {
                continue;
            };
            let (a, b) = (index[&a], index[&b]);
            soup.original_edges.insert(
                (a.min(b), a.max(b)),
                EdgeMeta {
                    soft: e.soft,
                    crease: e.crease,
                    curve: None,
                    polygon: None,
                },
            );
        }

        let mut patch = planarize(self, &soup);
        patch.expect_watertight = true;
        let result = self
            .apply_patch(&patch)
            .map_err(|_| ShapeError::ShapeDegenerate)?;
        let obj = result.object;
        obj.validate().map_err(|_| ShapeError::ShapeDegenerate)?;
        let crossing = self_intersection_charged(&obj, 0, &mut |_, _| true)
            .map_err(|()| ShapeError::ShapeDegenerate)?;
        if crossing.is_some() {
            return Err(ShapeError::SelfIntersecting { limit: None });
        }
        Ok(obj)
    }
}

fn face_normal(pts: &[Point3], fallback: Vec3) -> Result<Vec3, ShapeError> {
    match Plane::from_polygon(pts) {
        Ok(pl) => Ok(pl.normal()),
        Err(_) => {
            if fallback.x.is_finite() && fallback.length() > tol::NORMALIZE_MIN_LENGTH {
                Ok(fallback)
            } else {
                Err(ShapeError::ShapeDegenerate)
            }
        }
    }
}
