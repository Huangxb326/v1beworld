"""Export the featured world for the public home page without changing the atlas."""
from pathlib import Path
import sys

PROJECT = Path(__file__).resolve().parents[2]
DOCS = PROJECT / "docs"
sys.path.insert(0, str(PROJECT / "scripts"))
from homepage.catalog import EMBED, embedded
from gallery import write_gallery
from reframe import Blocks, check_preserved, reframe


# A direct visit is a self-contained Cinema/Atlas. Only the home page's embed
# loads the controller, just as the original gallery preview did.
PREVIEW = """<script>
// The wider view fits the triangular junction into a landscape frame.
if (EMBEDDED || params.get('view') === 'interchange') {
  Object.assign(cameras.interchange, { x: 0, y: -5, z: 0, pitch: 42, zoom: 1.08 });
  if (view === 'interchange') {
    goal = { ...cameras.interchange };
    camera = { ...goal };
  }
}
</script>""".replace("EMBEDDED", EMBED)


def build():
    source, = (DOCS / "worlds").glob("*_044.html")
    page = reframe(source)
    blocks = Blocks(page)
    views = {view["id"] for view in blocks.data("cityData").get("views", [])}
    rooms = blocks.data("roomTourData")
    if "interchange" not in views or not any(room["type"] == "cafe" for room in rooms):
        raise ValueError("Expected the interchange and a walkable café in the feature")
    prefix, end, suffix = page.rpartition("</body>")
    if not end:
        raise ValueError("Missing gallery end")
    page = embedded(prefix + PREVIEW + "\n" + end + suffix)
    check_preserved(blocks, Blocks(page))
    output = DOCS / "featured" / "044.html"
    write_gallery(output, page)
    print(f"{output.relative_to(PROJECT)} · {len(blocks.data('interiorIndex'))} interiors")


if __name__ == "__main__":
    build()
