# Landforms in v1beworld

Prepare the exact square once with `scripts/world.py prepare`. Use the street renderer for a mixed place where
building façades, traffic and walkable entrances matter. It uses mapped shorelines, waterways, greenery and the terrain
surface for streets and buildings. Mapped cliffs, rock, scree, wetlands, glaciers and farmland receive ground colours.
Optional `landCover` colours are documented in [city configuration](city-json.md).

A tagged waterfall on a resolvable steep water surface can animate in the street renderer. At a mapped location where
coarse data smooths the drop, supply a source-guided `--shape work/shape.json`. Supply the river extent, lip, pool and
documented drop as needed. The shaped ground is shared across the street overview, walking and building entrances.
Fields keep the elevations in the source raster. Trace terrace steps from good imagery or surveyed elevations when the
data cannot resolve them. Omit inferred steps when there is no evidence for their shape.

Use a landscape configuration and `scripts/world.py build --focus landscape --work work` when the landform is the
main subject or needs the detailed water, rock, plants and visitors described below. It uses the same square and extract
and draws buildings as mapped volumes, surveyed models or site-specific add-ons.

## What the engine draws

- The ground: one continuous surface from the elevation grid, drawn with WebGL2 (with a canvas fallback). Light
  bands, cast shade from one fixed sun, sky and bounced light, a stipple, ink on folds and depth edges.
- Rock: hand-inked texture on steep faces, with wobbly bedding lines, cracks in patches, dotted lines and colour by bed.
  Sand: pebbles, ripples and patch outlines.
- Water: see-through over its bed, with a mirror reflection and streaks that run downstream along the OpenStreetMap
  centreline. Shores are reshaped so the land meets the water smoothly. Still water is pressed flat.
- Falls (when `terrain.foamReach` > 0): water that is steep and drops several metres becomes a falls; churn spreads
  downstream from it and mist puffs sit at its foot. A season's `flow` scales the foam and mist.
- Plants: trees in mapped woods (or `--scatter` on open ground), bushes along banks, with seasonal colour, blossom
  and bare winter trees.
- Visitors: crowds at OpenStreetMap viewpoints, walkers on nearby trails, rafts and kayaks on the river, tents at camp
  sites, boats on the sea. Distant figures are drawn as dots.
- Weather: engraving-style clouds with cast shadows, rain that falls from the clouds, snow, mist.
- Buildings: mapped footprints as simple blocks, or hand-built ones from an add-on or from `buildings3d.json`.

## The steps

1. **Agree the place and the size.** Any size works. Small plots (150-300 m) suit one feature
   seen close: a falls, a gorge with a railway, terraces, a town on a cliff. Large plots (1-2 km) suit landforms: a
   canyon bend, a peninsula. Detail is limited by the elevation data: 10 m in the USA, about 30 m elsewhere. Even 10 m
   data smooths a waterfall, a ledge or a narrow creek into a ramp: on a small plot expect to shape them (step 3b).

2. **Choose the elevation data.**
   - Default: Terrarium terrain tiles (AWS Open Data). USGS 3DEP 10 m in the USA, mostly SRTM 30 m elsewhere.
     terrain.py downloads them itself and caches them in `work/tiles/`.
   - `--copernicus tile.tif ...`: Copernicus GLO-30 GeoTIFFs (30 m, worldwide). The
     user downloads the tiles that cover the plot (Copernicus DEM on AWS Open Data or the Copernicus portal) and gives
     you the files.
   - `--dem a.tif,b.tif`: swissALTI3D 0.5 m tiles (Switzerland only, LV95).
   - `--geotiff a.tif ... --dem-source "Name of the data"`: any other elevation GeoTIFF in plain latitude/longitude
     (WGS84), such as national data converted with GDAL (`gdalwarp -t_srs EPSG:4326`); the first pixel's tie point is
     read as that pixel's centre. The name goes on the page.
   Use `world.py build --geotiff` for a north-up WGS84 raster covering the plot and its surroundings. For the other
   source formats, use the detailed terrain command below and pass the resulting scene to `world.py build --scene`.

3. **Make the scene.**
   The shared build handles ordinary landscape generation. To inspect the terrain before styling or use a specialised
   elevation source, generate the scene explicitly:

   `python3 SKILL_DIR/scripts/nature/terrain.py --plot work/plot.json --osm work/osm.json --grid 260 --out work/landscape.json`
   - `--size` (metres), `--rotate` (degrees, to fit the feature in the square), `--grid` (samples across; 200-260
     is typical; the cell is size/grid metres).
   - `--smooth` blurs the elevation by that many grid samples. By default it is about a third of the data's
     resolution in samples (at least .7), so 8 m data on a 1 m grid shows no facets; 0 keeps sharp, high-resolution data.
   - `--scatter shrub:22` adds illustrative plants on open ground where the map has none (kind:spacing in metres);
     `--tree-spacing 5.5` sets the spacing of trees in mapped woods.
   - `--sun X Y Z` sets the sun direction for the cast shade (plot coordinates). Pick the light that shows the
     landform best; the page uses the same sun.
   - `--level-water` flattens each lowland pool to its median level.
   - `--river-width 7` draws rivers that the map has only as a centreline as water 7 m wide. Without it a centreline
     becomes water only when the plot has no mapped water areas at all, so a creek feeding a mapped pool disappears.
   - `--shape work/shape.json`: shape what the data or the map gets wrong (step 3b).
   Use the extract made during preparation, which covers the final square. Read the
   summary line: relief, water share, shade share, land cover, lines (paths, washes, the river centreline), plants,
   named points, buildings.
   Check the scene from above: `python3 SKILL_DIR/scripts/nature/probe.py work/scene.json work/probe.png 3` draws a
   hillshade with water, paths, buildings and named points.

3b. **Shape what the data smooths away (`--shape`).** Look at the probe and a close render. If a falls is a ramp, a
   pool slopes, or a creek is missing, write `work/shape.json` and run terrain.py again with `--shape work/shape.json`:

   ```json
   {
     "add": [
       {"kind": "water", "line": "way/331523841", "width": 7},
       {"kind": "wood", "area": [[36.2551, -112.6990], [36.2556, -112.6984], [36.2549, -112.6979]]}
     ],
     "falls": [{"at": "node/602137131", "lip": "way/637891860", "pool": "way/47265071"}],
     "level": [{"area": "way/47265071", "z": "low"}]
   }
   ```
   A reference is `"way/<id>"` or `"node/<id>"` from `work/osm.json`, or a list of `[lat, lon]` points.
   - `add`: features the map lacks, drawn as illustrative and named so in the page's data note. `kind` is water, wood,
     scrub, grass, scree, rock, sand, wetland or glacier; give an `area`, or a `line` with a `width` in metres. Trace
     them from photos.
   - `falls`: a falls the data has smoothed away. `at`: the falls node (or point). `drop`: metres (default: the node's
     `height` tag). `lip`: the edge it drops over (a mapped cliff line; default: a line across the river at `at`,
     `width` metres long). `pool`: the pool it drops into (its level is read from the ground round it; or give
     `bottom`). Optional: `reach` (metres above the lip that are raised to the lip height, default 30), `rim` (extra
     height of the ground beside the lip), `foot` (metres of cliff foot below it, default 24). The river above is
     brought down to the lip without ever rising, the pool is levelled, and the river below never rises above the pool.
     terrain.py prints the levels it used: check them against a source (the falls height, the pool's elevation).
   - `level`: still water that must lie flat (a pool joined to a river, which the automatic levelling skips). `z` is a
     height in metres, `"low"` (the ground just round it: data often puts a bump on a pool) or `"median"`.
   For the engine to draw the falls, set `terrain.fallsAt`, `fallsDrop`, `foamReach` and `mistSpacing`.
   Increase `fallsDrop` when a tall fall should make foam and nearby rapids should stay plain.

4. **Research the place** as for a city (`references/research.md`, `references/seasons-occasions.md`), with the
   focus on the land: photos of the rock (colour, bedding, how it breaks), the water (colour in each season, where it
   is white), the plants (species, which shed, when they flower), the visitors (where people stand, which boats run,
   trails), the weather (wet and dry seasons, snow, mist). Park services, geological surveys and Wikipedia's climate
   tables are good sources. Every season note needs a page you read.

5. **Write `work/city.json`.** Use the [configuration reference](city-json.md) for shared fields. The release
   previews illustrate the treatment of different landforms.

   - [008 Duoyishu](../docs/worlds/v1beworld-duoyishu-rice-terraces_008.html) shows terraces.
   - [099 Perito Moreno](../docs/worlds/v1beworld-perito-moreno-glacier-ice-front_099.html) shows a dated ice-front reconstruction.

   What is different from a city's city.json (everything else, such as `name`, `region`, `seasons`, `months`,
   `cameras`, `views`, `legend`, `notes` and `credits`, works as in `references/city-json.md`):
   - `terrain`: the look of the ground. Rock colours from base to top (`rock`), ground colours (`ground`), bedding
     (`bed`, `banding`, `bedAlpha`, `levels`, `cuts`, `sandstone`, `karst`), the ink texture (`ink`, `inkMix`, `crease`,
     `creaseAlpha`, `crackAlpha`, `crackWidth`, `blockPx`, `blockVar`, `blockHue`, `blockInk`, `rockTan`, `stipple`,
     `sandInk`, `groundInk`, `edgeMetres`, `edgePixels`), faces (`facet` stays 0; `facetVar`, `slab`, `steep`, `turf`,
     `riparian`), shade (`castShade`, `deepAt`), shores and water (`shoreSlope`, `shoreReach`, `waterSmooth`, `reflect`,
     `calmStreaks`), falls (`fallsAt`, `fallsDrop`, `foamReach`, `mistSpacing`) and `pathWidth` (metres). Each key is
     read in `assets/nature/nature.js` as `TR.<key>`: search it to see exactly what it does. Change a few values at a
     time and render.
   - `palette`: `water`, `shallow`, `deep`, `waterInk`, `foam`, `scrub`, `grass`, `wood`, `bed`, `snow`, `path`,
     `road`, `shadow`, `light`. Read the water and rock colours from photos.
     A falls has its own colours: `fallsBody` (the water seen through the curtain), `fallsWhite` (the curtain's sheet)
     and `churn` (aerated water at the foot). Unset, they are a glassy turquoise; for white water like most falls set
     them pale (e.g. `#d6efea`, `#ffffff`, `#eef6f3`). With `terrain.fallsPalette: true` the water round a falls also
     takes `water`, `shallow` and `deep` (and a season's `water`) instead of its own turquoise.
   - `plants`: named plant kinds (`"like": "wood"` or `"conifer"` to start from a base kind) with `leaf` (crown colours
     of round trees), `springLeaf` (used in seasons with `blossoms: true`, with flowers when `flowering`), `bark`,
     `h` and `r` (height and crown radius in metres). Trees and bushes take them by name.
   - `labels`: `kinds` of named points to show (`peak`, `viewpoint`, `hut`, `waterfall`, `place`, `arch`), plus
     `hide`, `rename` (by name, or by OpenStreetMap id as `"node/<id>"` when two points share a name) and `extra`.
   - Season fields besides `id`, `label`, `icon` and `note`: `warm` and `cool` (light), `wet`, `wx` (`rain` or `snow`),
     `snow`, `snowline`, `ice`, `water` (water colour), `shadowColour`, `shade`, `depth`, `leaves: "bare"`, `blossoms`,
     `flow` (falls strength, 1 = normal), `clouds`, and:
     - `leafColours`: `{"<plant kind>": ["#hex", ...]}` (or `"*"` for every kind): the crowns' colours in this season,
       e.g. yellow ash in autumn.
     - `bushColours`: the riverside bushes' colour families in this season (each family is three tones, dark to light),
       e.g. brown in winter.
     - `crowd`: 0 to 1, the share of visitors and walkers shown (fewer in the cold or wet season).
     - `falls`: `{"body", "white", "churn"}`: the falls colours in this season (a muddy flood).
     The build prints a `note:` when two seasons would look the same; act on it.
   - `clouds` (true or a config), `mist` (`drift`), `visitors` (`viewpoints`, `trail`, `river`, `camps`, `sea`), `maxZoom` (times the home view; natural places allow a much closer look), `defaultSeason`.
   - `cameras`: `iso` and `bird` as in a city; add `rimReveal` and the Cinematic view glides from `iso` to it. A view
     with `"season"` switches to that season when chosen. A view with the id `boat` rides with a boat. In a camera,
     `x` and `y` are plot metres from the centre, `z` is metres above the lowest point of the plot (not above sea
     level), `yaw` and `pitch` are degrees, and `zoom` is the engine's scale (larger is closer; copy the scale of a
     similar camera in an example and adjust).
   - Credits: add the elevation dataset with the credit its licence asks for, beside OpenStreetMap.

6. **Build and check.**
   `python3 SKILL_DIR/scripts/world.py build --work work --scene work/landscape.json --config work/city.json --out v1beworld-<place>.html`
   (it refuses a season without a sourced note). Render it with the same script as a city:
   `node SKILL_DIR/scripts/render.mjs v1beworld-<place>.html --out shots --view iso,bird,<your views> --season <each id>`.
   Measure the speed: `node SKILL_DIR/scripts/nature/realfps.mjs file:///full/path/v1beworld-<place>.html` should
   print close to 30 (the cap) on a desktop.

## Add-ons (`life`)

A `life` entry in city.json adds hand-built things that the map does not have: houses, a train, terraces, people at
work. The included add-ons provide examples in code.
- `rice` (Sa Pa: `ricefarm.py` + `rice.js`), `railway` (Watarase: `gorge_rail.py` + `railway.js`), `tea` (Ishitera:
  `teafarm.py` + `tea.js`), `snowpark` (a winter park on a glacier: `snowpark.py` + `snowpark.js`), `furong` and `yulong`
  (Furong and the Yulong river near Guilin: `rivertowns.py`, plus `yulong.js`), `porec` (`porec.py`), `hut` and
  village (`settlement.py`).
- For a new place, write your own: `"life": "life.py"`, a file next to city.json with `populate(scene, osm_path)`
  (an add-on with no roofs, such as picnic tables and people, is drawn too).
  Build with `settlement.Model` (`from settlement import Model`): `m.ground(x, y)` is the terrain height,
  `m.transform(x, y, z, angle)` sets the origin, then `m.face(colour, points)`, `m.block(...)`, `m.house(...)` and
  `m.guest(u, v, h, kind, angle)` (a figure; `angle` is the way it faces, so a seated guest faces the table and its
  legs go under it). End with
  `scene['life'] = {'faces': m.faces, 'colours': m.colours, 'guests': m.guests}` and, for roofs, `scene['architecture'] = m.roofs`.
  Trace the buildings from photos and plans, never from memory.
- For surveyed 3D buildings, put `buildings3d.json` next to scene.json. `facades.py` fits illustrative
  windows and doors into them.

## Checklist

- The landform reads as itself from the home view: compare with photos from the same direction.
- No cut side of the block fills a close view: put low cameras inside the plot, not outside it.
- Water is where the map has it, with the colour photos show; dry washes are pale sand, never blue.
- A falls drops where the real one does, at its real height; the pool is flat. Read the page's data note (Field notes):
  it names the elevation data and its resolution, and says when heights were shaped or features added by hand.
- Falls are white where the real falls are, and nowhere else (raise `fallsAt` or `fallsDrop` if rapids turn white).
- Rock beds run level (or follow the real dip) and the colours match photos; nothing reads as a paper model or as stacked
  contour layers.
- Plants are the right kind and colour for each season; bare trees only where trees really shed.
- Visitors stand where people really go (viewpoints, trails, platforms), never in the water or on cliffs.
- Close up (zoom in on a trail, a table, a viewpoint): paths have crisp edges, a tree crown or bush in front hides the
  people behind it, and nobody shows through a table top, a wall or a roof. People are cut by the add-on faces in
  front of them only once they are drawn as figures, not as dots.
- Each season looks different on screen (water colour, flow, leaves, snow, light, weather), and each note is one sourced
  fact with a working link.
- The console has no `nature GL` warning (that means WebGL failed and the page fell back to flat colours), and
  `realfps.mjs` stays near 30.

## Engine notes

- In the shader strings in nature.js, never put a `//` comment at the end of a code line: it comments out the rest of
  the line, WebGL fails and the page silently falls back. Comments go on their own line.
- Water's normal buffer is blended with the bed, so fold ink runs on land only; depth-edge ink is off inside water.
- Overpass is often busy: terrain.py retries other servers and falls back to curl on SSL errors.
- The VibeWorld gallery handles panning and touch gestures in `assets/gallery/page.js`.
