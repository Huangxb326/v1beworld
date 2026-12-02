# Layered indoor scenes

Start with the VibeWorld map and facade workflow. The building footprint or the cross-section at the selected floor, street entrance, and usable window openings are geometry constraints. Read mapped building uses and local places before inferring a programme. Record which details are inferred. A floor's design responds to the building, the place and the requested style.

## Build and review in stages

1. **Building and space plan.** Apply any programme and style direction in the city configuration, then build with `--interior-stage shell`. Inspect the floor, partitions, ceilings, reachable doors and the window view. Use the entry level for ordinary buildings and a surveyed floor near one third of the height of a tower. With no surveyed elevation, use one third of the model height. The storey height and the rendered interior ceiling are separate.
2. **Furniture.** Add `--interior-stage furniture`. Plan groups by zone and intended use. Fix the space or furniture brief if entrance, a doorway, a window or the approach to a main asset is blocked. Small rooms use the available width and depth to choose furniture. Ordinary buildings use the complete selected floor by default. A tall building can use a connected section with exterior windows and walls at the cut edges. A full-floor build uses the same building scale and facade.
3. **Finishes.** Add `--interior-stage finish`. Set wall, floor, ceiling and trim treatments by facade and room context. Inspect the rendered room at eye height, looking up and looking out. The preview includes wall and ceiling fixtures.
4. **Complete.** Use the default stage to add small static objects on furniture and package the scene. Open the HTML with the network blocked. Verify overview and street entry, traversal of the main zones, window alignment and collision, and returning by Escape or Exit.

An unrestricted interior build includes all buildings that pass the entrance and geometry checks. Use `--interior-building OSM_ID` to target a building and `--interior-report work/report.json` to review each stage. The report contains the open and gross floor areas, zone plan, entrances, window goals, partitions, fixtures and furniture. Edit the city configuration and rebuild the relevant stage. An unchanged brief produces repeatable plans at each stage. HTML previews contain the stages up to the one requested.

## Entrances on terrain

A terrain build starts with a straight approach and prefers a doorway close to the outdoor ground. It can sample more positions along the exterior and try short angled connections to a pedestrian surface. Connectors stay inside the plot, avoid water and neighbouring buildings, and must be wide enough to walk. Building foundations follow the terrain. Entering from the street switches the player to the indoor floor, including when the floor and the outside ground differ in elevation. The entrance report records the approach, the indoor and outdoor elevations and the facade door sill. An exterior doorway follows the local street grade. The indoor floor stays level.

The terrain model tests the full width of each opening. Facades leave buried bays solid. Room openings on exposed walls can have higher sills, and the renderer uses those openings for both the exterior and the interior. A floor against the hillside can keep its walkable layout and use lamps where the grade prevents usable windows.

## City configuration

`interiors.finish` is an optional city-wide default. `interiors.facades.<facade>` and `interiors.buildings.<OSM_ID>.finish` override it. Facade profiles include `glass`, `painted`, `timber` and `house`. Finishes accept colours in `wall`, `trim`, `floor`, `ceiling`, `furniture` and `accent`. Floor `pattern` can be `boards`, `tatami`, `tiles`, `terracotta`, `carpet` or `plain`. Wall `wallPattern` uses `plaster`, `panels`, `acoustic` or `plain`. Ceiling `ceilingPattern` uses `plaster`, `beams`, `grid` or `plain`.

A building brief can override the displayed `label`, `use`, ordered `zones` starting at the entry, and `netHeight` in metres. Set `fullFloor: true` on a building to use its full selected floor, including towers. An explicit `maxOpenArea` gives the section generator a target area in square metres. Tall buildings use a section target by default, and a full-floor brief takes precedence. Typical zone roles include `work`, `meeting`, `lounge`, `service`, `dining`, `sales`, `display`, `stock`, `living` and `hall`. The approved shell determines how many zones fit. To adjust a zone's furniture, use `furniture.<zone>` with asset kinds and counts, for example `{"dining":{"bistro":6,"bench":2}}`. Available asset kinds are in `scripts/interiors.py`. The builder places furniture subject to the shell boundaries, spacing and path reachability. When a brief requests a new asset type or surface treatment, implement it as a reusable renderer definition and use it at the appropriate stage.

Realistic 3D shares daylight and exterior geometry across the window and adds indoor contact shadows and lamp lighting.
The building's configured wall, floor and furniture finishes supply the material choices. Illustration and Realistic 3D
use the same outdoor heights and indoor floor levels. First-person navigation requires WebGL 2 in either style.

A single-file delivery includes an entrance index and layouts. The browser builds meshes for the selected room on entry. Window openings reuse the city geometry and the glass remains a collision boundary. In the overview, point at a building to see its highlighted outline and click it to enter. Touch screens can tap the building directly. The default walkthrough uses WASD, Shift to speed up, and Escape to leave. With mouse lock, Escape releases the cursor before a second Escape leaves.
