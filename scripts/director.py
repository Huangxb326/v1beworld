"""Compile a small, deterministic shot list from a prepared street or landscape.

Only the camera moves. All coordinates are in the plot frame used by projection.js.
"""
from base64 import b64decode
from math import cos, sin, radians, isfinite

import numpy as np

from framing import audition, basis, dot, vector, WIDTHS, HEIGHTS


def _terrain(scene, city):
    """Return model heights, including the landscape renderer's vertical scale."""
    if 'height' in scene:
        n = scene['meta']['grid']
        heights = np.frombuffer(b64decode(scene['height']), dtype='<u2').reshape(n, n)
        return heights * (.1 * (city.get('terrain', {}).get('exaggerate') or 1))
    terrain = scene.get('terrain')
    if terrain:
        n = terrain['grid']
        return np.array(terrain['heights'], dtype=float).reshape(n, n)
    return np.zeros((2, 2))


def _attention(scene, heights, size):
    """Score a coarse grid by neighbourhoods, never by place or filename."""
    axis = np.linspace(-.29, .29, 17) * size
    x, y = np.meshgrid(axis, axis)
    weights = {}

    def vote(kind, a, b, strength=1):
        if kind not in weights:
            weights[kind] = np.zeros_like(x)
        weights[kind] += strength * np.exp(-((x-a)**2 + (y-b)**2) / (.09*size)**2)

    if 'height' in scene:
        built = scene.get('architecture') or []
        for face in built[::max(1, len(built)//160)]:
            vote('structure', face[1], face[2])
        faces = (scene.get('life') or {}).get('faces') or []
        for _, polygon in faces[::max(1, len(faces)//150)]:
            if polygon:
                centre = np.mean(polygon, axis=0)
                vote('structure', centre[0], centre[1])
        for point in scene.get('points', []):
            if point.get('kind') in ('peak', 'waterfall', 'attraction', 'viewpoint'):
                vote('lookout', point['x'], point['y'])
        n = len(heights)
        for key, kind in [('wfrac', 'shore'), ('cover', 'cover')]:
            if not scene.get(key):
                continue
            mask = np.frombuffer(b64decode(scene[key]), dtype=np.uint8)
            side = n if mask.size == n*n else n-1
            mask = mask.reshape(side, side)
            j, i = np.nonzero((mask[1:, 1:] != mask[1:, :-1]) | (mask[1:, 1:] != mask[:-1, 1:]))
            step = max(1, len(i)//240)
            for u, v in zip(i[::step], j[::step]):
                vote(kind, ((u+1)/side-.5)*size, ((v+1)/side-.5)*size)
    else:
        for item in scene.get('buildings', []):
            ring = np.array(item['ring'])
            a, b = ring[:, :2].mean(axis=0)
            if item.get('n') or item.get('kind') in ('church', 'tower', 'museum'):
                vote('structure', a, b)
            vote('block', a, b)
        for key in ('bridgeDecks', 'stairFlights', 'routes'):
            for item in scene.get(key, []):
                line = item.get('p') or []
                if len(line) >= 2:
                    a, b = np.array([p[:2] for p in line]).mean(axis=0)
                    vote('passage' if key == 'routes' else 'crossing', a, b)

    # Score landforms as well as mapped objects. A steep valley can have no POIs.
    u = np.rint((axis / size + .5) * (len(heights)-1)).astype(int)
    relief = heights[np.ix_(u, u)]
    weights['slope'] = np.hypot(*np.gradient(relief))
    gains = {'structure': 1.7, 'crossing': 1.5, 'lookout': .55, 'block': .42,
             'cover': .85, 'slope': .60, 'passage': .86}
    score = np.full_like(x, .35)
    for kind, votes in weights.items():
        score += gains.get(kind, 1) * votes / max(.25, votes.max())
    score *= np.exp(-(x*x+y*y)/(.32*size)**2)
    return x, y, score


def _detail(camera, scene, size, zoom):
    """Measure coherent, small 3D subjects close to a line of sight.

    Do not lock onto a single triangle, a flat region, a long wall, or a distant
    mesh. If the subject already occupies the frame, keep the original aim.
    """
    faces = (scene.get('life') or {}).get('faces') or []
    if len(faces) < 20:
        return zoom
    aim = np.array([camera['x'], camera['y']])
    centres = np.array([np.mean(poly, axis=0) for _, poly in faces])
    distances = np.linalg.norm(centres[:, :2] - aim, axis=1)
    if distances.min() > size*.052:
        return zoom
    centre = centres[np.argmin(distances), :2]
    radius = np.linalg.norm(centres[:, :2] - centre, axis=1)
    within = radius < size*.043
    if within.sum() < 20:
        return zoom
    vertices = np.array([point for i in np.flatnonzero(within) for point in faces[i][1]])
    span = np.ptp(vertices, axis=0)
    if span[2] < 2 or max(span) > .1*size:
        return zoom
    # For a sparse cluster, measure the closest object separately.
    core = radius < size*.014
    if core.sum() >= 18 and (radius[within] > size*.024).sum()>0 and within.sum() < 100:
        section = np.array([point for i in np.flatnonzero(core) for point in faces[i][1]])
        if np.ptp(section[:,2]) > 2:
            vertices, span = section, np.ptp(section, axis=0)
    # Let the longest axis fill roughly a third of the short edge.
    wanted = min(zoom*3.4, 56/max(span))
    if wanted <= zoom * 1.08:
        return zoom
    weight = min(.96, (wanted/zoom-1)*1.25)
    centre = np.median(vertices, axis=0)
    for k, target in zip(('x', 'y', 'z'), centre):
        camera[k] = float(camera.get(k,target)*(1-weight) + target*weight)
    return wanted


def _shot(camera, heights, size, scene, close, authored=False):
    """Find the projected top and bottom of the terrain along the frame.

    An oblique cut side or empty corner is easy to miss when fitting just the
    bounding box. Fit an inscribed crop separately for tall and wide screens.
    """
    landscape = 'height' in scene
    desired = max(camera['zoom'] * 1.15, (900 if close else 625)/size)
    if landscape and (authored or not close):
        desired = _detail(camera, scene, size, desired)
    n = min(101, max(61, len(heights)))
    axis = np.linspace(-size/2, size/2, n)
    x, y = np.meshgrid(axis, axis)
    uv = np.rint(np.linspace(0, len(heights)-1, n)).astype(int)
    z = heights[np.ix_(uv, uv)]
    a, b = camera['x'], camera['y']
    # A low-detail hillside without an authored subject height can hide the
    # entire river. Include the nearest bank and the approach in the same shot.
    if (landscape and 'z' not in camera and not scene.get('life')
            and scene.get('lines', {}).get('river') and scene.get('wfrac')):
        side = len(heights)-1
        water = np.frombuffer(b64decode(scene['wfrac']), np.uint8).reshape(side, side)
        row, col = np.where(water > 32)
        if len(row):
            dx, dy = (col/side-.5)*size-a, (row/side-.5)*size-b
            distance = np.hypot(dx, dy)
            k = distance.argmin()
            if .14*size < distance[k] < .4*size:
                camera['x'] = a = a + dx[k]*.78
                camera['y'] = b = b + dy[k]*.78
                camera['pitch'] = max(camera['pitch'], 57)
    near = z[(x-a)**2+(y-b)**2 < (.065*size)**2]
    if not near.size:
        near = z.ravel()
    ground = float(np.median(near))
    camera.setdefault('z', ground + (0 if landscape else min(8, .027*size)))
    if landscape:
        # Reconcile a lens authored on a different ground datum with the final
        # detailed mesh. Do not snap a waterfall or a hanging bridge to a cliff.
        faces = (scene.get('life') or {}).get('faces', [])
        local = [p[2] for _, polygon in faces for p in polygon[:1]
                 if (p[0]-a)**2 + (p[1]-b)**2 < (.074*size)**2]
        if local:
            lo, hi = np.percentile(local, [15, 85])
            if camera['z'] < lo-size*.035 or camera['z'] > hi+size*.035:
                camera['z'] = float(np.median(local))
            else:
                camera['z'] = float(np.clip(camera['z'], lo-(hi-lo)*.2, hi+(hi-lo)*.2))
        elif np.ptp(near) < size*.09 and camera['z'] < ground - size*.05:
            camera['z'] = ground
    yaw = radians(camera['yaw'])
    right = -(x-a)*sin(yaw)+(y-b)*cos(yaw)
    front = (x-a)*cos(yaw)+(y-b)*sin(yaw)
    # A 302 x 202 view box and sqrt(1.5) scale are shared with painter.js.
    # Keep the original yaw and subject. A little more elevation can spare a
    # shallow camera an extreme crop without losing its subject off one edge.
    pitch = min(70, max(17, camera['pitch']))
    if landscape:
        corridor = (abs(right)<size*.025) & (front>size*.045)
        if corridor.any():
            grades = (z[corridor] - camera['z'])/front[corridor]
            clearance = np.degrees(np.arctan(np.percentile(grades, 95)))+8
            pitch = max(pitch, min(62, clearance))
        if local and len(scene.get('trees', [])) > 150:
            pitch = max(pitch, 38)
    for attempt in range(4):
        angle = radians(pitch)
        up = -front*sin(angle) + (z-camera['z'])*cos(angle)
        sides = np.rint(right/size*64).astype(int)
        columns = np.unique(sides)
        bins = (sides - columns.min()).ravel()
        top = np.full(np.ptp(columns)+1, -np.inf)
        bottom = -top
        np.maximum.at(top, bins, up.ravel())
        np.minimum.at(bottom, bins, up.ravel())
        # Ignore unoccupied bins when the grid projects between two samples.
        valid = np.isfinite(top)
        distance = np.abs(np.arange(columns.min(), columns.max()+1)[valid]) * size/64
        height = np.minimum(top[valid], -bottom[valid])
        def fit(aspect):
            hw = max(302, 202*aspect) / (2*1.5**.5)
            hh = hw/aspect
            required = min(max(distance), -columns.min()*size/64, columns.max()*size/64)
            scale = hw / max(required, .001)
            nearest = np.maximum(distance/hw, height/hh).min()
            return max(scale, 1/max(.001, nearest)) * 1.05

        if attempt == 3 or pitch >= 49 or fit(1.6) < desired * 1.38:
            break
        pitch += 6
    camera['pitch'] = pitch
    camera['zoom'] = desired
    camera = {key: round(float(camera[key]), 4) for key in ('x', 'y', 'z', 'yaw', 'pitch', 'zoom')}
    # Clamp a pathological crop (e.g. a subject on the plot border). The
    # surrounding exhibition background is preferable to a single rooftop.
    crops = [round(min(desired*1.8, max(desired, fit(r)*min(1, r/.96))), 4)
             for r in (.5, 1, 1.6, 2.2)]
    # Limit the pan in confined views. Bias the orbit towards the side with
    # more available terrain, and use a push-in where yaw would reveal an edge.
    margin = max(0., min(.5-abs(a)/size, .5-abs(b)/size))
    room = min(1., margin*3, desired/max(crops))
    if landscape and np.ptp(near) > size*.08:
        room *= .55
    sign = -1 if a*sin(yaw)-b*cos(yaw) < 0 else 1
    return {'camera': camera, 'crops': crops,
            'arc': round(float(sign*room*8), 2)}


def _movement(shot, size):
    """Choose a short camera move in units of the projected frame."""
    cam = shot['camera']
    zoom = shot['crops'][2]
    anchor = shot.get('anchor')
    detail = shot['role'] == 'detail'
    points = np.asarray(shot.get('focus') or [vector(cam)])
    right, up = basis(cam['yaw'], cam['pitch'])
    across = dot(points-vector(cam), right)*zoom/WIDTHS[2]
    rise = dot(points-vector(cam), up)*zoom/HEIGHTS[2]
    width, height = np.ptp(across), np.ptp(rise)
    room = min(1., abs(shot['arc'])/6.)
    sign = -1 if shot['arc'] < 0 else 1
    # Limit the push to the room left by the protected outline. The player
    # checks again after fitting the actual viewport and applying the orbit.
    scale = max(max(abs(across))/.44, max(abs(rise))/.40, .01)
    limit = max(.012, 1/scale-1)
    close = min(1., zoom*size/2300)
    if shot['role'] == 'setting':
        kind, push, sweep, dx, dy, tilt = 'reveal', .105, .65, 0, 0, 2.7
    elif anchor == 'shore':
        kind, push, sweep, dx, dy, tilt = 'drift', .058, .38, .052, 0, 1.1
    elif anchor == 'silhouette':
        kind, push, sweep, dx, dy, tilt = 'hold', .042, .24, 0, .008, .4
    elif height > .4 and height > 2.25*width:
        kind, push, sweep, dx, dy, tilt = 'rise', .046, .57, 0, .05, 1.9
    elif width > .30 and width > height*.90:
        kind, push, sweep, dx, dy, tilt = 'track', .052, .52, .055, 0, .55
    elif detail or room < .4:
        kind, push, sweep, dx, dy, tilt = 'push', .107, .43, 0, 0, .8
    else:
        kind, push, sweep, dx, dy, tilt = 'orbit', .064, 1.12, 0, 0, 1.6
    duration = 4.1+close*1.05+min(width+height,1)*.72+room*sweep*.45
    if detail:
        duration -= .44
    if kind in ('hold','drift'):
        duration += .68
    return dict(kind=kind, seconds=round(float(duration), 2), zoom=round(float(min(push,limit)), 4),
                turn=round(shot['arc']*sweep, 2), tilt=round(tilt*room, 2),
                pan=round(sign*room*dx, 4), lift=round(room*dy, 4))


def compile_director(scene, city, opening, options=None):
    """Use authored shots first, then complete a short sequence from the map."""
    options = {} if options is None else options
    if not isinstance(options, dict) or set(options) - {'start', 'views'}:
        raise ValueError('director accepts start and views')
    start = options.get('start', 'cinema')
    if start not in ('atlas', 'cinema'):
        raise ValueError('director.start must be atlas or cinema')
    size = scene['meta']['size']
    heights = _terrain(scene, city)
    views = {view['id']: view.get('camera', {}) for view in city.get('views', [])}
    requested = options.get('views', list(views)[:4])
    if (not isinstance(requested, list) or len(requested) > 6
            or any(not isinstance(key, str) or key not in views for key in requested)
            or len(set(requested)) != len(requested)):
        raise ValueError('director.views must contain up to six distinct city view IDs')
    shots = []
    for key in requested:
        camera = {k: opening[k] for k in ('x', 'y', 'yaw', 'pitch', 'zoom')}
        camera.update(views[key])
        if not all(isfinite(camera[k]) for k in ('x', 'y', 'yaw', 'pitch', 'zoom')) or camera['zoom'] <= 0:
            raise ValueError(f'Invalid director view {key}')
        shots.append({'view': key, **_shot(camera, heights, size, scene, False, authored=True)})
    if len(shots) < 2:
        x, y, score = _attention(scene, heights, size)
        while len(shots) < 2:
            close = bool(shots)
            if close:
                first = shots[0]['camera']
                score *= 1 - .96*np.exp(-((x-first['x'])**2+(y-first['y'])**2)/(.16*size)**2)
            best = np.unravel_index(score.argmax(), score.shape)
            camera = dict(x=x[best], y=y[best], yaw=opening['yaw']+(23 if close else 0),
                          pitch=max(32, opening['pitch'])+(7 if close else 0), zoom=0)
            shots.append(_shot(camera, heights, size, scene, close))
    audition(scene, city, heights, shots)
    for shot in shots:
        shot['move'] = _movement(shot, size)
    return {'version': 3, 'start': start, 'shots': shots}
