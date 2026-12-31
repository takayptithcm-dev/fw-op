# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- Exhibition booth designers and Vietnamese workshop fabrication engineers preparing 3D booth models, dimension callouts, material specifications (BOM), and A4 technical fabrication sheets (BVKT / AutoCAD) on desktop monitors and occasionally checking specs on mobile.

## Product Purpose
Turn raw 3D exhibition booth models (or render images plus technical drawings) into accurate, workshop-ready production documentation: measured 3D geometry, 6-category fabrication spec tags, 3D viewport review notes, 4-view orthographic BVKT PDFs, AutoCAD drawing sets (DXF / PDF, true size in model space), and AI-assisted BOM Excel/PDF manuals.

## Positioning
Combines a multi-format browser-based 3D CAD inspection & markup studio (`.skp`, `.glb`, `.gltf`, `.fbx`, `.obj`, `.3dm`, `.dae`, `.stl`, `.3mf`, `.usdz`, `.zip`) directly with Vietnamese exhibition booth fabrication presets, A4 orthographic BVKT generation, AutoCAD drawing sets, and AI-assisted BOM breakdown in one zero-install workspace.

## Operating Context
- **Home Hub**: Minimal start screen with one entry, **Mở mô hình 3D** (3D production workbench), plus recent 3D files and a quiet Render-to-BOM flow.
- **3D Workbench**: Full-screen 3D workspace with left vertical tool rail, top-right camera view pill, measurement snapping, 6-category spec tagging, 3D markup notes, BVKT A4 & AutoCAD drawing exports.
- **Environment**: Light studio default (workshop office in daylight, next to SketchUp and printed A4 drawings) with a dark studio toggle; Vietnamese UI copy throughout.

## Capabilities and Constraints
- Multi-format 3D loading via Three.js loaders and `openskp` (client-side).
- Vertex-snapped 2-point measurement with X/Y/Z axis locking and CAD window/crossing marquee selection.
- 6-category Vietnamese booth specification tagging (`Ván`, `Khung sắt`, `Diecut`, `Mockup`, `Hộp đèn`, `LED`).
- Imported files keep their own groups, layers, names, units, up-axis and hidden objects; one object can be isolated and the previous view restored.
- Group / Ungroup like SketchUp and Rhino: nested groups, one level at a time, enter a group to pick its parts, move parts in or out, undo and redo.
- Orthographic 4-view A4 BVKT preview editor and AutoCAD drawing sets (DXF / PDF). The CNC cut-file export was removed on 2026-12-30: the user cuts from the AutoCAD drawing.
- Gemini AI integration runs server-side via Express (`GEMINI_API_KEY` required in `.env` for AI generation and chat).
- No `backdrop-blur` overlays over the WebGL canvas to protect frame pacing.
- Knowledge Base editing is currently gated by a client-side `PinModal`.

## Brand Commitments
- **Name**: Bóc Tách Sản Xuất Booth (`Bóc Tách 3D`).
- **Language**: Vietnamese primary UI with standard international CAD units (`mm`, `cm`, `m`, `DXF`, `SVG`, `BVKT`, `BOM`).

## Evidence on Hand
- Built-in synthetic 3×3m exhibition booth demo model (`src/utils/demoBoothModel.ts`, 23 meshes) used for zero-upload testing.
- Default Vietnamese booth specification library (`src/constants.ts`) and 6-category 3D preset catalog (`src/utils/threeUnits.ts`).

## Product Principles
- **Viewport first**: The 3D model is always the visual hero; tool chrome stays minimal, crisp, and out of the way.
- **Workshop truth**: Dimensions use `tabular-nums`, explicit unit calibration (`1u = 1m/cm/mm`), and clear indoor/outdoor material guidance.
- **Safe editing**: Destructive actions require confirmation or offer immediate undo; unsaved markup strokes and document headers are preserved.
