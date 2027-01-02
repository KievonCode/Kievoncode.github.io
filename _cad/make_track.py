# Design the formula car's night circuit (an original layout) and write what the realistic 3D view draws.
#
#   python _cad/make_track.py
#
# Needs Python 3 with:  pip install numpy scipy pillow
#
# Writes two files to models/circuit/ (the viewer builds the circuit from them, see buildWorld in car-graphics.js):
# - track.json: the lap's centre line every DS mm (position, height, heading, curvature, room to each edge,
#   the road's sideways tilt), the racing line across it and the road's height under it, the barriers,
#   the floodlight masts, the ground's height on a coarse grid, the buildings and grandstands as blocks,
#   the starting grid's slots (mm round the lap, mm left of the centre line), and the lap time the car is scaled to.
# - ground.png: the ground seen from above: grass, asphalt and paved ground in red, green and blue
#   (none of them is water).
#
# The lap is LAYOUT below: straights and corners (real metres and degrees, + turning right). Each corner
# eases in and out (its curvature builds up and dies away along EASE metres, like a real road), so the
# steering never jumps. Two straights are lengthened or shortened so the lap ends exactly where it began.
# The circuit is drawn at MM_PER_M * MAP_SCALE mm per real metre (the car is 1:10; the circuit a little
# smaller again so it doesn't look too big next to the car).
#
# The racing line: out-in-out through every corner, with a late apex. It is the least-curvature line
# inside the track (less a margin for the car's width), with the bending after each apex weighted more,
# so the car turns in a little later, clips the inside later and straightens up sooner, to be quicker on
# the straight after (what drivers do), and with its change of curvature kept small, so the steering is smooth.
#
# This folder (_cad) starts with "_", so GitHub Pages does not publish it.
import os, json, math
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter1d, distance_transform_edt, gaussian_filter
from scipy.optimize import lsq_linear
from scipy.spatial import cKDTree
import scipy.sparse as sp

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "models", "circuit")
MM_PER_M, MAP_SCALE = 100.0, 0.75
M = MM_PER_M * MAP_SCALE          # mm per real metre
DS = 50.0                         # mm between centre line points
HALF = 6.5                        # real metres from the centre line to each edge (a 13 m wide track)
MARGIN = 140.0                    # mm kept between the racing line and each edge (the car is 226 mm wide)
EASE = 35.0                       # real metres over which each corner's curvature builds up and dies away
AVG_SPEED = 4000.0                # mm/s: the lap time is the length over this (about 108 km/h real, on average)

# the lap, from the start line: ("S", metres) or ("C", degrees, radius in metres); + turns right
LAYOUT = [
    ("S", 380),                       # the main straight, past the grandstands and the pits
    ("C", 90, 40),                    # turn 1: a heavy stop into a right-hander
    ("S", 160),
    ("C", -50, 80),                   # turns 2 and 3: quick esses
    ("C", 50, 70),
    ("S", 300),
    ("C", 90, 45),                    # turn 4
    ("S", 750),                       # the back straight
    ("C", -25, 170),                  # turns 5 and 6: a flat-out kink
    ("C", 25, 170),
    ("S", 200),
    ("C", 160, 24),                   # turn 7: the hairpin
    ("S", 180),
    ("C", -70, 50),                   # turn 8
    ("S", 220),
    ("C", 90, 90),                    # turn 9: the long sweeper round the marina
    ("S", 150),
    ("C", -40, 40),                   # turns 10 and 11: the chicane
    ("C", 40, 40),
    ("S", 300),                       # back onto the main straight
]
FIX = (7, 14)                          # the straights lengthened or shortened so the lap closes (the back straight, and the one after turn 8)


def curvature(layout):
    """Curvature (1/m, + right) every DS along the lap (as a real-metre profile), from the layout."""
    step = DS / M
    k = []
    for seg in layout:
        if seg[0] == "S":
            k += [0.0] * int(round(seg[1] / step))
        else:
            ang, r = math.radians(seg[1]), seg[2]
            kk = math.copysign(1 / r, ang); total = abs(ang) * r       # arc length for the turn at full curvature
            e = min(EASE, total * 0.45)                              # each ease takes half its length's turning
            arc = max(0.0, total - e)
            ne, na = int(round(e / step)), int(round(arc / step))
            k += [kk * (i + 0.5) / ne for i in range(ne)] + [kk] * na + [kk * (1 - (i + 0.5) / ne) for i in range(ne)]
    return np.array(k)


def trace(k):
    """The centre line (real metres) from the curvature: heading 0 = towards -X, + turning right (the viewer's)."""
    step = DS / M
    th = np.concatenate([[0], np.cumsum(k * step)])[:-1] + k * step / 2
    x = -np.cumsum(np.cos(th)) * step; z = -np.cumsum(np.sin(th)) * step
    return np.concatenate([[0], x[:-1]]), np.concatenate([[0], z[:-1]]), th, (x[-1], z[-1]), np.sum(k) * step


def closed_layout():
    """Lengthen or shorten the two FIX straights so the lap ends where it starts (position is linear in them)."""
    lay = [list(s) for s in LAYOUT]
    last = max(i for i, s_ in enumerate(lay) if s_[0] == "C")
    lay[last][1] = 360 - sum(s_[1] for i, s_ in enumerate(lay) if s_[0] == "C" and i != last)
    for it in range(4):
        _, _, _, end, turn = trace(curvature(lay))
        J = np.zeros((2, 2))
        for c, f in enumerate(FIX):
            lay[f][1] += 10; _, _, _, e2, _ = trace(curvature(lay)); lay[f][1] -= 10
            J[:, c] = [(e2[0] - end[0]) / 10, (e2[1] - end[1]) / 10]
        d = np.linalg.solve(J, -np.array(end))
        for c, f in enumerate(FIX): lay[f][1] += d[c]
    for f in FIX:
        if lay[f][1] < 80: raise SystemExit("The layout can't close with straight %d this short (%.0f m): change LAYOUT." % (f, lay[f][1]))
    return lay


def racing_line(kc, lo, hi):
    """Offsets n (mm, + left) from the centre line: least curvature, exits weighted, smooth steering."""
    N = len(kc); f = 20; Mn = N // f; H = DS * f               # solved on points 1 m apart (model mm), then spread back
    sel = np.arange(Mn) * f
    k = np.array([kc[(np.arange(s - f // 2, s + f // 2)) % N].mean() for s in sel])
    L = np.array([lo[(np.arange(s - f, s + f)) % N].max() for s in sel]); U = np.array([hi[(np.arange(s - f, s + f)) % N].min() for s in sel])
    # weight: more after each apex (where the corner opens up), so the line straightens sooner
    ka = gaussian_filter1d(np.abs(k), 3, mode="wrap")
    opening = np.maximum(0, -(np.roll(ka, -1) - np.roll(ka, 1))) / (ka.max() * 0.05 + 1e-12)
    w = 1 + 2.5 * np.clip(gaussian_filter1d(opening, 8, mode="wrap"), 0, 1)
    I = sp.identity(Mn, format="csr")
    D2 = (sp.diags([1, -2, 1], [-1, 0, 1], shape=(Mn, Mn), format="lil")); D2[0, Mn - 1] = 1; D2[Mn - 1, 0] = 1; D2 = D2.tocsr() / (H * H)
    D1 = (sp.diags([-1, 1], [0, 1], shape=(Mn, Mn), format="lil")); D1[Mn - 1, 0] = 1; D1 = D1.tocsr() / H
    Wt = sp.diags(np.sqrt(w))
    A = sp.vstack([Wt @ D2, 30.0 * (D1 @ D2)]).tocsr()           # path curvature ~ k - n'', and its rate of change
    b = np.concatenate([np.sqrt(w) * k, 30.0 * (D1 @ k)])
    r = lsq_linear(A, b, bounds=(L, U), lsmr_tol="auto", max_iter=4000, tol=1e-12)
    n = np.interp(np.arange(N), np.arange(Mn + 1) * f, np.concatenate([r.x, r.x[:1]]))
    return gaussian_filter1d(n, 6, mode="wrap")


def walls(cx, cz, th, kc, hl, hr):
    """The barrier's distance from the centre line on each side (mm; 0 = none): a few metres past the edge, more
    on the outside of tighter corners, and never within 3 m of another part of the lap."""
    N = len(cx); R = 1 / np.maximum(np.abs(kc), 1e-9) / M
    wide = 3 + 10 * np.clip((180 - R) / 140, 0, 1)
    out_left = gaussian_filter1d(kc, 40, mode="wrap") > 0       # + curvature turns right: the outside is on the left
    wide = gaussian_filter1d(wide, 40, mode="wrap")
    lx, lz = -np.sin(th), np.cos(th); P = np.stack([cx, cz], 1); tree = cKDTree(P); half = np.maximum(hl, hr)
    res = []
    for side, edge in ((1, hl), (-1, hr)):
        want = edge + M * np.where((side > 0) == out_left, wide, 2.5)
        best = np.zeros(N)
        for f in np.linspace(1, 0, 9):
            w = edge + M * 1.5 + (want - edge - M * 1.5) * f
            Q = P + np.stack([lx, lz], 1) * (side * w)[:, None]
            d, j = tree.query(Q, k=40)
            arc = np.abs(j - np.arange(N)[:, None]); arc = np.minimum(arc, N - arc) * DS
            clear = np.where(arc > 60 * M, d - half[j] - 3 * M, np.inf).min(1) > 0
            best = np.where((best == 0) & clear, w, best)
        has = (best > 0).astype(float)
        res.append(np.where(best > 0, gaussian_filter1d(best, 30, mode="wrap") / np.maximum(gaussian_filter1d(has, 30, mode="wrap"), 1e-6), 0))
    return res


def main():
    os.makedirs(OUT, exist_ok=True)
    lay = closed_layout()
    kr = curvature(lay)                                         # 1/real metre
    x, z, th, end, turn = trace(kr)
    N = len(kr)
    # close the last few millimetres of rounding exactly, and work in model mm from here on
    x = x - end[0] * np.arange(N) / N; z = z - end[1] * np.arange(N) / N
    cx, cz = x * M, z * M; kc = kr / M; turn = 2 * math.pi * round(turn / (2 * math.pi))
    # start the lap a third of the way down the main straight
    s0 = int(round(lay[0][1] * 0.35 * M / DS))
    cx, cz, th, kc = [np.roll(a, -s0) for a in (cx, cz, th, kc)]
    th = np.unwrap(th); th = th - (th[0] - np.arctan2(-(cz[1] - cz[0]), -(cx[1] - cx[0])))
    if th[-1] - th[0] > math.pi: pass
    cx, cz = cx - cx[0], cz - cz[0]
    L = N * DS
    hl = np.full(N, HALF * M); hr = np.full(N, HALF * M)
    near0 = np.minimum(np.arange(N), N - np.arange(N)) * DS
    wider = np.clip(1 - (near0 - 250 * M) / (100 * M), 0, 1)    # the main straight is a little wider
    hl += wider * 1.0 * M; hr += wider * 1.0 * M
    # heights: gentle rises and falls round the lap (a few metres), and corners tilted a little into the turn
    s = np.arange(N) / N * 2 * math.pi
    cy = (2.2 * np.sin(s + 0.4) + 1.1 * np.sin(2 * s + 2.0) + 0.5 * np.sin(5 * s + 1.0)) * M
    bank = np.clip(gaussian_filter1d(kc, 30, mode="wrap") * 90, -0.045, 0.045)   # + left side higher
    n = racing_line(kc, -(hr - MARGIN), hl - MARGIN)
    ry = cy + n * bank
    wl, wr = walls(cx, cz, th, kc, hl, hr)
    lx, lz = -np.sin(th), np.cos(th)
    print("lap %.0f m real (%.0f mm), %d points, turns %.0f degrees, line %.0f to %.0f mm"
          % (L / M, L, N, math.degrees(turn), n.min(), n.max()))

    # ---- the surroundings ----
    P = np.stack([cx, cz], 1); tree = cKDTree(P)
    pad = 140 * M
    gx0, gz0, gx1, gz1 = cx.min() - pad, cz.min() - pad, cx.max() + pad, cz.max() + pad
    R = 1024 / max(gx1 - gx0, gz1 - gz0)                       # pixels per mm
    Wp, Hp = int((gx1 - gx0) * R), int((gz1 - gz0) * R)
    px = lambda X, Z: ((X - gx0) * R, (Z - gz0) * R)
    yy, xx = np.mgrid[0:Hp, 0:Wp]
    wx, wz = gx0 + (xx + 0.5) / R, gz0 + (yy + 0.5) / R
    dist, idx = tree.query(np.stack([wx.ravel(), wz.ravel()], 1)); dist = dist.reshape(Hp, Wp); idx = idx.reshape(Hp, Wp)
    inner = Image.new("L", (Wp, Hp), 0); ImageDraw.Draw(inner).polygon([px(a, b) for a, b in zip(cx, cz)], fill=1)
    inside = np.array(inner) > 0
    inside_ = inside & (dist > 50 * M)
    # blocks: [x, z, length, depth, angle, y0, y1, kind] (1 grandstand, 2 the hotel, 3 other buildings)
    blocks = []
    def along(i, side, off, length, depth, height, kind):
        i %= N; d = np.array([-math.cos(th[i]), -math.sin(th[i])]); l = np.array([lx[i], lz[i]])
        c = np.array([cx[i], cz[i]]) + l * side * (off + depth / 2)
        ang = math.atan2(d[1], d[0]); g = cy[i] - 0.3 * M
        # never over the track: all of the block at least 4 m from the track's edge
        ex, ez = d, np.array([-d[1], d[0]])
        for a in np.linspace(-0.5, 0.5, 7):
            for b in np.linspace(-0.5, 0.5, 5):
                q = c + ex * a * length + ez * b * depth
                dd, kk = tree.query(q)
                if dd < max(hl[kk], hr[kk]) + 4 * M: return
        blocks.append([round(float(c[0])), round(float(c[1])), round(float(length)), round(float(depth)), round(ang, 3), round(float(g)), round(float(g + height)), kind])
    wall_at = lambda i, side: (wl if side > 0 else wr)[i % N] or (hl if side > 0 else hr)[i % N] + 3 * M
    main_side = 1                                                # grandstands on the left of the main straight, pits on the right
    for k in range(-5, 5):                                       # the main grandstand, in sections
        i = int(k * 55 * M / DS)
        along(i, main_side, wall_at(i, main_side) + 2 * M, 52 * M, 22 * M, 16 * M, 1)
    for k in range(-4, 4):                                       # the pit garages and the paddock buildings behind
        i = int((k * 60 + 20) * M / DS)
        along(i, -1, hr[i % N] + 20 * M, 56 * M, 16 * M, 9 * M, 3)
        along(i, -1, hr[i % N] + 50 * M, 50 * M, 24 * M, 14 * M + (k % 3) * 5 * M, 3)
    # grandstands on the outside of the big stops, and a few buildings round the back
    acc = np.cumsum([0] + [int(round((s_[1] if s_[0] == "S" else abs(math.radians(s_[1])) * s_[2]) * M / DS)) for s_ in lay])
    corner = [i for i, s_ in enumerate(lay) if s_[0] == "C"]
    for ci in (corner[0], corner[4], corner[7], corner[9], corner[10]):   # turn 1, turn 4, the hairpin, the sweeper, the chicane
        mid = int((acc[ci] + acc[ci + 1]) / 2) - s0; side = 1 if lay[ci][1] > 0 else -1   # a right turn's outside is on the left (+)
        for k in (-1, 0, 1):
            i = mid + int(k * 45 * M / DS)
            along(i, side, wall_at(i, side) + 3 * M, 42 * M, 16 * M, 12 * M, 1)
    # the hotel: a tall lit block on the marina's shore, inside the sweeper
    ci = corner[9]; mid = int((acc[ci] + acc[ci + 1]) / 2) - s0; side = -1 if lay[ci][1] > 0 else 1
    along(mid, side, hl[mid % N] + 30 * M, 90 * M, 30 * M, 45 * M, 2)
    for i in range(0, N, int(260 * M / DS)):                    # scattered buildings in the paved areas
        for side in (1, -1):
            c = np.array([cx[i], cz[i]]) + np.array([lx[i], lz[i]]) * side * 75 * M
            ci_, cj_ = int((c[1] - gz0) * R), int((c[0] - gx0) * R)
            if 0 <= ci_ < Hp and 0 <= cj_ < Wp and not inside_[ci_, cj_]:
                along(i, side, 60 * M, 40 * M, 30 * M, (10 + (i * 7 % 13)) * M, 3)
    water = (inside & (dist > 55 * M)) | (~inside & (dist > 120 * M))    # the marina in the infield, the sea past the paddock
    pads = Image.new("L", (Wp, Hp), 0); dp = ImageDraw.Draw(pads)
    for B in blocks:                                             # paved ground under and round every block
        c_, s_ = math.cos(B[4]), math.sin(B[4]); hx, hz = B[2] / 2 + 8 * M, B[3] / 2 + 8 * M
        dp.polygon([px(B[0] + c_ * a * hx - s_ * e * hz, B[1] + s_ * a * hx + c_ * e * hz) for a, e in ((-1, -1), (1, -1), (1, 1), (-1, 1))], fill=1)
    pads = np.array(pads) > 0
    water = (gaussian_filter(water.astype(float), 3) > 0.5) & ~pads
    grass = (dist < 40 * M) & ~water & ~pads
    paved = ~grass & ~water
    # asphalt: run-off on the outside of the corners (out to the barrier), and the pit lane beside the main straight
    asp = Image.new("L", (Wp, Hp), 0); da = ImageDraw.Draw(asp)
    for side, w, edge in ((1, wl, hl), (-1, wr, hr)):
        for i in range(0, N - 4, 4):
            j = i + 4
            if w[i] > edge[i] + 5 * M and w[j] > edge[j] + 5 * M:
                q = [(cx[i] + lx[i] * side * edge[i], cz[i] + lz[i] * side * edge[i]), (cx[j] + lx[j] * side * edge[j], cz[j] + lz[j] * side * edge[j]),
                     (cx[j] + lx[j] * side * w[j], cz[j] + lz[j] * side * w[j]), (cx[i] + lx[i] * side * w[i], cz[i] + lz[i] * side * w[i])]
                da.polygon([px(*p) for p in q], fill=1)
    pit = [k % N for k in range(-int(300 * M / DS), int(230 * M / DS))]
    for a, b in zip(pit[:-4:4], pit[4::4]):
        o0, o1 = -(hr[a] + 4 * M), -(hr[a] + 18 * M)
        q = [(cx[a] + lx[a] * o0, cz[a] + lz[a] * o0), (cx[b] + lx[b] * o0, cz[b] + lz[b] * o0), (cx[b] + lx[b] * o1, cz[b] + lz[b] * o1), (cx[a] + lx[a] * o1, cz[a] + lz[a] * o1)]
        da.polygon([px(*p) for p in q], fill=1)
    asphalt = (np.array(asp) > 0) & ~water
    rgb = np.stack([grass & ~asphalt, asphalt, paved & ~asphalt], 2).astype(np.uint8) * 255
    Image.fromarray(rgb, "RGB").save(os.path.join(OUT, "ground.png"), optimize=True)
    water_y = cy.min() - 2.0 * M
    # the ground's height every 8 pixels: the track's height nearby, fading to level ground, the marina's bed under water
    step = 8; gw, gh = Wp // step + 1, Hp // step + 1
    gy = []
    for j in range(gh):
        for i in range(gw):
            X, Z = gx0 + i * step / R, gz0 + j * step / R
            d, k = tree.query([X, Z]); yy0 = j * step; xx0 = i * step
            wet = water[min(Hp - 1, yy0), min(Wp - 1, xx0)]
            t = np.clip((d - 20 * M) / (60 * M), 0, 1)
            gy.append(int(round(water_y - 3 * M if wet else (cy[k] * (1 - t) + np.mean(cy) * t - 0.3 * M))))
    # floodlight masts: every 70 m or so, behind the barrier on the outside, lamps aimed down at the track ahead
    lights = []
    gap = int(70 * M / DS)
    for i in range(0, N, gap):
        side = 1 if gaussian_filter1d(kc, 60, mode="wrap")[i] > 0 else -1
        if (i // gap) % 3 == 2: side = -side
        off = wall_at(i, side) + 2.5 * M
        p = np.array([cx[i] + lx[i] * side * off, cy[i] + 30 * M, cz[i] + lz[i] * side * off])
        tgt = int(i + 25 * M / DS) % N; t = np.array([cx[tgt] + lx[tgt] * n[tgt], cy[tgt], cz[tgt] + lz[tgt] * n[tgt]])
        d = t - p; d /= np.linalg.norm(d)
        lights.append([round(float(p[0])), round(float(p[1])), round(float(p[2])), round(float(d[0]), 3), round(float(d[1]), 3), round(float(d[2]), 3), 12])

    # the starting grid: ten slots behind the start line, 8 m apart and staggered left and right; pole is on the
    # racing line (where the car waits), the others alternate across the track
    grid = []
    for j in range(10):
        sc_ = L - (450 + j * 8 * M); i = int(round(sc_ / DS)) % N
        room = min(hl[i], hr[i]) - 200
        pole = float(np.clip(n[int(round((L - 450) / DS)) % N], -room, room))
        o = pole if j % 2 == 0 else float(np.clip(pole - math.copysign(5 * M, pole if abs(pole) > 1 else 1), -room, room))
        grid.append([round(float(sc_)), round(o)])
    r1 = lambda a, d=1: [round(float(v), d) for v in a]
    WALL_STEP = 4
    track = {"about": "Made by _cad/make_track.py (an original layout). Units: mm at 1:10 scale (and MAP_SCALE); Y up.",
             "lapLength": L, "DS": DS, "scale": M, "turn": turn, "water": round(float(water_y)), "lapTime": round(L / AVG_SPEED, 1),
             "cx": r1(cx), "cz": r1(cz), "cy": r1(cy, 2), "th": r1(th, 5), "kc": [float("%.4g" % v) for v in kc], "n": r1(n), "ry": r1(ry, 2),
             "bank": [round(float(v), 4) for v in bank], "hl": r1(hl, 0), "hr": r1(hr, 0), "lights": lights, "mapScale": MAP_SCALE,
             "ground": "models/circuit/ground.png", "gbox": r1([gx0, gz0, gx0 + Wp / R, gz0 + Hp / R], 0),
             "gh": {"w": gw, "h": gh, "step": step / R, "y": gy}, "blocks": blocks, "grid": grid,
             "wallStep": WALL_STEP, "wl": [int(v) for v in wl[::WALL_STEP]], "wr": [int(v) for v in wr[::WALL_STEP]]}
    with open(os.path.join(OUT, "track.json"), "w") as f: json.dump(track, f, separators=(",", ":"))
    # a picture to check by eye (not published: it's in _cad)
    im = Image.fromarray(rgb, "RGB").resize((Wp * 2, Hp * 2)); dv = ImageDraw.Draw(im)
    p2 = lambda X, Z: ((X - gx0) * R * 2, (Z - gz0) * R * 2)
    dv.line([p2(a, b) for a, b in zip(cx, cz)], fill=(255, 255, 0), width=1)
    dv.line([p2(a + u * q, b + v * q) for a, b, u, v, q in zip(cx, cz, lx, lz, n)], fill=(255, 0, 0), width=2)
    for B in blocks:
        c_, s_ = math.cos(B[4]), math.sin(B[4])
        dv.polygon([p2(B[0] + c_ * a * B[2] / 2 - s_ * e * B[3] / 2, B[1] + s_ * a * B[2] / 2 + c_ * e * B[3] / 2) for a, e in ((-1, -1), (1, -1), (1, 1), (-1, 1))], outline=(255, 255, 255))
    for l in lights: dv.ellipse([p2(l[0], l[2])[0] - 2, p2(l[0], l[2])[1] - 2, p2(l[0], l[2])[0] + 2, p2(l[0], l[2])[1] + 2], fill=(255, 0, 255))
    dv.ellipse([p2(cx[0], cz[0])[0] - 5, p2(cx[0], cz[0])[1] - 5, p2(cx[0], cz[0])[0] + 5, p2(cx[0], cz[0])[1] + 5], outline=(0, 255, 255), width=2)
    im.save(os.path.join(HERE, "circuit_check.png"))
    print("track.json %.0f kB, ground.png %.0f kB, %d blocks, %d masts, lap time %.1f s"
          % (os.path.getsize(os.path.join(OUT, "track.json")) / 1e3, os.path.getsize(os.path.join(OUT, "ground.png")) / 1e3, len(blocks), len(lights), L / AVG_SPEED))


if __name__ == "__main__":
    main()
