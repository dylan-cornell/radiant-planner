# Radiant Planner

An open-source project for planning radiant floor heating on a phone, tablet or desktop.

[Open Radiant Planner](https://dylan-cornell.github.io/radiant-planner/)

**v0.3.2 · Editable automatic heating groups** — Start with the three-room sample, open an existing v0.1 or v0.2 file, or create a blank plan from the plan-name menu. This release estimates tubing and reserves ports. Route generation is scheduled for v0.4.

## Generating editable groups

Choose **Auto-generate groups** beside the bottom room bar on phones and tablets, or at the top of the right panel on desktop. Draw at least one room to enable it. The preview fills uncovered portions of each room and shows net areas and estimated loop counts. Keep-outs and their clearances remain separate and reduce the net heating area. Fully excluded areas are skipped.

- **Split large areas by estimated loop length** targets one loop per group. The generator divides the longer dimension first and balances usable area, using the project PEX defaults and straight-line distance to the nearest manifold. Port availability, irregular boundaries and actual routing can change the final loop count. Without a manifold, estimates omit travel.
- **Replace existing groups** is off by default. Turning it on also replaces the old groups’ custom PEX settings and port assignments. Rooms, keep-outs, manifolds and project defaults stay in place.
- **Apply** creates regular editable groups. Drag their edges or corners in Heating, edit names and dimensions, or change PEX settings and assignments in Piping. Later edits never trigger regeneration. Use Undo to reverse the entire generation step.

## Planning the piping

1. Use **Auto-generate groups**, select a room and choose **Create group from room**, or draw a custom group.
2. Choose **Manifold** and tap inside or outside the floor. Repeat for additional manifolds. In **Piping**, drag a marker to move it, or select it to rename, rotate or change its port count. Each numbered port represents a supply and return pair. Marker dimensions are schematic.
3. Set **PEX defaults** or open a group and enable **Custom PEX settings**. The initial values of ½″ PEX, 9 in spacing, a 300 ft limit and zero extra length are editable examples. Select manufacturer limits appropriate to your installation. Size is recorded for reference and does not set the hydraulic limits.
4. Open **Group assignments** to select a manifold or leave it on Auto. Expand **Loop ports** to reserve a particular port. Choosing a port also fixes that group to the current manifold. Warnings identify unavailable ports, insufficient capacity and connections beyond the loop limit.

Manual assignments take priority. Auto processes groups in descending order of estimated floor tubing and selects the closest manifold that can serve the whole group. Removing a manifold leaves its manually assigned groups unassigned. Auto groups recalculate when the layout changes.

### Reading the estimates

Floor tubing equals net group area divided by spacing in consistent units. Each loop reserves twice the straight-line distance from the manifold to a representative group point plus twice the extra per-end allowance. Divide the floor tubing by the remaining length per loop and round up to estimate the number of ports. Unassigned groups omit travel. Actual bends, detours, physical connections and pressure losses require separate verification. The estimate does not certify that an installable route exists.

## Designing a heating area

1. Use **Room** for rectangles or **Polygon** for angled and irregular rooms. Tap the corners in order. Press **Finish** or tap the starting point to close the shape. Drag a square to move one corner or a round handle to shift an edge. Width and length scale the entire outline.
2. Choose **Create group from room** in room properties, or draw a **Group** across any part of the floor. Drag to create a rectangle, or tap to trace a polygon. Groups can cross shared walls and touch one another. They cannot overlap.
3. Use **Keep-out** the same way to exclude an island, fixture or other obstacle. Set extra clearance in its properties. A dashed line shows the clearance. Overlapping exclusions count once, and only the portion of clearance inside the floor is subtracted.
4. Switch between **Floor plan** and **Heating** in the side panel to edit each layer. On phones, tap the bar at the bottom of the drawing. Heating shows available area, area assigned to groups after exclusions and the remaining unassigned area. All are geometric measurements.

Moving a room carries zones fully inside it. Resizing walls keeps zones in place, so adjust a zone first if it would extend outside the floor. Rectangular rooms support schematic openings. Polygon rooms use straight segments with up to 128 corners. A plan can contain up to 250 shapes.

## Using the editor

- Choose **Room** and drag on empty grid space to draw a rectangle. Select it and drag a wall or corner to resize it. Shared walls between rectangles also adjust adjoining rectangles. Drag the center to move the room. Rooms cannot overlap.
- Tap a dimension or use **Room properties**. On smaller screens, tap the bottom room bar to open the panel. In imperial mode, enter decimal feet, feet and inches such as `12' 6.5"`, or total inches such as `150"`. Metric entries are in meters.
- Scroll or pinch to zoom. Drag empty space to pan. Use **Measure** to check the distance between two points. Door and window symbols are schematic.
- The browser saves one working plan locally. Use **Export → Project file** before switching plans or clearing site data. Open the file from the plan-name menu. SVG exports are dimensioned illustrations, not construction drawings.
- Keyboard shortcuts include V for select, H for pan, R for room, P for polygon, G for group, K for keep-out, B for manifold, M for measure, F to fit the view, Ctrl/Cmd Z to undo and Ctrl/Cmd Shift Z to redo.

## Development

Use Node.js 24. Run `npm ci`, then `npm run dev`. The app runs under `/radiant-planner/`. Run `npm test` for the geometry tests and `npm run build` to type-check and generate the static site in `dist/`. Run `npm run preview` to inspect the build locally.

Pushes to main run the [Pages workflow](.github/workflows/pages.yml). In GitHub Pages settings choose GitHub Actions as the source. Forks with another repository name should update the base path in `vite.config.ts`.

## Planned heating workflow

1. Enter room dimensions or drag walls into place. Mark cabinets, drains and other keep-out zones.
2. Draw custom heating groups and place one or more manifolds. Assign groups manually or let the planner suggest connections.
3. Set PEX size, spacing, bend radius and maximum circuit length. Draw optional loop boundaries and supply and return corridors.
4. Generate routes, inspect each loop and lock sections before making further adjustments.
5. Export installation drawings, a loop schedule and a material list.

## Roadmap

| Version | Planned milestone |
| --- | --- |
| 0.1 | Touch and mouse floor plan editor with grid snapping, exact dimensions, imperial and metric units, undo and redo |
| 0.2 | Irregular rooms, custom group boundaries and keep-out zones |
| 0.3 | Multiple manifolds, port assignments and tubing settings |
| 0.4 | Spiral and serpentine routes |
| 0.5 | Obstacle avoidance, manifold connections and loop balancing |
| 0.6 | Manual routing, locks and validation |
| 0.7 | Material estimates and printable drawings |
| 1.0 | Offline use, installation mode and cross-device testing |

## Design priorities

Measure each continuous loop from supply to return, including both runs to the manifold. Flag impossible layouts and explain which constraints conflict. Verify heating loads, flow rates, pressure drops and manufacturer limits separately before installation.

The editor uses React, TypeScript, Vite and SVG. Clipper computes intersections and offsets at 0.0001 inch coordinate resolution. Plan data stays in your browser unless you export and share it. Keep personal floor plans out of this public repository.

## License

[MIT](LICENSE)
