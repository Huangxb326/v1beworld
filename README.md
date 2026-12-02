# VibeWorld

Generate a real street, harbour, neighbourhood or landscape as a single interactive HTML page. VibeWorld uses
OpenStreetMap for the place, elevation for the ground, and local research for architecture, nature and seasons.
The finished file opens offline in the v14 atlas, with an English, Simplified Chinese and Traditional Chinese interface.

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
Street builds generate walkable interiors by default. The gallery selects up to eight of this scene’s buildings. Opening the page renders their photographs locally. Switching between Realistic 3D and Illustration keeps the rooms and camera angles aligned. Select a photograph to enter its room at that viewpoint. Use `--no-interiors` to omit them. A street scene can include water, forest, cliffs, fields and a resolved waterfall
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

[Open the interactive VibeWorld gallery](https://huangxb326.github.io/v1beworld/).

The project homepage features ten selected scenes. [Browse all 100 worlds](https://huangxb326.github.io/v1beworld/worlds/)
or download a scene file from [the offline collection](docs/worlds/) and open it in a browser.

### Local catalog checks

The full developer catalog uses `v1beworld-100-prompts.md` and the numbered HTML files in `preview/`.
In a development workspace with both inputs, run the catalog check or the macOS WebKit check:

```bash
python -B scripts/check_examples.py
python -B scripts/check_examples.py --webkit --id 004 --id 044
```

The catalog check verifies numbering, plot sizes, rendering modes, elevations and room viewpoints.
WebKit blocks external resource requests and checks the views and available rooms. Without `--id`, it runs
against all 100 pages. Temporary browser output goes to `temp_result/acceptance/` and is removed after use.

## Development tests

In the original development workspace, use the Conda environment `b1n` and keep test output under `temp_result/`.
Run Git or install software in that workspace only when explicitly authorized by the workspace owner.

The offline suite generates small map and elevation inputs to check road and footway grading, stairs, crossings,
terrain shaping, and indoor and outdoor navigation.

```bash
mkdir -p "$PWD/temp_result/regression/tmp"
TMPDIR="$PWD/temp_result/regression/tmp" python -B -m unittest discover -s tests -v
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
