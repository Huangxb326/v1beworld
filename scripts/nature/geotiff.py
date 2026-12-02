"""Read a window of a tiled, LZW- or Deflate-compressed float32 GeoTIFF (such as a swissALTI3D tile) with numpy only.

    from geotiff import read_window, wgs84_to_lv95
    Z, (E0, N0, res) = read_window('tile.tif', Emin, Nmin, Emax, Nmax)   # Z[row, col]; row 0 is the north edge, pixel centres
                                                                          # at E0 + (col + .5) * res, N0 - (row + .5) * res
Only the tiles that cover the window are decoded. No-data cells come back as NaN.
"""
import struct, zlib
import numpy as np


def _lzw(data):
    """TIFF LZW: codes MSB first, 9 to 12 bits wide, clear code 256, end code 257, widths change one code early"""
    out = bytearray(); table = [bytes([i]) for i in range(256)] + [b'', b'']; nbits = 9; prev = None; pos = 0; end = len(data) * 8
    data = data + b'\0\0\0'
    while pos + nbits <= end:
        b = pos >> 3; chunk = (data[b] << 16) | (data[b + 1] << 8) | data[b + 2]
        code = (chunk >> (24 - (pos & 7) - nbits)) & ((1 << nbits) - 1); pos += nbits
        if code == 256: table = table[:258]; nbits = 9; prev = None; continue
        if code == 257: break
        if prev is None: entry = table[code]
        elif code < len(table): entry = table[code]; table.append(prev + entry[:1])
        else: entry = prev + prev[:1]; table.append(entry)
        out += entry; prev = entry
        if len(table) >= (1 << nbits) - 1 and nbits < 12: nbits += 1
    return bytes(out)


def _tags(d):
    bo = '<' if d[:2] == b'II' else '>'
    off = struct.unpack(bo + 'I', d[4:8])[0]; n = struct.unpack(bo + 'H', d[off:off + 2])[0]; size = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8, 16: 8}
    fmt = {1: 'B', 3: 'H', 4: 'I', 11: 'f', 12: 'd', 16: 'Q'}; tags = {}
    for i in range(n):
        e = d[off + 2 + i * 12: off + 14 + i * 12]; tag, typ, cnt = struct.unpack(bo + 'HHI', e[:8]); sz = size.get(typ, 1) * cnt
        raw = e[8:8 + sz] if sz <= 4 else d[struct.unpack(bo + 'I', e[8:12])[0]:][:sz]
        tags[tag] = raw.rstrip(b'\0').decode('latin1') if typ == 2 else struct.unpack(bo + fmt[typ] * cnt, raw) if typ in fmt else raw
    return bo, tags


def read_window(path, Emin, Nmin, Emax, Nmax):
    d = open(path, 'rb').read(); bo, t = _tags(d)
    W, H = t[256][0], t[257][0]; comp = t[259][0]; pred = t.get(317, (1,))[0]; tw, th = t[322][0], t[323][0]
    if t[258][0] != 32 or t.get(339, (1,))[0] != 3: raise ValueError('only float32 rasters are supported')
    res = t[33550][0]; E0, N0 = t[33922][3], t[33922][4]; nodata = float(t[42113]) if 42113 in t else None
    c0, c1 = max(0, int((Emin - E0) / res)), min(W, int(np.ceil((Emax - E0) / res)))
    r0, r1 = max(0, int((N0 - Nmax) / res)), min(H, int(np.ceil((N0 - Nmin) / res)))
    across = -(-W // tw); offs, cnts = t[324], t[325]; out = np.full((r1 - r0, c1 - c0), np.nan, np.float32)
    for ty in range(r0 // th, (r1 - 1) // th + 1):
        for tx in range(c0 // tw, (c1 - 1) // tw + 1):
            k = ty * across + tx; raw = d[offs[k]:offs[k] + cnts[k]]
            buf = _lzw(raw) if comp == 5 else zlib.decompress(raw) if comp in (8, 32946) else raw if comp == 1 else None
            if buf is None: raise ValueError(f'compression {comp} is not supported')
            if pred == 3:                                            # floating-point predictor: byte planes, differenced
                b = np.frombuffer(buf, np.uint8).reshape(th, 4 * tw).copy(); b = np.cumsum(b, axis=1, dtype=np.uint8)
                b = b.reshape(th, 4, tw).transpose(0, 2, 1); a = (b[..., ::-1] if bo == '<' else b).copy().view(bo + 'f4').reshape(th, tw)
            else:
                a = np.frombuffer(buf[:tw * th * 4], bo + 'f4').reshape(th, tw)
                if pred == 2: a = np.cumsum(a, axis=1)
            ya, xa = ty * th, tx * tw
            rs, re_, cs, ce = max(r0, ya), min(r1, ya + th), max(c0, xa), min(c1, xa + tw)
            out[rs - r0:re_ - r0, cs - c0:ce - c0] = a[rs - ya:re_ - ya, cs - xa:ce - xa]
    if nodata is not None: out[out == nodata] = np.nan
    return out, (E0 + c0 * res, N0 - r0 * res, res)


def wgs84_to_lv95(lat, lon):
    """swisstopo's approximate formulas (about 1 m): latitude and longitude in degrees to LV95 east and north"""
    p = (np.asarray(lat) * 3600 - 169028.66) / 10000; l = (np.asarray(lon) * 3600 - 26782.5) / 10000
    E = 2600072.37 + 211455.93 * l - 10938.51 * l * p - .36 * l * p * p - 44.54 * l ** 3
    N = 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3
    return E, N
