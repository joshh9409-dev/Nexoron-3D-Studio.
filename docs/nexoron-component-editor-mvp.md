# Nexoron 3D Studio: component editor MVP

## Goal

Extend the existing Image → CAD workspace into a general, editable assembly studio without replacing its current CAD engine or breaking woodworking workflows.

## Existing foundation

- Three.js scene with orbit camera, orthographic views, selection, multi-selection and component tree.
- Spec-driven part definitions and instances.
- Exploded assembly view, visibility controls, section plane, measurement, material assignment and part deletion.
- Parametric dimensions and kinematic sliders for authored moving parts.
- AI image inventory and image-to-design workflows.
- Guided phone capture UI and a scan-session store.

These are existing capabilities, not proof that arbitrary photographs can already be reconstructed into accurate CAD solids.

## MVP sequence

### 1. Safe component transforms

**Prototype status:** the first implementation slice is now on `nexoron/component-editor-mvp`. It adds numeric per-instance XYZ translation and XYZ rotation controls in the Inspect panel, stores overrides separately from part definitions, applies them after authored placement, and includes the override map in undo/redo and workspace export. The reset control clears only the selected instance override. Automated unit coverage was added for keying, normalization and transform composition. A full test run has not yet been executed in this environment.

- Add per-instance transform overrides (translation and rotation) without mutating the source geometry.
- Support move, rotate, reset-to-origin and numeric XYZ / angle entry.
- Keep transforms in the saved project and include them in undo/redo.
- Make selection and controls usable on touch screens.
- Preserve authored kinematics and assembly-step transforms; define and test transform order.

### 2. Component inventory and cleanup

- Display every part type and physical instance with stable IDs, quantity and visibility.
- Allow rename, duplicate, hide/show, delete and regroup operations.
- Confirm destructive changes and keep undo available.
- Do not silently delete a component because an AI model labels it unnecessary.

### 3. Add or replace a component from a photograph

- Add an explicit “Add component from photo” flow to an existing project.
- Ask the vision model for a proposed component record, dimensions, material, confidence and assumptions.
- Let the user review and edit the proposal before it enters the assembly.
- Generate editable parametric geometry where supported; otherwise label the result as an approximate mesh/reference and do not imply it is manufacturing-ready.
- Preserve the source image and provenance with the component.

### 4. Assembly placement

- Provide manual placement first, then optional suggested placement.
- Show collision / overlap warnings and allow user override.
- Never claim a joint or fit is correct unless geometry checks verify it.

### 5. Geometry-aware contact review

**Prototype status:** the Check tab now uses axis-aligned bounds only as a broad-phase filter, then measures world-space triangle-surface clearance for each candidate mesh pair. It ranks actual mesh proximity and does not count a bounds-only match as contact. The core analyser samples triangle vertices and centroids against opposing triangles; large meshes are capped to a bounded triangle sample. Tests cover touching cubes, a known sub-millimetre clearance, a separated pair and invalid input. A measured surface touch can still mean either contact or interpenetration; it does not identify bolts, holes, threads or a valid mechanical joint. Automated execution is pending a confirmed CI run.

- Keep broad-phase bounds separate from narrow-phase mesh-surface measurements.
- Report the measured minimum sampled clearance and whether triangle sampling was capped.
- Treat surface touch/intersection as a review candidate, never as proof of a joint.
- Next accuracy step: accelerated triangle-pair proximity and explicit penetration detection, followed by reviewed connection metadata.


**Acceleration update:** triangle candidates are now indexed in a median-split bounding-volume hierarchy (BVH). Node-pair AABB distance prunes distant triangle groups; exact triangle checks run only in nearby leaf pairs. The finder reports both tested triangle pairs and BVH node-pair visits. This improves the search shape for dense meshes, but capped triangle sampling still makes results approximate on large inputs. BVH traversal does not establish volumetric penetration depth or mechanical connectivity.

## Acceptance criteria for the first code milestone

- A selected physical instance can be moved and rotated independently of other instances of the same part type.
- The original geometry and other instances remain unchanged.
- Transform edits survive save, reload, duplicate and undo/redo.
- Existing examples, exports and current tests continue to work.
- The UI clearly distinguishes exact CAD geometry from approximate photo-derived geometry.

## Technical approach

Use a separate per-instance transform map keyed by stable instance identity. Avoid storing instance transforms on the shared part definition. Apply the override as a scene transform after the authored instance transform and before explode / assembly animation, with the order documented and covered by tests. Extend the workspace pack format compatibly; old projects without overrides must load unchanged.

## Non-goals for MVP

- Guaranteed automatic recovery of exact CAD geometry from one photograph.
- Automatic inference of hidden geometry or mechanical constraints without review.
- Silent AI deletion or repositioning of user components.
- Manufacturing or safety certification of generated designs.

### 6. Reviewed assembly connection records

The Check/Inspector workflow can now turn a geometry candidate into an explicit reviewed connection record. Each record identifies two part types and a relationship type: fixed, hinge, slider or clearance. Records are normalized, deduplicated by part pair, persisted with the design, included in workspace exports and captured by undo/redo.

These records represent user-reviewed design intent. They do not yet constrain transforms, solve motion, calculate hinge axes, or enforce clearances in the viewport. The next step is instance-aware connection anchors and a constraint solver that can apply those relationships without silently moving parts.

### 7. Instance-aware connection anchors and first solver

Confirmed contacts now retain the two physical instance keys, local anchor points on each part, and local direction vectors. The solver reapplies the authored transforms and iteratively corrects world-space anchor error, converting corrections into each part parent's local coordinates. Fixed and hinge records currently constrain anchor coincidence. Slider records constrain perpendicular anchor error while allowing travel along the saved axis. Clearance records remain non-binding.

**Current solver boundary:** this first solver is positional. It does not yet align hinge axes angularly, enforce fixed relative orientation, calculate joint limits, or solve conflicting constraint loops robustly. A hinge's axis is stored as design intent but is not yet an enforced rotational degree of freedom. Constraints move parts when transforms are applied, so users should verify the resulting assembly before manufacturing. The solver reports residual anchor error internally; it does not certify mechanical fit.
