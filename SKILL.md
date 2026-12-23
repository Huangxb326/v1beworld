---
name: v1beworld
description: Build a real street, neighbourhood, landmark or landscape as one interactive offline HTML page. VibeWorld combines OpenStreetMap, elevation data and sourced local details. It can show buildings and walkable interiors alongside rivers, coastlines, woods, cliffs, waterfalls and terraces.
---

# VibeWorld

Build one square of a real place. Real elevation is the default. A street scene can include natural features alongside
buildings, traffic and optional walkable interiors. A landscape-focused scene uses the landform renderer for detailed
terrain, water, rock, vegetation and visitors. Both use the same plot and map extract. The v14 atlas opens in English, with Simplified and Traditional Chinese available in the masthead.

## Prepare the plot

Use Python 3.10+ with Shapely 2.1+, NumPy, SciPy and Pillow. Walkable interiors use constrained Delaunay
triangulation and require GEOS 3.10+. Node 22+ with Chrome or Chromium supports render checks. On macOS, `scripts/check_examples.py --webkit`
uses the existing Swift and WebKit. Network access is needed for fresh map data and elevation tiles. A local map extract,
elevation GeoTIFF or prepared elevation grid supports offline builds.

```bash
python3 SKILL_DIR/scripts/world.py prepare --place "Gion, Kyoto" --size 200 --drive left --work work
```

- Use a place name or coordinates and a square size in metres. The default is 200 m. Place lookup tries Nominatim and
  Photon. Map requests fall back from Overpass to the OpenStreetMap bounding-box API. Inspect the returned place and
  frame, especially after a geocoder switch. Use `--osm existing.json` or a compressed `.json.gz` snapshot to rebuild
  offline, and `--plot plot.json` to reuse the exact frame.
- Open `work/plot-preview.svg` when the plot is generated. Keep specified landmarks whole with `--keep "Name;Other name"`.
  Inspect the square for important buildings and natural features. For a fixed centre, use `--slide 0` with an explicit
  `--rotate`. If the requested feature cannot fit, show the bounds and the needed scale.
- `--green-open 9` fills gaps shown as gardens in photos with trees about 9 m apart. `--bank-trees 7` adds photographed
  rows of trees along water. Reuse the final plot and the matching `work/osm.json` for all subsequent work.

## Research and configure

- Use photographs of the exact place and published plans or elevations. Follow [building and street research](references/research.md)
  and [seasons and occasions](references/seasons-occasions.md). Keep the pages you read in `work/sources.md`. Record what
  is mapped, measured, reconstructed or illustrative.
- For a street scene, use [city configuration](references/city-json.md). Group ordinary
  buildings by local type and hand-build each important landmark in `work/landmarks.js` with [the landmark kit](references/landmarks.md).
- Write place copy for all three languages in a sibling `gallery.json`. Translate the place introduction, camera titles, conditions, sources and reconstruction notes using the same local evidence. The [gallery configuration](references/city-json.md#gallery-text) shows the fields.
- For landscape and mixed scenes, read [landforms](references/nature.md). The map supplies water, beaches, greenery and
  trees. Mapped rock, scree, wetlands, glaciers and fields add ground surfaces. A mapped waterfall needs elevation that
  resolves the drop or source-guided shaping. Record any adjustments and missing details.
- Use [walkable interiors](references/interiors.md) for street builds by default. Check the outdoor approach, door sill, window grade,
  indoor level and collision for each building.

## Build and check

```bash
python3 SKILL_DIR/scripts/world.py build --work work --config work/city.json --landmarks work/landmarks.js --out v1beworld-place.html
node SKILL_DIR/scripts/render.mjs v1beworld-place.html --out shots --view iso,bird --season spring,summer
```

- Terrarium elevation is sampled in the final plot's coordinates. Use `--geotiff` for a local north-up WGS84 GeoTIFF,
  `--terrain` for a previously sampled grid matching a street plot, or `--cached-only` to avoid downloading tiles.
  Credit a local GeoTIFF with `--source` and `--source-url`. In the source notes, distinguish raster spacing from scene grid spacing.
- `--focus street` keeps street geometry, buildings and walkable interiors in a mixed scene. With a landscape configuration,
  `--focus landscape` builds detailed natural water, terrain shading and visitors on the same prepared plot. Auto selects
  street for a configuration with `styles`, and landscape for a landscape configuration or existing landscape scene.
- `--flat` makes a flat street reference. `--require-terrain` makes missing elevation a build error. Ordinary street builds
  with unavailable elevation show a flat preview and record the gap in the source notes. Illustration and Realistic 3D
  share the terrain and object placement. Check the same hillside view in both styles.
- `--interior-building OSM_ID` restricts generation to selected buildings. Use `--no-interiors` to omit rooms or
  `--overview-only` for a paused street overview. Verify a clickable entrance and room in each style.
- Prepared street builds with relief grade carriageways, mapped footways with steep cross slopes, and outdoor steps
  by default. Roads and footways retain longitudinal grades with shallow cross sections. Plausible mapped stairs get
  horizontal treads and risers, with map counts taking priority. Bridges and water crossings retain separate deck
  profiles. Use `--no-grade-roads`, `--no-grade-footways` or `--no-grade-stairs` to skip a pass. Walk the stairs and
  inspect footways, junctions and entrances in both styles. Compare both banks in mixed waterfall scenes.
- Standard interactive builds open in Cinema. Inspect the opening shot on a wide and a narrow screen, play the sequence and check the main subject in a second available condition. The [cinema guide](references/cinema.md) covers local checks. Use Atlas for the full model, references and walking. Set `director.start` to `atlas` in the gallery configuration if the user wants the model first.
- The right-hand interior gallery photographs up to eight different enterable buildings in this scene. On mobile it becomes a horizontal strip below the panorama. The browser renders the thumbnails offline from the embedded rooms when the atlas opens. Both styles and the click-through visit use the same camera pose. A scene with fewer rooms shows the available rooms. The gallery disappears when there are none.
- Check several thumbnails against the rooms they open. Switch rendering style in the overview and inside a room, return to the overview, and check the mobile strip. Write new outputs to a fresh destination when keeping earlier previews.
- Deliver the single HTML and a short summary of the actual plot, landmarks, landforms, sources and illustrative details.

## Checklist before you deliver

- No famous building is cut by the plot edge; every one inside is a hand-built landmark that matches its photos.
- Landmarks look right from every side: render at least six yaws and one high view; a tower or wing drawn over its
  neighbour means the parts overlap or were not ordered with `planOrder`.
- Towers and other hand-built boxes show their near faces, not a hollow V of their far walls (rings through `ccw`).
- Every hand-built level is closed on top: from the Bird's-eye view no tower, cornice or drum shows the street through
  an open shaft. Every landmark actually appears: one that throws while building simply vanishes, so find each one in
  a close render.
- Nobody stands in the water or inside a building (`standable`); boats sit in water, not on the quay.
- Night scenes (`night: true` on an occasion, for evening events such as lights, bonfires, processions): lit windows,
  lamps and decorations read as lit, and everything else is dusk, not black.
- Roofs: the right form for the place (flat, gabled, hipped, tiled, slate, metal) and ridges running the right way
  (e.g. parallel to the street for Kyoto machiya and Dutch canal-house fronts turned gable-on: check photos).
- Heights look right against photos; unmapped buildings use the typical storey count for their street.
- Ground floors read as the street really is: shopfronts where there are shops, with real shop names from the map
  where they exist; lattice, shutters, arcades, stoops or walls where there are not.
- Street furniture, paving, lamps, vehicles (types, colours, taxis, plate colours) and driving side match the place.
- Colour: the page should feel like the place on a clear day. If it reads grey or washed out, check photos for wall,
  shutter, roof and awning colours and the greenery you are missing; leaves and grass are clearly green, never
  grey-green (`scripts/vivid.py` lifts a dull city.json). Never paint a place brighter than its photos, nor duller.
- Water and green: the water colour is read from photos (the engine adds the wash, reflections and ripples); boats,
  trees in woods and gardens match the place (boat types and colours, tree species, which ones shed their leaves).
- Paving: squares and pavements use the style the place really has (`paving.style`: slabs, ishidatami, tiles), not a
  bare grid.
- Each season or weather regime looks different on screen, by more than the crowd (leaves where trees shed them, light,
  ground, rain or snow, clothing, café tables, boats); a mild evergreen coast gets two or three chips, not four. Each
  occasion shows its decorations and crowd. Seasonal notes are one sourced fact each, short, with a working link.
- Roads, banks, buildings and walkable entrances align on sloped ground.
- The page turns smoothly in Orbit. Hundreds of trees are fine (crowds of trees are drawn lighter by
  themselves); thousands of hand-built parts in `landmarks.js` are not: merge faces that share a colour.
- No page errors in the render output; the page opens straight from disk.
- Text on screen states only what a named source says; everything else is listed as illustrative in the source notes.

## Rules that keep the style

- Draw from references, never from memory. Real objects only (no abstract state cubes or icons in the scene).
- Use local facade materials, roofs and indoor finishes to express the region. The kit supplies lighting, shadows and motion.
  Illustration and landscape scenes use the kit's flat colours and fine ink.
- People are small figures; no portraits, no likenesses, no recognisable individuals.
- Credit the data: OpenStreetMap (ODbL) is already in the footer and source notes; add any other dataset you used
  (tree registers, 3D building data) to `credits` and `notes`.
- If the place is sensitive (a site of conflict, a disaster, a place of worship during prayer), keep it respectful:
  everyday street life, no staged events.

## Files

- `scripts/world.py` is the shared entry point. `fetch_osm.py`, `plot.py`, `prep.py`, `city_terrain.py`, `world_landscape.py`
  and `build.py` handle street scenes. `render.mjs` checks pages in a browser. `vivid.py` enriches colour for comparison
  with photographs.
- `assets/kit/` contains the shared projection, models, figures, foliage and rendering. `assets/gallery/` contains
  the v14 page, Cinema, language strings and room photograph renderer. `scripts/gallery_rooms.py` chooses the indoor cameras.
- `scripts/director.py` compiles exterior shots from the scene. `scripts/reframe.py` packages trusted v14 archives in a separate folder. `scripts/check_cinema.swift` and `scripts/review_cinema.py` verify and compare exports.
- `scripts/nature/` contains landscape preparation, shaping, packaging and add-ons. `assets/nature/` contains the renderer.
- In a full checkout, the [release preview checks](README.md#local-catalog-checks) validate the 100 scenes in
  `docs/worlds/`. The skill can generate new scenes without the website or its catalog.

Licence: PolyForm Noncommercial 1.0.0 (see LICENSE). Map data is under the OpenStreetMap ODbL. Original project by April Zhu.
