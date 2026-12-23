# Translating interior furniture

Build a prepared street with `--interior-building OSM_ID --interior-report interior.json` to get the source layout. In `layouts`, find the building by `id`, then find the piece in its `furniture` array. Copy the furniture `id` and `source_position_m` into a version 1 edit file.

```json
{
  "version": 1,
  "edits": [
    {
      "building_id": "w123",
      "furniture_id": "bench-0123456789abcdef",
      "expected_position_m": [4.25, -1.8],
      "translation_m": [0.3, -0.15]
    }
  ]
}
```

Use the building and furniture values from your report. `expected_position_m` is the source footprint center. Both the center and the `[dx, dy]` displacement use the same scene axes and meters as the furniture `ring`. Each build applies the displacement to the generated source layout, so rebuilding with the same file yields the same placement. The ID derives from the source piece's kind and footprint and stays stable when the piece is moved or the furniture array is reordered.

```sh
python3 scripts/world.py build --work work --flat --interior-building w123 \
  --interior-edits interior-edits.json --interior-report interior.json --out world.html
```

Edits apply to the `furniture`, `finish`, and `complete` stages. Use distinct paths for the edit file, report, and HTML. Each piece stays within its source room with its original dimensions and orientation. The build checks the whole edit file for matching sources, clearances, and reachable doorways and furniture before writing output. The report and HTML contain the same furniture rings and updated `position_m` values. Pieces with a navigation goal show it as `access_point_m`. The walkable area and interior views use the resulting layout.
