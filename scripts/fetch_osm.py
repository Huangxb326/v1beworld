#!/usr/bin/env python3
"""Fetch OpenStreetMap data around a place for VibeWorld.

  python3 fetch_osm.py --place "Gion, Kyoto" --size 200 --out work/osm.json
  python3 fetch_osm.py --lat 35.0037 --lon 135.7751 --size 200 --out work/osm.json

The download covers more than the plot (a margin on every side), so plot.py can still move and turn the square to
keep famous buildings whole. Only the Python standard library is used. Data: (c) OpenStreetMap contributors, ODbL.
"""
import argparse, json, math, ssl, time, urllib.error, urllib.parse, urllib.request
from http.client import IncompleteRead
from pathlib import Path

UA = 'v1beworld/1.0 (OpenStreetMap extract for an illustrated city diorama)'
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
            'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
OSM_MAP = 'https://www.openstreetmap.org/api/0.6/map.json'
NOMINATIM = 'https://nominatim.openstreetmap.org/search'
PHOTON = 'https://photon.komoot.io/api/'
PROVIDER_ERRORS = (OSError, IncompleteRead, RuntimeError, ValueError, TypeError, KeyError, IndexError)


def get(url, data=None, timeout=180):
    try:
        req = urllib.request.Request(url, data=data, headers={'User-Agent': UA})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except urllib.error.URLError as e:
        # some system Pythons ship an old SSL library that certain servers refuse; curl usually works there
        if not isinstance(e.reason, ssl.SSLError) and 'SSL' not in str(e).upper():
            raise
        import subprocess
        cmd = ['curl', '-sS', '-f', '-m', str(timeout), '-A', UA, url]
        if data is not None: cmd[1:1] = ['--data-binary', '@-']
        r = subprocess.run(cmd, input=data, capture_output=True)
        if r.returncode: raise RuntimeError(r.stderr.decode('ascii', errors='backslashreplace')[:200] or f'curl exit {r.returncode}')
        return r.stdout


def geocode(place):
    query = {'q': place, 'limit': 1}
    errors = []
    for provider, endpoint in [('Nominatim', NOMINATIM), ('Photon', PHOTON)]:
        options = {**query, 'format': 'json'} if provider == 'Nominatim' else query
        try:
            result = json.loads(get(endpoint + '?' + urllib.parse.urlencode(options), timeout=15))
            if provider == 'Nominatim':
                match = result[0]
                lat, lon = float(match['lat']), float(match['lon'])
                name = match.get('display_name') or place
            else:
                match = result['features'][0]
                if match['geometry']['type'] != 'Point':
                    raise ValueError('the result has no point coordinate')
                lon, lat = map(float, match['geometry']['coordinates'][:2])
                fields = match['properties']
                name = ', '.join(dict.fromkeys(fields[k] for k in ('name', 'city', 'state', 'country') if fields.get(k))) or place
            if not -90 < lat < 90 or not -180 <= lon <= 180:
                raise ValueError('invalid map coordinate')
            return lat, lon, name, provider
        except PROVIDER_ERRORS as error:
            errors.append(f'{provider}: {str(error)[:180]}')
            print(f'Geocoder unavailable or no match ({errors[-1]})', flush=True)
    raise ValueError(f'Could not locate "{place}". Try a more specific name, --lat/--lon, or --osm. ({"; ".join(errors)})')


def map_payload(raw):
    data = json.loads(raw)
    if not isinstance(data, dict) or not isinstance(data.get('elements'), list) or data.get('remark'):
        raise ValueError('map provider returned an incomplete or invalid extract')
    return data


def osm_snapshot(bounds, max_splits=3):
    """Request a public OSM API map snapshot. Split oversized or truncated responses."""
    south, west, north, east = bounds
    bbox = ','.join(f'{coord:.7f}' for coord in (west, south, east, north))
    try:
        return map_payload(get(f'{OSM_MAP}?bbox={bbox}', timeout=30))
    except IncompleteRead as error:
        # Retry a truncated transfer as smaller tiles, never as a partial map.
        if not max_splits or not error.partial:
            raise
    except urllib.error.HTTPError as error:
        reason = error.read(500).lower()
        size_limit = error.code in (400, 509) and any(term in reason for term in
                     (b'too many nodes', b'50,000', b'maximum bbox', b'maximum area', b'more than 50000'))
        if not max_splits or not size_limit:
            raise
    if (east-west)*math.cos(math.radians((south+north)/2)) >= north-south:
        mid = (west+east)/2
        halves = [(south, west, north, mid), (south, mid, north, east)]
    else:
        mid = (south+north)/2
        halves = [(south, west, mid, east), (mid, west, north, east)]
    first, second = (osm_snapshot(half, max_splits-1) for half in halves)
    elements = {(item['type'], item['id']): item for item in first['elements'] + second['elements']}
    return {**first, 'bounds': {'minlat': south, 'minlon': west, 'maxlat': north, 'maxlon': east},
            'elements': list(elements.values())}


def fetch_map(bounds):
    bb = ','.join(f'{coord:.7f}' for coord in bounds)
    query = f"""[out:json][timeout:24];
(
  nwr["building"]({bb}); nwr["building:part"]({bb});
  way["highway"]({bb}); way["area:highway"]({bb}); way["railway"]({bb});
  nwr["landuse"]({bb}); nwr["leisure"]({bb}); nwr["natural"]({bb});
  nwr["waterway"]({bb}); way["water"]({bb}); way["place"="square"]({bb});
  nwr["historic"]({bb}); nwr["tourism"]({bb}); way["amenity"]({bb}); way["man_made"]({bb});
  node["highway"]({bb}); node["amenity"]({bb}); node["shop"]({bb}); node["craft"]({bb});
  node["entrance"]({bb}); node["place"~"^(locality|island|islet)$"]({bb}); node["mountain_pass"]({bb});
);
out geom;"""
    body = urllib.parse.urlencode({'data': query}).encode()
    for endpoint in OVERPASS:
        try:
            print('Overpass:', endpoint, flush=True)
            return map_payload(get(endpoint, body, timeout=30)), endpoint
        except PROVIDER_ERRORS as error:
            print(f'  unable to use extract: {str(error)[:220]}', flush=True)
    print('Trying the OpenStreetMap API map snapshot', flush=True)
    try:
        return osm_snapshot(bounds), OSM_MAP
    except PROVIDER_ERRORS as error:
        raise RuntimeError(f'Overpass and the OpenStreetMap map API were unavailable ({error}). Supply a local --osm extract.') from error


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--place', help='a place name to look up (Nominatim, then Photon)')
    ap.add_argument('--lat', type=float); ap.add_argument('--lon', type=float)
    ap.add_argument('--size', type=float, default=200, help='plot side in metres (any size; 200 by default)')
    ap.add_argument('--margin', type=float, default=0, help='extra metres around the search area (default: 60%% of the size)')
    ap.add_argument('--out', default='work/osm.json')
    a = ap.parse_args()

    name, geocoder = a.place or '', None
    if (a.lat is None) != (a.lon is None):
        ap.error('provide both --lat and --lon')
    if a.lat is None:
        if not a.place:
            ap.error('give --place or --lat and --lon')
        try:
            a.lat, a.lon, name, geocoder = geocode(a.place)
        except ValueError as error:
            ap.error(str(error))
        print(f'Found via {geocoder}: {name} ({a.lat:.5f}, {a.lon:.5f})', flush=True)
    if not math.isfinite(a.size) or a.size <= 0 or not math.isfinite(a.margin) or a.margin < 0:
        ap.error('give a finite positive size and a nonnegative margin')
    if not -90 < a.lat < 90 or not -180 <= a.lon <= 180:
        ap.error('invalid map coordinate')

    # half the diagonal (the square may turn) plus room to slide it
    reach = a.size * .71 + (a.margin or a.size * .6)
    dlat = reach / 110574
    dlon = reach / (111320 * math.cos(math.radians(a.lat)))
    bounds = (a.lat-dlat, a.lon-dlon, a.lat+dlat, a.lon+dlon)
    if bounds[0] < -90 or bounds[2] > 90 or bounds[1] < -180 or bounds[3] > 180:
        ap.error('this plot crosses the map bounds, so supply an appropriate local --osm extract')
    try:
        data, provider = fetch_map(bounds)
    except RuntimeError as error:
        ap.error(str(error))
    data['pocket_city'] = {'lat': a.lat, 'lon': a.lon, 'size': a.size, 'place': name,
                           'bbox': ','.join(f'{coord:.7f}' for coord in bounds), 'map_provider': provider,
                           'geocoder': geocoder, 'fetched': time.strftime('%Y-%m-%d'),
                           'osm_base': data.get('osm3s', {}).get('timestamp_osm_base')}
    path = Path(a.out)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    els = data['elements']
    count = lambda f: sum(1 for e in els if f(e.get('tags', {})))
    print(f"Saved {a.out}: {len(els)} elements; {count(lambda t: 'building' in t)} buildings, "
          f"{count(lambda t: 'highway' in t)} streets and nodes, {count(lambda t: t.get('natural') == 'tree')} trees.")


if __name__ == '__main__':
    main()
