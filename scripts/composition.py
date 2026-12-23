"""Compose two automatic views of a requested location, using only the final geometry.

For each azimuth, march a small elevation/land-use proxy from the viewer
into the plot. The upper envelope is monotone in each column. Inverting
it gives the nearest visible material, including vertical walls. This is
build-time analysis; the player still draws the original, full geometry.
"""
from math import cos, sin, radians
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, maximum_filter, minimum_filter
from framing import WIDTHS, HEIGHTS, basis, dot, support

OPEN, PATH, GREEN, WATER, LEAVES, ROOF, WALL, ROCK, OUTSIDE = range(9)


class Scout:
    count = 225

    def __init__(self, plot, subject):
        self.plot = plot
        self.scene = scene = plot.scene
        self.land = 'height' in scene
        self.size = plot.size
        self.step = self.size / (self.count - 1)
        axis = np.linspace(-self.size/2, self.size/2, self.count)
        self.x, self.y = np.meshgrid(axis, axis)
        self.ground = plot.sample(plot.height, self.x, self.y)
        self.material = np.zeros_like(self.ground, dtype=np.uint8)
        self.top = self.ground.copy()
        self.activity = np.zeros_like(self.ground)
        self.pick = self.point(*subject)
        self.r = np.hypot(self.x-subject[0], self.y-subject[1])/self.size
        self.paint()
        self.context, self.detail, self.kind = self.targets()

    def point(self, x, y):
        return np.array([x, y, self.plot.ground([x, y])[0]])

    def index(self, x, y):
        def q(v):
            return np.rint((v/self.size+.5)*(self.count-1)).astype(int).clip(0, self.count-1)
        return q(y), q(x)

    def paint(self):
        sc = self.scene
        n = self.count
        def coords(ring):
            return [(round((p[0]/self.size+.5)*(n-1)), round((p[1]/self.size+.5)*(n-1)))
                    for p in ring]

        def mask(rings):
            im = Image.new('L', (n, n))
            paint = ImageDraw.Draw(im)
            for i, ring in enumerate(rings):
                if len(ring) >= 3:
                    paint.polygon(coords(ring), int(i == 0))
            return np.asarray(im) != 0

        if self.land:
            if self.plot.cover is not None:
                cov = self.plot.sample(self.plot.cover, self.x, self.y, 0)
                self.material[np.isin(cov, (1, 2, 3))] = GREEN
                self.material[np.isin(cov, (4, 5))] = ROCK
            paths = Image.new('L', (n, n))
            draw = ImageDraw.Draw(paths)
            for k in ('road', 'path', 'steps', 'rail'):
                for path in sc.get('lines', {}).get(k, []):
                    xy = coords(path.get('points', []) if isinstance(path, dict) else path)
                    if len(xy) > 1:
                        draw.line(xy, 1, 2 if k == 'road' else 1)
            self.material[np.asarray(paths) != 0] = PATH
            if self.plot.water is not None:
                self.material[self.plot.sample(self.plot.water, self.x, self.y, 0) > 90] = WATER
            for p in sc.get('points', []):
                if p.get('kind') in ('waterfall', 'viewpoint', 'peak', 'arch', 'hut'):
                    self.activity[self.index(p['x'], p['y'])] += 1
        else:
            for key, kind in (('lawns', GREEN), ('roads', PATH), ('paths', PATH),
                              ('walk', PATH), ('water', WATER)):
                for poly in sc.get(key, []):
                    self.material[mask(poly['r'] if isinstance(poly, dict) else poly)] = kind
            for p in sc.get('furniture', []):
                self.activity[self.index(p['x'], p['y'])] += 1
            for line in sc.get('markings', []):
                if line:
                    self.activity[self.index(*line[0][:2])] += .75
            # Approximate building occlusion with the same height rules as the
            # indoor compiler. Honour inner courts, ground datums and parts.
            from interiors import style_for
            bases = (sc.get('terrain') or {}).get('buildingBases', {})
            level = sc['meta'].get('level', 3.2)
            for b in sc.get('buildings', []):
                ring = b.get('ring', [])
                if len(ring) < 3:
                    continue
                pixels = mask([ring, *(b.get('holes') or [])])
                if not pixels.any():
                    continue
                area = float(pixels.sum())*self.step**2
                style = style_for(self.plot.city, b, area, level) if 'id' in b else {}
                if style.get('skip'):
                    continue
                height = style.get('height') or b.get('h') or (
                    (b.get('lv') or style.get('levels') or 3)*(style.get('floor') or level))
                base = (b.get('terrainSection') or {}).get('base', bases.get(b.get('of') or b.get('id')))
                if base is None:
                    base = np.median(self.ground[pixels])
                self.top[pixels] = np.maximum(self.top[pixels], base+height+(b.get('rh') or 0)*.5)
                self.material[pixels] = ROOF
        # A canopy is porous. Use only its core as an actual obstruction.
        if len(self.plot.woods):
            j, i = self.index(*self.plot.woods.T)
            grove = np.zeros((n, n), bool)
            grove[j, i] = True
            grove = maximum_filter(grove, size=2*min(5, round(1.8/self.step))+1)
            grove &= (self.material != ROOF) & (self.material != WATER)
            self.top[grove] += 6.
            self.material[grove] = LEAVES

    def targets(self):
        """Relate the picked location to a legible nearby feature."""
        m = self.material
        wet = m == WATER
        shore = maximum_filter(wet, 3) & ~wet
        trees = (m == GREEN) | (m == LEAVES)
        road = m == PATH
        wall = (m == ROOF)
        open_air = ~wall & ~wet
        blur = lambda a: gaussian_filter(a.astype(float), self.count*.032)
        access = blur(road)
        greenery = blur(trees)
        footfall = blur(self.activity)
        scale = max(.005, footfall.max())
        score = .7*access+1.25*footfall/scale+1.2*greenery*(1-greenery)
        score += .45*blur(wall)+.15*open_air
        score += 1.2*shore*min(1., wet.mean()/.03)
        if self.land:
            score += .9*shore+1.15*greenery*(1-greenery)
            score += np.minimum(1, np.hypot(*np.gradient(self.ground, self.step)))*.25
        score *= np.exp(-(self.r/(.34 if self.land else .16))**2)
        score *= np.clip((.5-np.maximum(abs(self.x), abs(self.y))/self.size)/.105, 0., 1.)
        score[wall | wet] = 0
        kind = 'terrain' if self.land else 'neighbourhood'
        a = self.pick.copy()
        # Keep both banks/levels in play when a mapped drop is near the request.
        drops = (self.scene['meta'].get('hydrology') or {}).get('drops', [])
        if self.land and drops:
            drop = min(drops, key=lambda item: np.linalg.norm(item['lip']-a[:2]))
            lip, pool = (self.point(*drop[k]) for k in ('lip', 'landing'))
            if (np.linalg.norm(lip[:2]-a[:2]) < .18*self.size and
                    lip[2]-pool[2] > .45*drop['drop']):
                return np.array([a, lip, pool]), np.array([lip, pool]), 'cascade'
        falls = [self.point(p['x'], p['y']) for p in self.scene.get('points', [])
                 if p.get('kind') == 'waterfall'] if self.land else []
        if falls:
            top = min(falls, key=lambda p: np.linalg.norm(p[:2]-a[:2]))
            near = np.hypot(self.x-top[0], self.y-top[1])/self.size
            if np.linalg.norm(top[:2]-a[:2]) < .18*self.size:
                downhill = (top[2]-self.ground)*np.exp(-(near/.22)**2)
                if wet.any():
                    downhill = downhill*(1+2*wet)
                j, i = np.unravel_index(downhill.argmax(), downhill.shape)
                foot = self.point(self.x[j,i], self.y[j,i])
                if foot[2] < top[2]-.018*self.size:
                    return np.array([a, top, foot]), np.array([top, foot]), 'cascade'
        if not score.any():
            return a[None, :], a[None, :], kind
        # The second shot should reach the edge of a square, boardwalk,
        # street or grove rather than simply enlarge its empty centre.
        if self.land and shore.any() and self.r[shore].min() < .48:
            # Sample a stretch of coastline. A lone near-shore cell often
            # belongs to a narrow tip, a pond, or an inlet in the corner.
            kind = 'coast' if self.scene['meta'].get('sea') else 'waterside'
            broad = gaussian_filter(wet.astype(float), self.count*.068)
            landward = gaussian_filter(self.ground, self.count*.074)-self.ground
            features = .9+access+greenery*1.45
            if kind == 'coast':
                features *= 1.+np.clip(landward/(self.size*.05), 0., 1.)
            safe = np.clip((.5-np.maximum(abs(self.x), abs(self.y))/self.size)/.105, .25, 1.)
            score = shore*features*safe*(.15+broad)*np.exp(-(self.r/.39)**2)
        else:
            score *= .33+.67*np.clip(self.r/.092, 0., 1.)
        j, i = np.unravel_index(score.argmax(), score.shape)
        b = self.point(self.x[j, i], self.y[j, i])
        jj, ii = self.index(*a[:2])
        if m[jj, ii] == ROOF:
            a[2] += .45*(self.top[jj, ii]-a[2])
        c = self.point(*(.45*a+.55*b)[:2])
        if kind == 'coast':
            c = a
        if kind == 'waterside':
            # Keep the outlet or footpath and the body of water in context.
            band = wet & (np.hypot(self.x-b[0], self.y-b[1]) < self.size*.13)
            if band.any():
                pool = self.point(self.x[band].mean(), self.y[band].mean())
                return np.array([a, b, pool]), np.array([b, pool]), kind
        # Leave room for a tower if the input is on its footprint.
        return np.array([self.pick, a, b]), np.array([b, c]), kind

    def columns(self, yaw):
        """Sample columns at fixed camera-right positions, near to far."""
        a = radians(yaw)
        side = np.linspace(-.72, .72, 245)*self.size
        front = np.linspace(.72, -.72, 321)*self.size
        x = cos(a)*front - sin(a)*side[:, None]
        y = sin(a)*front + cos(a)*side[:, None]
        keep = np.maximum(abs(x), abs(y)) < .497*self.size
        idx = self.index(x, y)
        return side, front, keep, self.ground[idx], self.top[idx], self.material[idx], self.activity[idx]

    def evaluate(self, columns, yaw, pitch, close, previous):
        side, front, keep, ground, top, mat, activity = columns
        right, up = basis(yaw, pitch)
        points = self.detail if close else self.context
        # Fit projected extrema, not just the midpoint of the ground segment.
        ref = (points.min(0)+points.max(0))/2
        x = dot(points-ref, right)
        y = dot(points-ref, up)
        if not close and self.kind == 'neighbourhood':
            ref = .65*self.pick + .35*points[-1]
        elif close and self.kind != 'cascade':
            if self.kind == 'coast':
                ref = .36*points[0]+.64*points[-1]
            elif self.kind == 'waterside':
                ref = .93*points[0]+.07*points[-1]
            else:
                ref = .74*points[0] + .26*points[-1]
        elif self.kind == 'cascade':
            ref += .5*(x.min()+x.max())*right+.5*(y.min()+y.max())*up
        if not self.land:
            # Aim above street level but keep the street in the lower middle.
            ref[2] += min(6., .022*self.size)
        desired = (.32 if close else .61)*self.size
        if self.land:
            desired *= 1.20
        if self.kind in ('coast', 'waterside'):
            desired = (.425 if close else .78)*self.size
        if self.kind == 'cascade':
            desired = (.34 if close else .61)*self.size
        dx, dy = dot(points-ref, right), dot(points-ref, up)
        width = max(desired, abs(dx).max()/.39, abs(dy).max()*1.6/.365)
        centre_x, centre_y = dot(ref, right), dot(ref, up)
        b = radians(pitch)
        base = ground*cos(b)-front*sin(b)
        # Allow the visible top of a facade, but never frame below a cut edge.
        heights = top*cos(b)-front*sin(b)
        high = np.max(np.where(keep, heights, -np.inf), axis=1)
        low = np.min(np.where(keep, base, np.inf), axis=1)
        # Pull the composition a little inboard on a boundary. Keep the
        # requested point and its projected visual weight in the composition.
        xoff = np.clip(-centre_x, -.19*width, .19*width)
        yoff = np.clip(np.median(self.ground[::20, ::20])*cos(b)-centre_y,
                       -.21*width/1.6, .21*width/1.6)
        shifts = np.array([[0., 0.], [.50*xoff, .5*yoff], [xoff, yoff],
                           [xoff, 0.], [0., yoff]])
        across = abs(side[:, None]-centre_x-shifts[:, 0])
        margin = np.maximum(0., np.minimum(high[:, None]-centre_y-shifts[:, 1],
                                            centre_y+shifts[:, 1]-low[:, None]))
        safety = .545/np.maximum(.001, np.maximum(across[:, :, None]/WIDTHS,
                                                    margin[:, :, None]/HEIGHTS).min(0))
        desired_zoom = WIDTHS[2]/width
        fill = np.maximum(abs(dx[None, :]-shifts[:, :1]).max(1)[:, None]/WIDTHS,
                          abs(dy[None, :]-shifts[:, 1:]).max(1)[:, None]/HEIGHTS)
        preferred = np.minimum(desired_zoom, .405/np.maximum(.0001, fill))
        # Avoid extreme tight crops. An occasional small corner of background
        # is less distracting than losing the destination altogether.
        crops = np.maximum(preferred, np.minimum(safety, 1.48*preferred))
        clip = np.maximum(0., crops*fill-.43)
        loss = 16*clip.max(1)+np.maximum(0., safety/crops-1).clip(0, 2).mean(1)*3
        loss += .6*np.abs(np.log(crops[:, 2]/desired_zoom))
        loss += .66*np.linalg.norm(shifts, axis=1)/width
        choice = loss.argmin()
        crops = crops[choice]
        off = shifts[choice]
        centre = ref + off[0]*right + off[1]*up
        centre_x += off[0]
        centre_y += off[1]
        w, h = WIDTHS[2]/crops[2], HEIGHTS[2]/crops[2]
        if previous:
            turn = abs((yaw-previous['camera']['yaw']+180) % 360-180)
        cols = np.rint((centre_x+np.linspace(-.49, .49, 43)*w-side[0])/(side[1]-side[0])).astype(int)
        rows = centre_y+np.linspace(-.49, .49, 27)*h
        cc = cols.clip(0, len(side)-1)
        # Monotone horizons permit one batched binary search. Separated
        # numeric ranges serve as the column index.
        skyline = np.maximum.accumulate(np.where(keep[cc], heights[cc], -np.inf), axis=1)
        gap = 4*(float(self.top.max()-self.ground.min())+self.size+1)
        offset = gap*np.arange(len(cc))[:, None]
        profile = offset + np.clip(skyline-centre_y, -gap*.45, gap*.45)
        step = np.searchsorted(profile.ravel(), offset+rows-centre_y)-len(front)*np.arange(len(cc))[:, None]
        idx = (cc[:, None], step.clip(0, len(front)-1))
        visible = mat[idx].copy()
        wall = (visible == ROOF) & (heights[idx]-rows > max(self.step*1.5, .9))
        visible[wall] = WALL
        blank = (rows < low[cc, None]) | (rows > high[cc, None]) | (cols != cc)[:, None]
        visible[blank] = OUTSIDE
        centre_patch = visible[11:-11, 7:-7]
        amount = np.bincount(visible.ravel(), minlength=9)/visible.size
        focus = np.bincount(centre_patch.ravel(), minlength=9)/centre_patch.size
        score = -float(loss[choice])-22*amount[OUTSIDE]-9*focus[OUTSIDE]
        # Bright but unreadable plates and overfilled tree crowns need
        # context. Reward several visible materials and a distinct foreground.
        score += 1.9*(1-np.dot(amount, amount))
        score += 1.1*(1-np.dot(focus, focus))
        score -= .012*abs(pitch-(35 if close else 40))
        # How much of the selected point is hidden by nearer terrain, roofs
        # or crowns? The ground point can be inside a mapped building.
        at = np.rint((dot(points, right)-side[0])/(side[1]-side[0])).astype(int).clip(0,len(side)-1)
        along = points[:, 0]*cos(radians(yaw))+points[:, 1]*sin(radians(yaw))
        near = (front > along[:, None]+max(self.step*2, 2)) & keep[at]
        occlusion = np.max(np.where(near, heights[at], -np.inf), axis=1)-dot(points, up)
        hidden = np.clip(occlusion/(.042*self.size)+.12, 0., 1.)
        score -= 1.8*hidden.mean()+.75*hidden[0]
        if self.land:
            # A bank alone is insufficient. Prefer an oblique view with both
            # levels, a path, a tree line or other visible scale references.
            z = ground[idx][~blank]
            if z.size:
                relief = np.percentile(z, 95)-np.percentile(z, 5)
                score += 1.85*min(1., relief/(.20*self.size))
                score += .7*min(1., np.std(z)/(.10*self.size))
            score += 1.5*min(1, amount[WATER]/.21, (1-amount[WATER])/.53)
            score += .76*min(1, amount[LEAVES]/.12)+.56*min(1, amount[PATH]/.04)
            score += .6*min(1, focus[WATER]/.08)
            if self.kind == 'cascade':
                score += 2.5*min(1, max(0., (dy[-2]-dy[-1])/h)/.56)
                # The viewer is downstream. Avoid looking into the back
                # of a falling surface even when the plateau is attractive.
                run = points[-1,:2]-points[-2,:2]
                face = (along[-1]-along[-2])/max(.01, np.linalg.norm(run))
                score += 3.1*face-.044*max(0., pitch-40)
                score -= hidden[-1]*1.8
            elif self.kind == 'coast':
                high, low = (1, 0) if close else (0, -1)
                score += 1.4*min(1., max(0, (dy[high]-dy[low])/h)/.36)
                score += 1.1*min(1., amount[WATER]/.20) + .75*min(1., amount[ROCK]/.26)
                score -= .022*max(0., pitch-34)
            elif self.kind == 'waterside':
                score += 1.35*min(1., amount[WATER]/.25)+.75*min(1., amount[LEAVES]/.20)
                score -= .038*max(0., pitch-40)
        else:
            score -= 3.7*amount[ROOF]+2.5*focus[ROOF]
            score += 1.55*min(1, amount[WALL]/.18)-5*max(0, amount[WALL]-.39)
            score += .9*min(1, amount[PATH]/.15)+.85*min(1, focus[PATH]/.16)
            score += .95*min(1, amount[LEAVES]/.09)+.82*min(1, amount[WATER]/.16)
            score -= 2*max(0, focus[LEAVES]-.50)
            score += .6*min(1., np.where(blank, 0., activity[idx]).mean()/.018)
        if previous:
            score += 1.45*min(turn/52, 1)-.006*max(0, turn-98)
            score -= max(0., 1.32-crops[2]/previous['crops'][2])
        return float(score), centre, crops

    def compose(self):
        result = []
        # Search an establishing view and then a closer, distinct angle.
        # Reuse the same slices for the two passes.
        angles = range(-165, 181, 30)
        scans = {yaw:self.columns(yaw) for yaw in angles}
        for close in (False, True):
            best = None
            for yaw, columns in scans.items():
                for pitch in (25, 34, 43, 54, 65):
                    score, centre, crops = self.evaluate(columns, yaw, pitch, close, result[0] if close else None)
                    if best is None or score > best[0]:
                        best = score, centre, crops, yaw, pitch
            _, centre, crops, yaw, pitch = best
            camera = dict(zip(('x', 'y', 'z'), centre.round(4).tolist()))
            camera.update(yaw=yaw, pitch=pitch, zoom=round(float(crops[2]), 4))
            travel = np.clip(.5-max(abs(centre[:2]))/self.size, .035, .37)
            arc = min(7., 23*travel)*(-1 if close else 1)
            target = self.detail if close else self.context
            focus = support(target, camera)
            result.append(dict(camera=camera, crops=crops.round(4).tolist(), focus=focus,
                               anchor=self.kind, role='detail' if close else 'subject',
                               arc=round(float(arc), 3)))
        return result
