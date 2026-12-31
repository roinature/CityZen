# Optional freeform roads and rails

Select a road or track and use **Tile / Freeform** in the floating construction bar.
Tile is the default. In Freeform, drag a route to draw a softened continuous curve;
on touch screens, tap to begin, drag to extend the route, and confirm with the
existing placement control. Switching modes cancels an unconfirmed route. Existing
roads and rails keep their shape, so both modes can coexist in a saved city.

This is an experimental drawing mode. Roads of all four tiers and both track types
are supported on dry ground. Height controls are available in Tile mode. Stations,
roundabouts, bridges and explicit crossings continue to use the existing tools.

Cars and trains follow the saved centreline geometry, with right-hand lane/track
offsets and distances measured along the curves. Curved runs use a physical graph:
loops cannot shortcut through adjacent reserved cells, intersections split at their
actual meeting point, and removing a centreline piece disconnects that route.
Mixed tile/freeform routes keep the existing traffic controls, train reservations,
crossovers and carriage spacing.

Freeform streets use the city's road materials, a crowned carriageway, raised
kerbs, gutters, paving joints and continuous arc-length lane markings. Tile-road
approaches are swept into the drawn direction; the road mesh and vehicle path
share the same transition plan.

Developed buildings conform to nearby curved street frontages. Walls, roofs and
authored details deform together into curved or wedge-shaped footprints; public
doors, polygon collision boundaries and parcel surfaces follow the same geometry.
Buildings fit inside their reserved lots; tile-only neighborhoods retain their orientations.
Land ownership, zoning and lot reservation continue to use the grid. Specialized
infrastructure such as stations, airports and waterfront facilities retains its
purpose-specific placement.

The host derives reserved footprints from the submitted ribbon, checks the whole
corridor before placement, and retains clipped geometry on each placed piece.
This preserves paths through saving and multiplayer updates, and lets bulldozing
remove individual pieces without removing an entire route.
