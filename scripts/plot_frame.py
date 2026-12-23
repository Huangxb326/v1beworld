"""Convert between WGS84 and metres in a rotated v1beworld plot."""

import math


FRAME_KEYS = ('lat', 'lon', 'rotation', 'size')


class PlotFrame:
    def __init__(self, data):
        self.data = {key: data[key] for key in FRAME_KEYS}
        self.lat, self.lon, rotation, self.size = self.data.values()
        if (not all(type(value) in (int, float) and math.isfinite(value) for value in self.data.values())
                or not -90 < self.lat < 90 or not -180 <= self.lon <= 180 or self.size <= 0):
            raise ValueError('plot needs a valid centre, a finite rotation and a positive size')
        angle = math.radians(rotation)
        self.cos, self.sin = math.cos(angle), math.sin(angle)
        self.kx = 111320 * math.cos(math.radians(self.lat))
        self.ky = 110574
        # Keep the original point of interest out of the four-key DEM frame.
        # The final square may have slid to accommodate whole buildings.
        self.subject = None
        request = data.get('asked')
        if isinstance(request, dict):
            coords = (request.get('lat'), request.get('lon'))
            if all(type(x) in (float, int) and math.isfinite(x) for x in coords):
                x, y = self.to_xy(*coords)
                if max(abs(x), abs(y)) <= self.size / 2:
                    self.subject = [round(x, 4), round(y, 4)]

    def to_xy(self, lat, lon):
        return self.rotate((lon - self.lon) * self.kx, (lat - self.lat) * self.ky)

    def rotate(self, east, north):
        return east * self.cos + north * self.sin, -east * self.sin + north * self.cos

    def to_latlon(self, x, y):
        return self.lat + (x * self.sin + y * self.cos) / self.ky, self.lon + (x * self.cos - y * self.sin) / self.kx
