# Radiant Planner

An open-source project for planning radiant floor heating on a phone, tablet or desktop.

**Status** · Planning stage. This repository contains the project outline and license. The editor is the first development milestone.

## The workflow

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

The planned app uses React, TypeScript, Vite and Konva, with routing calculations in a web worker. Projects will stay in browser storage with downloadable backups. Keep personal floor plans out of this public repository.

## License

[MIT](LICENSE)
