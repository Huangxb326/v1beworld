"""Check the published homepage and its links without contacting map services."""
from html.parser import HTMLParser
import json
from pathlib import Path
import sys
import unittest
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
sys.path.insert(0, str(ROOT / "scripts"))
from homepage.catalog import OFFLINE, HOOK, LANGUAGE, PHOTO_GUARD, ROOM_LINK, embedded, parse_catalog
from gallery import ASSETS, HAN, editions_for, install_viewer, json_block
from reframe import Blocks, check_preserved, upgrade_language


class Homepage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.elements = {}
        self.links = []
        self.worlds = {}
        self.feed((DOCS / "index.html").read_text(encoding="utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if "data-start" in attr:
            self.start = attr["data-start"]
        if "id" in attr:
            if attr["id"] in self.elements:
                raise ValueError(f"Duplicate homepage id {attr['id']}")
            self.elements[attr["id"]] = attr
        if tag == "article" and "data-id" in attr:
            self.worlds[attr["data-id"]] = attr["data-kind"]
        for name in ("src", "href", "data-src"):
            if name in attr and not urlsplit(attr[name]).scheme:
                self.links.append(urlsplit(attr[name]))


class HomepageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.page = Homepage()
        catalog = (DOCS / "worlds/catalog-data.js").read_text(encoding="utf-8")
        cls.catalog = parse_catalog(catalog)

    def test_catalog_rejects_ambiguous_ids_and_nonlocal_files(self):
        first = self.catalog[0]
        for records in ([first, first], [dict(first, file='../' + first['file'])],
                        [dict(first, file=self.catalog[1]['file'])], [dict(first, en=None)],
                        [dict(first, en=dict(first['en'], place='港区'))]):
            with self.assertRaises(ValueError):
                parse_catalog('const CATALOG_WORLDS = ' + json.dumps(records) + ';')

    def test_generated_canvas_uses_the_localized_name(self):
        city = {"name": "港口", "region": "海岸"}
        locales = {"en": {"name": "São Luís", "region": "Maranhão, Brazil"},
                   "zh-Hant": {"name": "海港"}}
        config = {"sourceLocale": "zh-Hans", "locales": locales}
        editions = editions_for(city, config, False, {})
        self.assertEqual(editions["en"]["scene"], "Interactive model · São Luís")
        self.assertEqual(editions["zh-Hant"]["scene"], "互動式微縮模型 · 海港")
        self.assertEqual(editions["zh-Hans"]["name"], city["name"])
        locales["en"]["scene"] = "Explore the waterfront"
        self.assertEqual(editions_for(city, config, True, {})["en"]["scene"], locales["en"]["scene"])
        fallback = editions_for(city, {}, False, {})["en"]
        self.assertEqual((fallback["name"], fallback["region"], fallback["scene"]),
                         ("Interactive model", "", "Interactive model"))

    def test_condition_citations_keep_translations_and_links(self):
        url = "https://example.org/forecast"
        city = {"name": "Bay", "seasons": [{"id": "wind", "label": "Wind",
                "note": {"source": "气象局", "url": url}}],
                "occasions": [{"id": "tide", "label": "Tide",
                "note": {"source": "Port Authority", "url": url}}]}
        locales = {"en": {"conditions": {"tide": {"source": "Port 港口"}}},
                   "zh-Hans": {"conditions": {"wind": {"source": "气象局"}}}}
        editions = editions_for(city, {"locales": locales}, False, {})
        for note in editions["en"]["conditions"].values():
            self.assertEqual((note["source"], note["url"]), ("Source", url))
        self.assertEqual(editions["zh-Hans"]["conditions"]["wind"]["source"], "气象局")
        self.assertEqual(city["seasons"][0]["note"]["source"], "气象局")
        self.assertEqual(locales["en"]["conditions"]["tide"]["source"], "Port 港口")

        # A legacy partial translation inherits its source from cityData.
        notes = editions["en"]["conditions"]
        del notes["wind"]["source"]
        notes["tide"]["source"] = "Port Authority"
        old = (json_block("cityData", city) + json_block("editions", editions)
               + '<script>' + (ASSETS / "edition.js").read_text(encoding="utf-8") + '</script>')
        page = upgrade_language(old)
        imported = Blocks(page)
        self.assertEqual(imported.data("cityData"), city)
        result = imported.data("editions")["en"]["conditions"]
        self.assertEqual(result["wind"], {**notes["wind"], "source": "Source"})
        self.assertEqual(result["tide"], notes["tide"])
        self.assertEqual(upgrade_language(page), page)

    def test_published_condition_links_use_english_labels(self):
        for path in DOCS.glob("*/*.html"):
            blocks = Blocks(path.read_text(encoding="utf-8"))
            if "editions" not in blocks.items:
                continue
            city = blocks.data("cityData")
            conditions = blocks.data("editions")["en"]["conditions"]
            for state in city.get("seasons", []) + city.get("occasions", []):
                note = {**(state.get("note") or {}), **conditions.get(state["id"], {})}
                if note.get("url") and note.get("source"):
                    self.assertNotRegex(note["source"], HAN, f"{path.name} / {state['id']}")

    def test_import_localizes_legacy_labels_once_without_changing_other_editions(self):
        editions = {"en": {"name": "Harbour", "region": "港区", "scene": "Model · 港口"},
                    "zh-Hans": {"name": "港口"}, "zh-Hant": {"name": "海港"}}
        old = (json_block("editions", editions) + '<span data-i18n="region">港区</span>'
               '<canvas id="fig" tabindex="0" aria-label="Model · 港口"></canvas>'
               '<script>' + (ASSETS / "edition.js").read_text(encoding="utf-8") + '</script>')
        entry = {"en": {"name": "Pier & Bay", "place": "North & South"}}
        new = upgrade_language(old, entry)
        result = Blocks(new).data("editions")
        self.assertEqual(result["en"], {"name": "Harbour", "region": "North & South",
                                        "scene": "Interactive model · Pier & Bay"})
        self.assertIn('aria-label="Interactive model · Pier &amp; Bay"', new)
        self.assertIn('>North &amp; South</span>', new)
        for locale in ("zh-Hans", "zh-Hant"):
            self.assertEqual(result[locale], editions[locale])
        self.assertEqual(upgrade_language(new, entry), new)
        with self.assertRaisesRegex(ValueError, "editions"):
            check_preserved(Blocks(new), Blocks(new.replace("Harbour", "Changed")))

    def test_relative_links_work_from_disk(self):
        for link in self.page.links:
            with self.subTest(url=link.geturl()):
                if link.path:
                    target = (DOCS / link.path).resolve()
                    self.assertIn(DOCS, target.parents)
                    self.assertTrue(target.is_file())
                elif link.fragment:
                    self.assertIn(link.fragment, self.page.elements)

    def test_home_feature_uses_the_same_catalog_as_the_reel(self):
        preview = urlsplit(self.page.elements["feature-scene"]["data-src"])
        direct = urlsplit(self.page.elements["enter"]["href"])
        self.assertEqual(preview.path, direct.path)
        self.assertEqual(parse_qs(direct.query), {"atlas": ["1"], "view": ["iso"]})
        self.assertEqual(parse_qs(preview.query), {"embed": ["1"]})
        start = next(w for w in self.catalog if w["id"] == self.page.start)
        self.assertEqual(preview.path, "worlds/" + start["file"])
        atlas = urlsplit(self.page.elements["open-world"]["href"])
        self.assertEqual(atlas.path, direct.path)
        self.assertEqual(parse_qs(atlas.query), {"atlas": ["1"]})
        self.assertEqual(self.page.elements["next-shot"]["aria-controls"], "storyboard")
        self.assertIn("hidden", self.page.elements["storyboard"])

    def test_editorial_links_still_open_the_original_rooms(self):
        direct, = [link for link in self.page.links if link.path.startswith("featured/") and "room" in parse_qs(link.query)]
        source = next(w for w in self.catalog if w["id"] == Path(direct.path).stem)
        original = Blocks((DOCS / "worlds" / source["file"]).read_text(encoding="utf-8"))
        source_html = (DOCS / direct.path).read_text(encoding="utf-8")
        self.assertIn(HOOK, source_html)
        featured = Blocks(source_html)
        check_preserved(original, featured)
        room = parse_qs(direct.query)["room"][0]
        cafes = [r["id"] for r in featured.data("roomTourData") if r["type"] == "cafe"]
        self.assertEqual(room, cafes[0])
        self.assertIn("interior-" + room, featured.items)
        self.assertIn(room, [e["id"] for e in featured.data("sceneData")["indoorEntrances"]])
        self.assertIn("interchange", [v["id"] for v in featured.data("cityData")["views"]])

    def test_collection_and_random_pool(self):
        files = [world["file"] for world in self.catalog]
        self.assertGreaterEqual(len(files), 100)
        self.assertEqual(len(set(files)), len(files))
        self.assertEqual(len({w["id"] for w in self.catalog}), len(files))
        self.assertEqual(len(self.page.worlds), 9)
        for number, kind in self.page.worlds.items():
            self.assertIn(kind, ("street", "landscape"))
            self.assertIn(f"media/places/{number}.jpg", [link.path for link in self.page.links])
            self.assertTrue(any(name.endswith(f"_{number}.html") for name in files))

    def test_all_worlds_support_the_same_reel_and_globe(self):
        for world in self.catalog:
            number = world["id"]
            with self.subTest(world=number):
                self.assertTrue(world["file"].endswith(f"_{number}.html"))
                self.assertTrue((DOCS / "media/worlds" / f"{number}.webp").is_file())
                if world.get("stills"):
                    for shot in ("opening", "second"):
                        self.assertTrue((DOCS / "media/frames" / f"{number}-{shot}.jpg").is_file())
                for locale in ("en", "zh-Hans", "zh-Hant"):
                    for field in ("name", "place", "description"):
                        self.assertTrue(world[locale][field])
                page = (DOCS / "worlds" / world["file"]).read_text(encoding="utf-8")
                blocks = Blocks(page)
                meta = blocks.data("sceneMeta")
                english = blocks.data("editions")["en"]
                for field in ("name", "region", "scene"):
                    self.assertTrue(english[field].strip())
                    self.assertNotRegex(english[field], HAN)
                self.assertTrue(upgrade_language(page, world) == page)
                self.assertEqual(world["center"], [meta["lon"], meta["lat"]])
                self.assertIn(LANGUAGE, page)
                self.assertTrue(ROOM_LINK in page or "if(requestedRoom)" in page)
                self.assertEqual(page.count(HOOK), 1)
                self.assertEqual(page.count("<!-- vw-viewer -->"), 1)
                self.assertIn("<script data-site>", page)
                self.assertIn(PHOTO_GUARD, page)
                self.assertEqual(embedded(page), page)

    def test_single_file_viewer_upgrade_is_repeatable_and_preserves_scene_scripts(self):
        for kind in ("landscape", "street"):
            world = next(w for w in self.catalog if w["kind"] == kind)
            page = (DOCS / "worlds" / world["file"]).read_text(encoding="utf-8")
            standalone = install_viewer(page)
            self.assertNotIn("<script data-site>", standalone)
            for file in ("viewer.css", "viewer.js"):
                self.assertEqual(standalone.count((ASSETS / file).read_text(encoding="utf-8")), 1)
            self.assertTrue(standalone == install_viewer(standalone))
            self.assertTrue(embedded(standalone) == page)
            self.assertTrue(Blocks(standalone).items == Blocks(page).items)
            self.assertEqual(Blocks(standalone).navigation, Blocks(page).navigation)
            with self.assertRaises(ValueError):
                install_viewer(standalone.replace("<!-- /vw-viewer -->", ""))

    @unittest.skipUnless((OFFLINE / "worlds").is_dir(), "Optional local offline library")
    def test_offline_player_data_and_both_stills_reach_the_homepage(self):
        catalog = {w["file"]: w for w in self.catalog}
        exports = list((OFFLINE / "worlds").glob("*_[0-9]*.html"))
        self.assertTrue(exports)
        for source in exports:
            with self.subTest(world=source.name):
                world = catalog[source.name]
                number = world["id"]
                page = (DOCS / "worlds" / source.name).read_text(encoding="utf-8")
                localized = upgrade_language(source.read_text(encoding="utf-8"), world)
                self.assertTrue(embedded(localized) == page, source.name)
                data = Blocks(page)
                self.assertTrue(data.data("directorData")["shots"])
                self.assertIn("cinema?.preview", page)
                if "interiorIndex" in data.items and data.data("interiorIndex"):
                    self.assertTrue(data.data("roomTourData"))
                    self.assertIn("function createRoomGuide(", page)
                    self.assertIn("stage.onPreviewEscape", page)
                self.assertTrue(world.get("stills"))
                for shot, asset in [("opening", OFFLINE / "media/covers" / (number + ".jpg")),
                                    ("second", OFFLINE / "media/cinema" / number / "final/second.jpg")]:
                    published = DOCS / "media/frames" / f"{number}-{shot}.jpg"
                    self.assertTrue(asset.read_bytes() == published.read_bytes(), published.name)

    def test_prepare_new_export_is_repeatable_and_rejects_unknown_players(self):
        player = "<body><script>if (!photographs) { start(); }\nshowEdition('en');\n\n</script>\n</body>"
        page = embedded(player)
        self.assertEqual(page.count(HOOK), 1)
        self.assertIn(PHOTO_GUARD, page)
        self.assertIn(LANGUAGE, page)
        self.assertEqual(page.count(ROOM_LINK), 1)
        self.assertEqual(embedded(page), page)
        with self.assertRaises(ValueError):
            embedded("<body></body>")


if __name__ == "__main__":
    unittest.main()
