# Cinema in the offline gallery

Both street and native landscape builds pass through `scripts/gallery.py`. Cinema uses the same canvas, simulation clock, weather states, projection and geographic inputs as Atlas. Each HTML page works independently of the optional screening room.

## Using a scene

- Use the arrows to move between local scenes and the full model. Drag the scene to take control. The Home key returns to the opening shot when the canvas has focus.
- **Play film** introduces the model with its local description, then visits the subject and its surroundings. Timing depends on the subject, the available camera travel and the change in scale. A wide automatic shot can lead into the close view. Near-duplicates stay available on the arrows and can be skipped during playback.
- The film can end with the subject under another existing condition. The player tests the actual change at the same camera pose and simulation time before displaying it. All conditions remain selectable manually. Rendering a new condition can add a short wait.
- The time control pauses motion, including the camera. Escape restores hidden controls, ends the current film or returns to Atlas. Finishing a film restores the previous shot, weather and play state. A drag, zoom or manual choice interrupts the sequence.
- The camera button opens a print preview of the current frame. **Save PNG** downloads a still at the rendered resolution with a margin, local title, condition, coordinates and data credits. The preview pauses the scene. Closing it releases the image URL and restores playback.
- **Atlas** opens the original views, source notes, style switcher and available walking or indoor controls. The scene and its thumbnails render locally.

The player respects the system preference for reduced motion. The scene opens paused in that mode. Explicit film playback then uses fixed shots without continuous camera movement or fades.

### Opening options

| URL query | Effect |
| --- | --- |
| `?lang=zh-Hans` | Open the simplified Chinese edition. Other choices are `zh-Hant` and `en`. |
| `?shot=2` | Select a one-based shot, including the final full model. |
| `?film=1` | Start the short film on opening. The atlas, explicit view and embed options take priority. |
| `?season=day` | Select an available condition by ID. |
| `?atlas=1` | Start in Atlas. |
| `?view=iso` | Open an atlas camera directly. |
| `?embed=1` | Keep the embedded atlas controls. |

Combine options with `&`. The [gallery configuration](city-json.md#cinema) controls the initial mode and authored shot order. A paused overview and an existing custom harbour presentation do not load the Cinema player.

## What the compiler and renderer do

1. **Find the subject.** The compiler starts with the supplied views and fills missing slots from the map. `scripts/framing.py` projects candidate angles onto terrain transects, tests visibility against the terrain and estimates tree crowns from species and height. It fits four screen proportions. If woodland hides a structure or mapped trail, it can raise the camera and frame a nearby landmark alongside the approach. The original camera remains available in Atlas.
2. **Keep the subject sharp.** The compiler saves up to twelve real points on the projected outline of a subject. The lens refits a strip through these points for the frame the worker actually returned, including its zoom, orientation and viewport. A default focus band handles free navigation and plots without a clear subject. The renderer can display the underlying frame when the lens is unavailable.
3. **Let conditions affect the surfaces.** A quiet basin uses its water depth, seasonal pigments, sky and local rock colours. A step in the height grid alone cannot give it rapids. Mapped channels retain their current and foam. Water polygons take priority over coincident strokes. Cast shadows, diffuse sky light, material normals and existing seasonal foliage rules affect the scene while the camera travels.
4. **Edit the film.** Version 3 of `directorData` carries movement and timing for each local view. `sequence.js` fits the motion to the viewport, limits travel near a subject's outline and keeps named views in order. The player compares two 40 × 26 samples of the framed subject before a possible final dissolve. A weak change can shorten the film. The check needs no network access, second clock or saved playback history.

The framing heuristics can miss the intended subject on a sparse plot or in dense vegetation. Compare the first two shots and the model. If necessary supply a more precise `city.views` camera and put its ID first in `director.views`. The renderer uses illustrative lighting, depth cues and a simplified reflected view. A change in brightness or contrast helps locate samples that deserve visual review.

## Repackage a trusted archive

Run these commands from the repository root. Replace the glob with a list of arbitrary trusted v14 interactive pages to work on a smaller collection.

```bash
python -B scripts/reframe.py docs/worlds/*_???.html --out temp_result/cinema/worlds
```

The command keeps the embedded data, authored scripts and relative navigation, and validates scene data, editions, original camera metadata, room references and indoor layouts before writing each file. It requires distinct filenames and separate input and output locations. The normal default is Cinema. Pass `--start atlas` to open the archived model first. The repackager preserves embedded code, so use it only with trusted local scenes. It has no network dependency.

## Compare real frames

On macOS, the WebKit checker blocks HTTP resources and runs the page from disk. These commands build an optional offline browser for the results.

```bash
mkdir -p temp_result/cinema
xcrun swiftc -parse-as-library scripts/check_cinema.swift -o temp_result/cinema/check-cinema
temp_result/cinema/check-cinema temp_result/cinema/frames --full --flow --motion temp_result/cinema/worlds/*.html
python -B scripts/review_cinema.py temp_result/cinema/worlds/*.html \
  --checks temp_result/cinema/frames --require-motion --inspect --out temp_result/cinema/index.html
```

The screening room uses relative links. Keep the checked pages and image directories together. Each individual scene remains a standalone HTML file. Use `--cover` with a scene filename stem or number to choose the first preview. Supply repeatable `--compare 'label=directory'` arguments to add older captures. Each directory contains a folder per page stem with `opening.png` or `atlas.png`.

Add `--bundle temp_result/cinema/worlds.zip` to the review command to create a separate portable copy. Extract the ZIP and open `index.html` to search, play and enter the interactive scenes offline. The bundle includes one cover per scene and the project licence. The full inspection history and the PNG exports stay in the review directory.

Use `--baseline previous/frames` to keep the earlier review group visible. Add `--compare 'Previous=previous/frames'` to see the actual pictures. Matching second shots, portrait frames and weather states stay selected across version changes. Hold the comparison button to see the earliest available version of the selected frame. The filmstrip shows the recorded order and duration. Its play link opens the scene directly in film mode.

The optional `--inspect` filter flags close views with less than 98% model coverage, opening luminance standard deviation below 15 on a 0–255 scale, or a mean absolute channel difference below 3 between matched conditions. The latter check samples the band between 20% and 63% of image height to avoid the captions. It also checks possible title overlap and whether the second landscape shot lost all projected face centres in that band. These are review prompts. A snowfield can have intentionally low contrast. A mesh can leave the centre to make room for water or a distant view. Geometric projection alone cannot establish that a feature is visible.

| Checker option | Coverage |
| --- | --- |
| No option | Opening frame and diagnostic JSON for every page. |
| `--pair` | Opening and last condition. |
| `--views` | Opening, second shot and alternate condition plus both local portrait shots. |
| `--titles` | Opening and title layouts at seven viewport sizes, including landscape phones and a portrait tablet. Use as a separate check. |
| `--atlas` | The original gallery, including available thumbnail loads. |
| `--full` | Opening, second shot, last condition, full model, two phone widths, hidden interface, atlas and return. |
| `--flow` | Deterministic steps through the film, camera movement, return, manual interruption and PNG decoding. Combine with `--full` for a portrait export. |
| `--motion` | Combine with `--full --flow` to collect start, middle and end samples of each local move in both orientations. Check the matched condition at the start and end of the final dissolve. Use `--require-motion` when building the screening room to verify both timelines. |
| `--reduced` | Simulate the reduced motion preference. |
| `--main` | Simulate a browser without Worker or OffscreenCanvas. |
| `--live` | Drive the rendering loop with real elapsed time from the host and log presentation intervals. Background WebKit can suspend animation callbacks. This mode verifies timing, without estimating device frame rates. |
| `--screening` | Open the screening room HTML, test filters and stage changes, load the thumbnails and launch a scene. |

When comparing batches, inspect changes in subject size, empty corners, clipped controls, cloud cover and weather readability. The checker catches script errors and empty frames. Review the art direction at full size as well.
