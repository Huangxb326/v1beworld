# VibeWorld

Generate a real street, harbour, neighbourhood or landscape as a single interactive HTML page. VibeWorld uses
OpenStreetMap for the place, elevation for the ground, and local research for architecture, nature and seasons.
Open the file offline to watch a short film, explore the map or walk through a building. VibeWorld opens in
English by default. Use the language menu to switch to Simplified or Traditional Chinese.

[Explore 100 worlds](https://huangxb326.github.io/v1beworld/) · [Browse the atlas](https://huangxb326.github.io/v1beworld/worlds/) · [Read the skill](SKILL.md)

## Install the skill

To use the skill in Codex or Claude Code, place `SKILL.md`, `LICENSE`, `README.md`, `scripts/`, `assets/` and `references/`
in a folder named `v1beworld` in your skills directory. Read [SKILL.md](SKILL.md) for the workflow. The original
[city](https://april-zhu.com/pocketcity) and [landscape](https://april-zhu.com/pocketnature) galleries are by April Zhu.

## Generate a world

Use Python 3.10+ with Shapely 2.1+ (GEOS 3.10+ for interiors), NumPy, SciPy and Pillow.
Browser checks use Node 22+ with Chrome or Chromium, or the existing Swift and WebKit tools on macOS.

```bash
python -B scripts/world.py prepare --place "Tai O, Hong Kong" --size 300 --drive left --work temp_result/tai-o
# Add the researched configuration at temp_result/tai-o/city.json.
python -B scripts/world.py build --work temp_result/tai-o --out v1beworld-tai-o.html
```

Prepare writes the map extract, the final square and its street geometry. Write a researched `city.json` in the working directory before building. See [city configuration](references/city-json.md)
and supply `--landmarks` for hand-built landmarks.
Interactive builds open in Cinema. Use **Play film** or append `?film=1` to open a short sequence paced to the actual subject. Drag to take control or use the camera to save a postcard. **Atlas** returns to the full model, references and exploration tools. You can set [the starting mode and shot order](references/city-json.md#cinema) in the gallery configuration.

Street builds generate walkable interiors by default. The gallery selects up to eight of this scene’s buildings. Opening the atlas renders their photographs locally. Switching between Realistic 3D and Illustration keeps the rooms and camera angles aligned. Select a photograph to enter its room at that viewpoint. Use WASD to move and drag to look. A live minimap opens as you enter. Select it to zoom, click the distance row or use Shift+M to change destinations, and press M to hide or show it. The [interior guide](references/interiors.md#revisit-an-exported-street) covers direct links and upgrading existing scenes. Use `--no-interiors` to omit them. A street scene can include water, forest, cliffs, fields and a resolved waterfall
on the same ground surface as the buildings.

Online place lookup tries Nominatim and Photon. If the Overpass servers cannot supply a complete extract, preparation
automatically requests an OpenStreetMap map API snapshot. You can also pass `--osm extract.json` or `--osm extract.json.gz`.
Both inline Overpass geometry and ways with referenced nodes are supported. Supply the centre and size or a prepared plot.

Real elevation is the default. Use `--geotiff` or `--terrain` to supply it locally. Use `--flat` for deliberately flat
street scenes or `--require-terrain` to fail when default elevation cannot be fetched. Realistic 3D and Illustration
use the same terrain. Prepared street scenes with relief grade carriageways, mapped footways with steep cross slopes,
and outdoor stairs by default. Roads and footways retain longitudinal grades and use shallow cross slopes. The stair
generator uses OSM `highway=steps`, a plausible `step_count` when available, and sampled landing elevations. It blends
the adjoining ground and uses the tread elevation for walking. Unresolved flights follow the terrain. Use
`--no-grade-roads`, `--no-grade-footways` or `--no-grade-stairs` to skip the corresponding pass.

Use a landscape configuration and `--focus landscape` when terrain is the primary subject.
[The landform guide](references/nature.md) covers high-resolution elevation, shaping and site-specific additions.

## Explore VibeWorld

Open [the homepage](docs/index.html) from a full checkout or serve the `docs/` folder as a static site.
Choose a world from the reel, search the atlas or select a place on the globe. Switch camera angles,
enter the scene or open the full atlas to explore the available views and rooms. You can also open
any of the [100 numbered HTML files](docs/worlds/) on its own.

The [homepage guide](scripts/homepage/README.md) covers adding a world and updating the preview player.
Generating a new world with the skill requires only the installation files listed above.

### Tai O after dark

In the [standalone Tai O scene](docs/tai-o/index.html), select **Guided walk** to follow the route from
Sun Ki Bridge into a stilt house. Use the speaker button to hear the harbour sounds and the wand to
preview weather and lighting changes. Select **Atlas** to explore the map and room gallery.

The [original daytime scene](docs/worlds/v1beworld-tai-o-sun-ki-bridge_004.html) is also available in the atlas.

### Local catalog checks

Run these checks from the full repository. They use the public catalog in `docs/worlds/` and work offline.

```bash
python -B scripts/check_examples.py
python -B tests/test_homepage.py
```

The first command checks all 100 scenes for consistent numbering, plot sizes, rendering modes, elevations
and room viewpoints. The second checks homepage links, localized entries and the embedded player.
On macOS, `python -B scripts/check_examples.py --webkit --id 004 --id 044` opens the selected files in WebKit
with external requests blocked. Omit the IDs to check all worlds.

## Reframe archived scenes

The street and landscape builders share the same camera compiler and player. You can also upgrade a set of trusted interactive v14 pages without fetching map data or regenerating their rooms.

```bash
python -B scripts/reframe.py docs/worlds/*_???.html --out temp_result/cinema/worlds
python -B scripts/check_examples.py --preview-dir temp_result/cinema/worlds
```

Each output HTML is independently portable. The published catalog stays in place. The [cinema guide](references/cinema.md) covers camera selection, portrait framing, condition changes and PNG export. Its offline screening room includes matched comparisons and a filmstrip in playback order.

## Development tests

Run from the repository root with the dependencies listed above. Use Node 22+ for the player and navigation checks.

The offline suite generates small map and elevation inputs to check road and footway grading, stairs, crossings,
terrain shaping, and indoor and outdoor navigation.

```bash
mkdir -p "$PWD/temp_result/regression/tmp"
TMPDIR="$PWD/temp_result/regression/tmp" python -B -m unittest discover -s tests -v
node tests/check_cinema.mjs
node tests/check_room_guide.mjs
node tests/check_room_navigation.mjs docs/worlds/*_???.html
node tests/check_room_rendering.mjs docs/worlds/*_???.html
```

The optional online check simulates an unavailable Nominatim lookup and tests the Photon fallback and map fetching
against the live services. The offline suite skips this check by default.

```bash
mkdir -p "$PWD/temp_result/photon-fallback/tmp"
TMPDIR="$PWD/temp_result/photon-fallback/tmp" V1BEWORLD_LIVE_PHOTON=1 \
  python -B -m unittest discover -s tests -p test_fetch_osm.py -v
```

## Credits

Original Pocket City and Pocket Nature by April Zhu. The drawing kit builds on Colorfigures and iso-glow, which
build on Tolga Cohce's iso-figure (MIT). Map data © OpenStreetMap contributors (ODbL). The examples credit the
elevation datasets they use. The skill is licensed under PolyForm Noncommercial 1.0.0. See [LICENSE](LICENSE) and
[April Zhu's contact page](https://april-zhu.com/#contact) for commercial use.
