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

For edits to individual pieces of furniture in a prepared street, see [Translating interior furniture](interior-edits.md).

## Revisit an exported street

A fresh street build and a repackaged street share the same design compiler, camera selector and rendering code. Repackaging a trusted v14 street preserves the original embedded geometry, door positions, furniture, room order and camera references. A separate design block contains the live additions, clearance holes, door heading and new viewpoints’ inputs. Open the newly written file to see the new interior. Earlier standalone files keep the code they shipped with.

```bash
python -B scripts/reframe.py --out temp_result/rooms/worlds docs/worlds/*_???.html
python -B scripts/check_examples.py --preview-dir temp_result/rooms/worlds
```

- The room photographer, minimap and live walk read the same design. `roomDesignData` stores one schedule per equipped floor. Local building type, use, daylight, nearby designs and the existing furniture envelopes influence placement and materials. Explicit finish overrides take precedence. Inferred programmes and the displayed furniture remain illustrative.
- For archived rooms, `roomTourData` updates the views while `roomGalleryData` retains the original building order and poses. Append `?rooms=original&atlas=1` to use those old poses with the current renderer. Newly generated scenes store their selected angles in `roomGalleryData` directly.
- Append `?lang=zh-Hans&room=BUILDING_ID` with a URL-encoded ID from `interiorIndex` to enter the matching floor. A featured room opens at the photograph. Other rooms start at the door. The URL never supplies coordinates.
- The **Minimap** opens on entry. Tap it to enlarge or shrink it. Press **M** or use the Minimap button to hide or reopen it. The mint dot and view cone reflect the position and heading of the frame on screen. Cream lines show walls, grey blocks show furniture, cyan strokes mark windows and the amber ring marks the door.
- Tap the distance row or press **Shift+M** to cycle between available destinations. These can include a nearby seating or display group, a window and the entrance. The dotted line and distance follow a verified walkable path and update as you move. You control the camera. Large floors use a separate triangulation of the inset floor, and every shortcut goes through the same collision check as a step.
- Inside, **WASD** and the arrow keys use a shorter stride than outdoors. **Shift** speeds up. The touch pad accepts sliding to the next direction while a second finger turns the view. Reduced motion disables acceleration and turn smoothing. Leaving a room closes the plan. On a phone, swiping across about two thirds of the viewport turns by roughly 90 degrees.

The base layout in the report remains the editing reference. New, unconfigured floors rank alternative placements before checking the usual clearances. On a complete floor, `scripts/room_space.py` finds large clear pockets in eligible zones, reserves door approaches and existing destination points, and tests a separate padded hole around each additional group. An explicit zone or furniture brief, a translated piece or a quiet hall suppresses these additions. Existing base furniture is never relocated during repackaging. The optional `roomDesignData[id].extension` supplies the extra pieces, stops and holes. Use `visit_layout(room, design)` in Python or `applyRoomDesign(layout, design)` in the gallery to inspect the live version.

The street entry stays at the door. Its heading and the gallery photographs are evaluated for first-step clearance, visibility after movement and the depth of the view after turning either way. These choices are made during packaging. They never rotate the player's view during a walk.

The renderer caches each room’s geometry for a visit. Light from windows, task lamps and ceiling fixtures is clipped against the room envelope and partitions. Highlights use a bounded set of nearby lights. A separate exterior pass removes geometry inside the room volume, including overlapping building parts on slopes. Openings still show the city.

## Inspect the indoor collection

The navigation test checks frame-rate independence, walls, holes, touch control, focus loss and routes. The rendering test runs the mesh generators with a stand-in canvas. Both tests accept a set of exported pages. Navigation replays straight, left and right walks with the same controller at archived and current camera positions. Rendering counts pairs of buildings with the same programme in one scene and compares their furniture inventories, fitted activities and material families. A repeated inventory or short walk is a diagnostic. WebKit supplies the actual browser captures.

```bash
node tests/check_room_guide.mjs
node tests/check_room_navigation.mjs temp_result/rooms/worlds/*.html
node tests/check_room_rendering.mjs temp_result/rooms/worlds/*.html
xcrun swiftc -parse-as-library scripts/check_cinema.swift -o temp_result/rooms/check
temp_result/rooms/check temp_result/rooms/frames --rooms --every --map-check temp_result/rooms/worlds/*.html
python -B scripts/review_interiors.py temp_result/rooms/worlds/*.html \
  --captures temp_result/rooms/frames --out temp_result/rooms/index.html \
  --bundle temp_result/rooms/interiors.zip
temp_result/rooms/check temp_result/rooms/browser --shelf temp_result/rooms/index.html
```

Use `--map-check` to sample the live marker at the projected player position for each entrance. Keep `--walk --weather --plan --link` tests in a separate capture folder. They drive a walk, turn the view, change conditions and drawing style, and verify the floor plan and local room links. Pass that folder to `review_interiors.py --walks` to include the four stages and measured path in the shelf. The shelf checks the starting view and tests the recorded positions against the walkable polygon. When the browser records collision substeps, the reviewer also checks each segment, reconciles the distance and draws the full path. Use `--card=N` to visit another zero-based card, or `--route` to test the street entrance and walk to a window and back when one is available. Use `--phone` for a narrow WebKit viewport and `--main --reduced` to exercise the main-thread fallback with reduced motion.

An optional `--before` folder takes the same `--rooms --every` output for an older edition. Add `--prior-worlds PATH` when that edition already contains a revised tour. The shelf checks building IDs, poses, weather and frame sizes before presenting each pair of entrance views. The separate `--fixed` manifest accepts four aligned stills for each comparison. Each record contains the Chinese scene name in `scene`, building `id`, capture `key`, `yaw`, `realisticStyle` and an array of four relative `images` ordered from baseline to third pass. Provide both styles with the frontal view followed by a 32-degree turn. Use captures with identical positions, angles, time, weather and viewport across all four stages.
