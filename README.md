# Radiant Planner

An open-source project for planning radiant floor heating on a phone, tablet or desktop.

[Open Radiant Planner](https://dylan-cornell.github.io/radiant-planner/)

**v0.1 · Floor plan editor** — Start with the three-room sample or use the plan-name menu to create a blank plan. Heating groups, manifolds and automatic PEX routing are planned for later versions.

## Using the editor

- Choose **Room** and drag on empty grid space to draw a rectangle. Select it and drag a wall or corner to resize it. Shared walls also adjust adjoining rooms. Drag the center to move the room. Rooms cannot overlap.
- Tap a dimension or use **Room properties**. On smaller screens, tap the bottom room bar to open the panel. In imperial mode, enter decimal feet, feet and inches such as `12' 6.5"`, or total inches such as `150"`. Metric entries are in meters.
- Scroll or pinch to zoom. Drag empty space to pan. Use **Measure** to check the distance between two points. Door and window symbols are schematic.
- The browser saves one working plan locally. Use **Export → Project file** before switching plans or clearing site data. Open the file from the plan-name menu. SVG exports are dimensioned illustrations, not construction drawings.
- Keyboard shortcuts include V for select, H for pan, R for room, M for measure, F to fit the view, Ctrl/Cmd Z to undo and Ctrl/Cmd Shift Z to redo.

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

The editor uses React, TypeScript, Vite and SVG. Plan data stays in your browser unless you export and share it. Keep personal floor plans out of this public repository.

## License

[MIT](LICENSE)
