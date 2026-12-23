"""Audition shot compositions on the final terrain in the painter's projection.

The compiler only reads geometry. No title, translation, place identifier or
file name participates in the search. Atlas cameras remain untouched.
"""
from base64 import b64decode
from dataclasses import dataclass
from math import cos, radians, sin, sqrt

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree


# World-space width and height at zoom 1, including the player's tall-screen fit.
ASPECTS = np.array([.5, 1., 1.6, 2.2])
WIDTHS = np.maximum(302, 202*ASPECTS) / sqrt(1.5) / np.maximum(1, .96/ASPECTS)
HEIGHTS = WIDTHS / ASPECTS


def components(points, radius):
    """Weld nearby face centres without building a dense all-pairs matrix."""
    tree = cKDTree(points[:, :2])
    # Limit degree on tessellated surfaces, including coincident faces.
    dist, near = tree.query(points[:, :2], k=min(10, len(points)))
    from scipy.sparse import coo_matrix
    rows = np.broadcast_to(np.arange(len(points))[:, None], near.shape)
    mask = dist <= radius
    edges = coo_matrix((np.ones(mask.sum()), (rows[mask], near[mask])), shape=(len(points),)*2)
    count, labels = connected_components(edges, directed=False)
    return np.split(np.argsort(labels, kind="stable"), np.cumsum(np.bincount(labels))[:-1])


def vector(camera):
    return np.array([camera[k] for k in ('x', 'y', 'z')], dtype=float)


def basis(yaw, pitch):
    a, b = radians(yaw), radians(pitch)
    return np.array([-sin(a), cos(a), 0]), np.array([-sin(b)*cos(a), -sin(b)*sin(a), cos(b)])


def dot(points, axis):
    return np.einsum('...i,i->...', points, axis)


def support(points, camera):
    """Keep actual extremes of the projected subject, not a bitmap mask.

    These few world points can be reprojected on resize or during an orbit.
    """
    right, up = basis(camera['yaw'], camera['pitch'])
    angle = np.arange(12)*np.pi/6
    axes = np.outer(np.cos(angle), right)+np.outer(np.sin(angle), up)
    extrema = np.argmax(np.einsum('ni,ki->nk', points, axes), axis=0)
    return np.unique(points[extrema].round(3), axis=0).tolist()


@dataclass
class Anchor:
    points: np.ndarray
    role: str
    # Midpoint and extents of one coherent group, in metres.
    @property
    def centre(self):
        return (self.points.max(0)+self.points.min(0))*.5

    @property
    def span(self):
        return np.ptp(self.points, axis=0)


class Plot:
    def __init__(self, scene, city, heights):
        self.scene = scene
        self.city = city
        self.size = scene['meta']['size']
        self.height = heights
        self.cell = self.size/(len(heights)-1)
        self.water = self.grid('wfrac')
        self.cover = self.grid('cover')
        self.woods = np.array([t[:2] for t in scene.get('trees', []) if len(t) >= 2], dtype=float)
        self.crowns = self.tree_envelopes() if 'height' in scene and len(self.woods) else None
        seasons = city.get('seasons', [])
        self.foliage = (len({s.get('leaves', 'summer') for s in seasons}) > 1 or
                        any(s.get('leafColours') for s in seasons))

    def grid(self, name):
        if 'height' not in self.scene or not self.scene.get(name):
            return None
        data = np.frombuffer(b64decode(self.scene[name]), np.uint8)
        n = int(sqrt(len(data)))
        if n not in (len(self.height), len(self.height)-1) or len(data) != n*n:
            return None
        return data.reshape(n, n)

    def sample(self, grid, x, y, order=1):
        scale = (len(self.height)-1)/self.size
        mid = (len(grid)-1)*.5
        return map_coordinates(grid, [y*scale+mid, x*scale+mid], order=order, mode='nearest')

    def ground(self, xy):
        return self.sample(self.height, *np.atleast_2d(xy).T[:2])

    def tree_envelopes(self):
        """Approximate the painter's crown centres, with the plot's species and scale."""
        kinds = {'wood': (14., .4), 'conifer': (18., .17), 'shrub': (1.6, .85)}
        for key, plant in (self.city.get('plants') or {}).items():
            h, ratio = kinds.get(plant.get('like') or key, kinds['wood'])
            kinds[key] = plant.get('h', h), ratio
        trees = []
        for tree in self.scene.get('trees', []):
            if len(tree) < 4:
                continue
            x, y, kind, scale = tree[:4]
            height, ratio = kinds.get(kind, kinds['wood'])
            if height*scale > 0:
                trees.append((x, y, height*scale, height*scale*ratio))
        if not trees:
            return None
        x, y, height, radius = np.asarray(trees).T
        centre = self.sample(self.height, x, y)+.67*height
        return np.column_stack((x, y, centre)), height, radius

    def under_leaves(self, points, yaw, pitch):
        """A crown behind a subject or below the line of sight cannot hide it."""
        centres, height, radius = self.crowns
        right, up = basis(yaw, pitch)
        facing = np.cross(right, up)

        def project(xyz):
            return np.column_stack((dot(xyz, right), dot(xyz, up)))

        # Bound work on forests independently of the number of mesh faces.
        projected = project(centres)
        target = project(points)
        _, ix = cKDTree(projected).query(target, k=range(1, min(12, len(centres))+1))
        dx, dy = np.moveaxis(projected[ix]-target[:, None, :], -1, 0)
        b = radians(pitch)
        rise = np.hypot(.34*height*cos(b), radius*sin(b))
        front = dot(centres, facing)[ix] > dot(points, facing)[:, None]
        return (front & ((dx/radius[ix])**2+(dy/rise[ix])**2 < 1)).any(axis=1)

    def shoreline(self, aim, authored):
        """Find a visible junction of land and water, retaining nearby relief."""
        if self.water is None or not np.any(self.water > 64):
            return None
        w = self.water/255.
        n = len(w)
        mass = gaussian_filter(w, max(1., .055*n))
        y, x = (np.indices(w.shape)+.5)/n-.5
        d2 = (x-aim[0]/self.size)**2+(y-aim[1]/self.size)**2
        # Projected water is often lost in a frame of steep, dry terrain.
        # Prefer a continuous stretch, with a boundary and some land in shot.
        shape = np.minimum(1., mass/.28) * np.clip((.92-mass)/.4, 0, 1)
        score = shape * np.exp(-d2/(.22 if authored else .44)**2)
        score *= 1+.25*w
        row, col = np.unravel_index(score.argmax(), score.shape)
        if score[row, col] < (.06 if authored else .01):
            return None
        xy = np.array([x[row, col], y[row, col]]) * self.size
        return np.r_[xy, self.ground(xy)]

    def sightlines(self, points, yaw, pitch):
        """Test sightlines through both the intervening heightfield and canopy."""
        pts = points[::max(1, len(points)//100)]
        t = np.linspace(self.cell*.5, self.size, 96)
        a = radians(yaw)
        x = pts[:, 0, None] + t*cos(a)
        y = pts[:, 1, None] + t*sin(a)
        z = self.sample(self.height, x, y)
        ahead = np.maximum(abs(x), abs(y)) < self.size/2
        blocked = ahead & (z > pts[:, 2, None]+t*np.tan(radians(pitch))+.35)
        hidden = blocked.any(axis=1)
        if self.crowns is not None:
            hidden |= self.under_leaves(pts, yaw, pitch)
        return 1-float(hidden.mean())

    def clear_view(self, shot, group, previous):
        """Recheck an inherited angle in woodland. Keep the direction and subject."""
        if self.crowns is None:
            return
        cam = shot['camera']
        aim = vector(cam)
        yaw, pitch = cam['yaw'], cam['pitch']
        if group is None:
            # Only use a trail as evidence if the original aim lies on it.
            lines = self.scene.get('lines') or {}
            samples = []
            for key in ('path', 'steps', 'road'):
                for line in lines.get(key, []):
                    line = np.asarray(line['points'] if isinstance(line, dict) else line)
                    for a, b in zip(line[:-1], line[1:]):
                        steps = int(np.clip(np.linalg.norm(b[:2]-a[:2])/self.cell, 1, 128))
                        samples.extend(np.linspace(a[:2], b[:2], steps, endpoint=False))
            if not samples:
                return
            xy = np.asarray(samples)
            distance = np.linalg.norm(xy-aim[:2], axis=1)/self.size
            xy = xy[distance < .10]
            if distance.min() > .025 or len(xy) < 4 or abs(aim[2]-self.ground(aim)[0]) > .04*self.size:
                return
            points = np.c_[xy, self.ground(xy)+.4]
        else:
            points = group.points
        if not self.under_leaves(points[::max(1, len(points)//100)], yaw, pitch).any():
            return
        visibility = self.sightlines(points, yaw, pitch)
        if visibility >= .72:
            return
        best, angle = visibility, pitch
        for candidate in (pitch+10, pitch+20, pitch+32):
            candidate = min(74, candidate)
            value = self.sightlines(points, yaw, candidate)-.0015*(candidate-pitch)
            if value > best:
                best, angle = value, candidate
        if best < visibility+.05:
            return
        # A path and the previous subject can now share the frame. Hold the
        # path in front and allow room for the distant skyline and captions.
        protected = points
        if group is None:
            aim = np.median(points, axis=0)
            if previous and previous.get('focus'):
                far = np.asarray(previous['focus'])
                delta = far.mean(0)-aim
                if np.linalg.norm(delta) < .28*self.size:
                    aim += .38*delta
                    protected = np.vstack((points, far))
        right, up = basis(yaw, angle)
        width = np.max(abs(dot(protected-aim, right)))
        rise = np.max(abs(dot(protected-aim, up)))
        limit = np.minimum(.43*WIDTHS/max(.1, width), .35*HEIGHTS/max(.1, rise))
        safe, _, _ = self.preview(aim, yaw, angle, cam['zoom'])
        crops = np.maximum(safe, np.minimum(shot['crops'], limit))
        if np.any(crops > 1.25*np.asarray(shot['crops'])):
            return
        shot['crops'] = crops.round(4).tolist()
        cam.update(zip(('x', 'y', 'z'), aim.round(4).tolist()))
        cam.update(pitch=angle, zoom=shot['crops'][2])
        shot['focus'] = support(protected, cam)
        shot['anchor'] = group.role if group else 'path'

    def preview(self, centre, yaw, pitch, zoom):
        """Project terrain transects. Compute the nearest cut edge at four
        aspects, then count visible materials on the exposed surface only."""
        a, b = radians(yaw), radians(pitch)
        # Log spacing keeps the crop estimate useful at macro distances.
        offsets = np.geomspace(.001, .8, 62)*self.size
        right = np.r_[-offsets[::-1], 0., offsets]
        front = np.linspace(-1.35, 1.35, 281)*self.size
        x = centre[0]-sin(a)*right[:, None]+cos(a)*front
        y = centre[1]+cos(a)*right[:, None]+sin(a)*front
        valid = np.maximum(abs(x), abs(y)) <= self.size/2
        z = self.sample(self.height, x, y)
        up = (z-centre[2])*cos(b) - front*sin(b)
        high = np.where(valid, up, -np.inf).max(1)
        low = np.where(valid, up, np.inf).min(1)
        reach = np.maximum(0., np.minimum(high, -low))
        safe = np.maximum(abs(right[:, None])/WIDTHS, reach[:, None]/HEIGHTS).min(0)
        required = .55/np.maximum(.001, safe)
        # The envelope can hide distant surfaces under a nearby ridge.
        top = np.maximum.accumulate(np.where(valid, up, -np.inf)[:, ::-1], axis=1)[:, ::-1]
        visible = valid & (up >= top) & (np.abs(right[:, None]) < WIDTHS[2]*.44/zoom)
        visible &= (up < HEIGHTS[2]*.38/zoom) & (up > -HEIGHTS[2]*.25/zoom)
        if not visible.any():
            return required, 0., 0.
        vx, vy = x[visible], y[visible]
        wet = self.sample(self.water, vx, vy, 0).mean()/255 if self.water is not None else 0.
        variety = 0.
        if self.cover is not None:
            counts = np.bincount(self.sample(self.cover, vx, vy, 0))
            variety = 1-counts.max()/counts.sum()
        return required, float(wet), float(variety)

    def mesh(self, aim):
        faces = (self.scene.get('life') or {}).get('faces') or []
        if len(faces) < 12:
            return None
        points = np.vstack([poly for _, poly in faces])
        whole = Anchor(points, 'landmark')
        if np.max(whole.span[:2]) < .36*self.size:
            if np.linalg.norm(whole.centre[:2]-aim[:2]) > .28*self.size:
                return None
            if whole.span[2] < 2:
                if max(whole.span[:2]) < .04*self.size and whole.span[2] > 1:
                    return Anchor(points, 'inset')
                return None
            # A sloping foundation can bury a substantial part of a mesh.
            # Exclude the buried vertices from the view box only.
            visible = points[:, 2] >= self.ground(points)-.6
            if visible.sum() >= 12 and visible.mean() < .76:
                return Anchor(points[visible], 'landmark')
            return whole
        # Widely distributed, upright subjects can form a rhythm against a
        # contrasting surface. Select one real cluster to hold the foreground.
        centres = np.array([np.mean(p, axis=0) for _, p in faces])
        groups = components(centres, self.size*.01)
        local = [Anchor(np.vstack([faces[i][1] for i in group]), 'cluster')
                 for group in groups if len(group) >= 10]
        local = [g for g in local if g.span[2] >= 2 and np.max(g.span) <= .18*self.size]
        if not local:
            return None
        positions = np.array([g.centre for g in local])
        dist = np.linalg.norm(positions[:, :2]-aim[:2], axis=1)/self.size
        if len(local) < 5 or np.median([max(g.span[:2]) for g in local]) > .016*self.size:
            if dist.min() >= .055:
                return None
            focus = local[dist.argmin()]
            # A single block or wall in a dense group is not an independent
            # subject. Use the whole local ensemble for the reverse angle.
            nearby = np.linalg.norm(centres[:, :2]-focus.centre[:2], axis=1) < .095*self.size
            if np.count_nonzero(nearby)*2 > len(focus.points):
                return Anchor(np.vstack([faces[i][1] for i in np.flatnonzero(nearby)]), 'ensemble')
            return focus
        if dist.min() > .068:
            return None
        # A field of small silhouettes. Rank by height and proximity to a
        # change in ground material, leaving enough room to turn the camera.
        tall = np.array([g.span[2] for g in local])
        spread = np.array([np.linalg.norm(g.span[:2]) for g in local])
        score = tall/tall.max() + .55*spread/spread.max() - 1.25*dist
        if self.cover is not None:
            angles = np.arange(16)*np.pi/8
            delta = np.stack([np.cos(angles), np.sin(angles)], axis=1)
            ring = positions[:, None, :2]+self.size*.068*delta
            ground = self.sample(self.cover, *positions[:, :2].T, 0)
            edge = self.sample(self.cover, *np.moveaxis(ring, -1, 0), 0) != ground[:, None]
            score += np.minimum(.85, edge.mean(1)*2)
        score -= 5*np.maximum(0., abs(positions[:, :2]).max(1)/self.size-.34)
        return Anchor(local[score.argmax()].points, 'silhouette')

    def street(self, aim, focus=False):
        """Catch mismatched ground datums and unusually tall central buildings."""
        z = self.ground(aim[:2])[0]
        terrain = self.scene.get('terrain') or {}
        bases = terrain.get('buildingBases', {})
        near = []
        for building in self.scene.get('buildings', []):
            ring = np.asarray(building['ring'])[:, :2]
            xy = ring.mean(0)
            if np.linalg.norm(xy-aim[:2]) > (.068 if focus else .12)*self.size:
                continue
            style = self.city.get('buildings', {}).get(building.get('id'), {})
            height = style.get('height') or building.get('h') or (building.get('lv') or 3)*3.2
            base = bases.get(building.get('of') or building.get('id'), self.ground(xy)[0])
            near.append(np.c_[ring, np.full(len(ring), base+height)])
            near.append(np.c_[ring, np.full(len(ring), base)])
        if not near:
            return None
        vertices = np.vstack(near)
        if focus:
            return Anchor(vertices, 'street')
        span = np.ptp(vertices[:, 2])
        if span > self.size*.3 or aim[2] < z-self.size*.045:
            return Anchor(vertices, 'tower' if span > self.size*.3 else 'district')
        return None

    def compose(self, anchor, reference, role, previous=None):
        """Choose a pose from a bounded group of geometric previews."""
        original = reference['camera']
        pts = anchor.points
        base = anchor.centre
        span = anchor.span
        detail = role == 'detail'
        wide = role == 'setting'
        sparse = anchor.role == 'silhouette'
        tower = anchor.role == 'tower'
        surface = anchor.role in ('shore', 'canopy', 'inset')
        upright = span[2] > .24*max(span[:2]) and not surface
        yaw = original['yaw']
        pitch = original['pitch']
        if anchor.role == 'canopy':
            turns, angles = (0, 18, -18, 42, -42), (pitch, 40)
        elif surface:
            turns, angles = (0, 28, -28, 67, -67), (pitch, 33, 51)
        else:
            turns = (0, 28, -28, 58, -58, 95, -95, 145, -145)
            angles = (pitch, 25 if upright else 38, 45, 60)
        preferred = max(20, min(43 if upright else 55, pitch))
        facing = previous['camera']['yaw'] if previous else yaw
        coast = None
        if wide and self.water is not None:
            j, i = np.nonzero(self.water > 100)
            if len(i):
                shores = (np.column_stack([i, j])+.5)*self.cell-self.size/2
                dist = np.linalg.norm(shores-base[:2], axis=1)
                if dist.min() < .32*self.size:
                    near = shores[dist.argmin()]
                    patch = shores[np.linalg.norm(shores-near, axis=1) < .095*self.size]
                    xy = patch.mean(0)
                    coast = np.r_[xy, self.ground(xy)]
                    patch = np.c_[patch, self.ground(patch)]
                    angles += (70,)
        best = None
        for turn in turns:
            for angle in dict.fromkeys(angles):
                heading = yaw+turn
                right, up = basis(heading, angle)
                r, h = dot(pts-base, right), dot(pts-base, up)
                # Re-centre the projected bounds. A tall feature must retain
                # both its top and its footing on a wide and a narrow phone.
                width = max(.5, np.ptp(r))
                height = max(.5, np.ptp(h))
                centre = base+right*(r.max()+r.min())*.5+up*(h.max()+h.min())*.5
                if surface:
                    zoom = original['zoom']
                else:
                    fill = .56 if not detail else .64
                    if sparse:
                        fill = .26 if not detail else .44
                    if wide:
                        fill = .068 if sparse else .34
                    zoom = min(HEIGHTS[2]*fill/height, WIDTHS[2]*(.71 if detail else .54)/width)
                    zoom = min(zoom, 15., 4800/self.size)
                    if coast is not None:
                        # Leave the subject on a third with the nearest shore
                        # on the opposite side of the same frame.
                        gap = coast-base
                        zoom = min(zoom, .43*WIDTHS[2]/max(.1,abs(dot(gap,right))),
                                   .39*HEIGHTS[2]/max(.1,abs(dot(gap,up))))
                        centre += .46*gap
                    if not tower:
                        zoom = max(zoom, (420 if wide else 560)/self.size)
                centre -= up*((.018 if detail or tower else .045)*HEIGHTS[2]/zoom)
                safety, wet, variety = self.preview(centre, heading, angle, zoom)
                crops = np.maximum(safety, zoom)
                # A framed portrait shouldn't accidentally crop the ends of
                # a bridge. Each aspect can zoom out down to its terrain fit.
                if not surface:
                    limit = np.minimum(.82*WIDTHS/width, .74*HEIGHTS/height)
                    crops = np.maximum(safety, np.minimum(limit, zoom))
                extent = np.max(np.abs(dot(pts-centre, right)))*2
                rise = np.max(np.abs(dot(pts-centre, up)))*2
                occupancy = np.maximum(extent*crops/WIDTHS, rise*crops/HEIGHTS)
                crop_cost = max(0., max(crops)/zoom-1)
                # Cost of clipped features outranks a favourite azimuth.
                score = -4*min(3., crop_cost)-10*max(0., max(occupancy)-.90)
                score -= .005*abs(turn)+.018*abs(angle-preferred)
                if upright:
                    score -= .027*max(0, angle-35)
                if not surface:
                    score += 4*self.sightlines(pts, heading, angle)
                    score += min(1., width/height)*(.95 if sparse else .35)
                    if not sparse:
                        score += .8*min(1., width/max(span[:2]))
                if coast is not None:
                    # A water sample behind a ridge or beyond a crop is not
                    # useful. Check it independently of the foreground.
                    on_screen = (np.abs(dot(patch-centre, right))*crops[2] < .43*WIDTHS[2])
                    on_screen &= np.abs(dot(patch-centre, up))*crops[2] < .36*HEIGHTS[2]
                    if on_screen.any():
                        score += 5*on_screen.mean()*self.sightlines(patch[on_screen], heading, angle)
                    score += 4*self.sightlines(coast[None, :], heading, angle)
                    score += 2.5*min(1., wet/.11)
                if sparse and not wide:
                    # Reward separated limbs and a readable silhouette.
                    score += np.std(r)/max(.1, max(span[:2]))*3.
                if anchor.role == 'shore':
                    score += 2.6*min(1., wet/.26)*min(1., (1-wet)/.36)
                elif sparse or wide:
                    strength = 2.3 if wide or max(span[:2]) < .35*span[2] else .28
                    score += strength*min(1., max(variety, wet)/.24)
                elif not surface:
                    score += .55*min(1., max(variety, wet)/.20)
                if previous:
                    delta = abs((heading-facing+180)%360-180)
                    score += min(delta/32, 1)*1.60 - max(0, delta-43)*(.008 if wide else .032)
                    if abs(crops[2]/previous['crops'][2]-1) < .18 and delta < 20:
                        score -= 2
                if best is None or score > best[0]:
                    best = score, centre, heading, angle, crops
        _, centre, yaw, pitch, crops = best
        if max(crops) > max(24., 7200/self.size):
            return None
        camera = dict(zip(('x', 'y', 'z'), centre))
        camera.update(yaw=yaw, pitch=pitch, zoom=crops[2])
        cam = {key: round(float(v), 4) for key, v in camera.items()}
        margin = max(0., .5-max(abs(centre[:2]))/self.size)
        steep = np.ptp(self.height) > self.size*.4
        arc = min(8., margin*24) * (.53 if steep else 1)
        result = dict(camera=cam, arc=round(arc*(-1 if previous else 1), 2), role=role,
                      anchor=anchor.role)
        result['focus'] = support(pts, cam)
        # In a tall frame allow less lateral travel towards the coast. Alter
        # the aim as well as the crop, so the subject doesn't exit the frame.
        if coast is not None:
            axis, _ = basis(yaw, pitch)
            offset = dot(base-centre, axis)
            budget = max(0., .25*WIDTHS[0]/crops[0]-max(span[:2])*.5)
            if abs(offset) > budget:
                portrait = centre+axis*(offset-np.clip(offset, -budget, budget))
                safety, _, _ = self.preview(portrait, yaw, pitch, crops[0])
                crops[0] = max(safety[0], crops[0])
                result['portrait'] = [round(float(v), 4) for v in portrait]
        result['crops'] = [round(float(v), 4) for v in crops]
        return result

    def direct(self, shots):
        first, second = shots[:2]
        aim = vector(first['camera'])
        nature = 'height' in self.scene
        anchor = self.mesh(aim) if nature else self.street(aim)
        keep_first = anchor is not None and anchor.role in ('cluster', 'ensemble', 'inset')
        if nature and 'view' in second and anchor is not None:
            # Keep a supplied pair that already frames its mesh in context.
            return
        if anchor is None and nature:
            water = self.shoreline(aim, 'view' in first)
            if water is not None:
                # A change of water colour is invisible from a dry viewpoint.
                # Only override a nearby authored frame when the water misses it.
                cam = first['camera']
                _, wet, _ = self.preview(aim, cam['yaw'], cam['pitch'], cam['zoom'])
                keep_first = 'view' in first and wet > .09
                anchor = Anchor(np.array([aim if keep_first else water]), 'shore')
        elif anchor is None and self.foliage and len(self.woods):
            d = np.linalg.norm(self.woods-aim[:2], axis=1)
            near = self.woods[np.argsort(d)[:min(len(d), 18)]]
            if d.min() < self.size*.32:
                trees = np.r_[near.mean(0), self.ground(near).mean()+6.]
                anchor = Anchor(np.array([aim, trees]), 'canopy')
        if anchor is None:
            return
        ref = first
        if anchor.role == 'canopy':
            cam = first['camera']
            ref = dict(first, camera=dict(cam, zoom=min(cam['zoom'], 85/max(1, max(anchor.span)))))
        lead = None if keep_first else self.compose(anchor, ref, 'subject')
        if lead:
            first.update(lead)
        if 'view' in second:
            return
        if anchor.role in ('landmark', 'silhouette', 'district', 'tower', 'cluster', 'ensemble'):
            role = 'setting' if max(anchor.span) < .085*self.size and not keep_first else 'detail'
            next_shot = self.compose(anchor, first, role, first)
        elif anchor.role in ('shore', 'inset'):
            camera = dict(first['camera'], zoom=first['camera']['zoom']*1.48)
            next_shot = self.compose(anchor, dict(first, camera=camera), 'detail', first)
        else:
            next_shot = None
        if next_shot:
            if next_shot['crops'][2] < .95*first['crops'][2]:
                next_shot['role'] = 'setting'
            second.update(next_shot)


def audition(scene, city, heights, shots):
    """Refine only shots for which we have actual subject evidence."""
    subject = scene.get('meta', {}).get('subject')
    if 'height' in scene or scene.get('buildings') or scene.get('trees') or subject is not None:
        plot = Plot(scene, city, heights)
        # A reliable original pick is stronger evidence than the shifted
        # centre. Never replace a supplied sequence or a custom mesh study.
        if (not any('view' in shot for shot in shots) and not scene.get('life')
                and not scene.get('architecture') and isinstance(subject, (list, tuple))
                and len(subject) == 2 and all(type(v) in (float, int) and abs(v) <= plot.size/2 for v in subject)):
            from composition import Scout
            shots[:2] = Scout(plot, subject).compose()
        else:
            plot.direct(shots)
        for i, shot in enumerate(shots):
            if 'focus' in shot:
                continue
            cam = shot['camera']
            aim = vector(cam)
            group = plot.mesh(aim) if 'height' in scene else plot.street(aim, focus=True)
            plot.clear_view(shot, group, shots[i-1] if i else None)
            if group is not None and 'focus' not in shot:
                shot['focus'] = support(group.points, cam)
                shot['anchor'] = group.role
    for i, shot in enumerate(shots):
        if 'role' not in shot:
            ratio = shot['crops'][2]/shots[0]['crops'][2]
            shot['role'] = 'subject' if i == 0 else 'setting' if ratio < .95 else 'detail'
