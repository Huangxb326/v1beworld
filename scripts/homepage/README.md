# VibeWorld homepage

Open [the homepage](../../docs/index.html) directly or serve the complete `docs/` directory as a static site. Use `?world=008&lang=zh-Hans` to start on a catalog entry. The supported locales are `en`, `zh-Hans` and `zh-Hant`. A new session starts in English. A valid `lang` parameter takes priority over a saved choice. Changing language updates the current address so that refreshing the page keeps that choice.

The horizontal reel, searchable atlas and small globe use `docs/worlds/catalog-data.js`. The selected player stays visible until the next scene paints. Rapid selections coalesce into one load. Use the arrows, swipe, or focus the reel and use the left and right keys. Changing the globe candidate takes effect when you confirm.

Open the numbered shot label to choose a director camera, overview or bird's-eye view. The viewer uses the export's crop and focus data when available. Other exports use their presets and a terrain-aware camera. **Enter world** opens **Overview** for every scene. Drag to rotate or zoom to explore. When a walkable surface is available, select **Walk** to enter first person. Returning home restores the preview shot.

**Full atlas** opens the current scene in place. The camera, walk, room route and weather stay live while the horizontal strip switches between views and interiors. Use the back arrow or browser Back to resume exploring. The address also opens as a standalone gallery over HTTP. A new visit can recover the selected director shot, named view, season and room. Exact player position and heading stay in memory for the live visit. The film link opens the standalone cinema.

Inside a building, the guide uses the rendered position and heading. Select the map to enlarge it or its destination strip to change the route. **Next room** cycles through the gallery's authored tour. Escape releases mouse look, collapses a large map, leaves the room or returns to the selected shot, according to the active state. The create dialog keeps separate editable prompts for the current place and a custom place.

## Optional sync from an offline library

The published site already includes its scenes and stills. If you have a separate library in `offline/VibeWorld/`, you can refresh the site from the repository root.

```sh
python -B scripts/homepage/catalog.py --from-offline
python -B tests/test_homepage.py
```

The sync matches the catalog by filename, checks original maps, navigation and room layouts before writing, and installs the same preview bridge in each copy. The self-contained HTML retains its cameras, lighting, weather, film, postcards, room designs, tours and floor plans. The source directory and ZIP remain unchanged. The homepage reuses the cover and second still in `docs/media/frames/`. The gallery produces other viewpoints on demand. Walkthrough recordings, comparison images and rendered postcard copies stay in the archive.

## Add or replace a catalog world

1. Put the standard interactive v14 gallery in `docs/worlds/` with a unique numeric suffix such as `_101.html`. Put the matching thumbnail in `docs/media/worlds/101.webp`.
2. Add its ID, file, size, region, kind and three localized entries to `docs/worlds/catalog-data.js` using the adjacent records as a guide.
3. Run the commands below in the project environment. The preparation script reads coordinates from each export's `sceneMeta`, installs the embedded preview and checks that authored data and navigation are preserved. It can be run again after replacing an export.

```sh
python -B scripts/homepage/catalog.py
python -B tests/test_homepage.py
```

Optional JPEG stills follow the names `docs/media/frames/101-opening.jpg` and `docs/media/frames/101-second.jpg`. Run the regular preparation command for new exports outside the offline collection.

The homepage uses `home.css`, `site.js`, `globe.js` and `translations.js`. Embedded galleries load `scene-preview.js` and `scene-preview.css` only when framed with `?embed=1`. The version query on `site.js` also versions the player URL and both preview files. Bump it in `docs/index.html` when these resources change.

The preparation command also refreshes the shared language menu and repairs missing or untranslated English place names, regions and canvas labels. It uses the English catalog name and place when needed. A separate tour can reuse a catalog translation only when its center and size match exactly one entry. The command preserves authored English labels, Chinese editions and source data. After changing the language menu, refresh both the catalog and the script version in `docs/index.html`.

New builds and imports both use `install_viewer` in `scripts/gallery.py`. It embeds `assets/gallery/viewer.css` and `viewer.js` in the self-contained HTML. Run `python -B scripts/homepage/catalog.py` after editing these assets. The sync also updates the viewer in existing featured exports and checks their named script blocks.

## Existing editorial editions

Run `python -B scripts/homepage/build.py` to rebuild only `docs/featured/044.html` from the corresponding catalog scene. Its film, café and atlas remain available. The [Tai O edition](../../docs/tai-o/index.html) retains its twilight cover and daylight link. Keep `docs/media/`, `docs/worlds/`, `docs/featured/` and `docs/tai-o/` together.

## Browser check

Try a street, a landscape and a world without camera presets on both wide and narrow screens. Check that the title, highlighted thumbnail, camera and URL change together. Resize the preview, advance to another shot, enter a world and return. Check focus, walking and rooms where available. Switch languages, search by place or number, cancel a globe selection and reopen a prompt after editing it.
