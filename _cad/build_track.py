# Convert the Yas Marina circuit model (a .glb file) into what the formula car's realistic 3D view draws.
#
#   python _cad/build_track.py                        (reads the .glb from Downloads, the default below)
#   python _cad/build_track.py <circuit.glb>
#
# Needs Python 3 with:  pip install numpy pillow scipy scikit-image
#
# Writes two files to models/yas/ (the viewer builds its own, simpler circuit from them):
# - track.json: the lap, worked out from the model's track surface: its centre line every DS mm
#   (position, height, heading, curvature, room to each edge) and the racing line across it (with the
#   road's height and sideways tilt under it, where the car drives), plus
#   every floodlight mast round the circuit (where it is and where its lamps point).
# - ground.png: the ground seen from above, grass, asphalt and paved ground in red, green and blue (none of
#   them is the marina's water); track.json also has the ground's height on a coarse grid, every building
#   and grandstand as a block (where, how big, which way, how high), and how far the barriers are from the
#   track. None of the model's own meshes or textures are used (so none of its sponsors' logos either).
#
# How the lap is found: the racing surface (the "roada" material) is drawn from above into a
# picture, thinned to a one-pixel line down the middle of every road, and the lap is the shortest
# way along those lines through the WAYPOINTS below (in order, in the model's metres), so it takes
# the 2021 layout's corners and not the pit lane or the older layout's roads. It is then smoothed,
# started at the start lights and scaled so one lap is exactly LAP_M metres at 1:10 scale (the car
# is 1:10, so 1 m of the real circuit is 100 mm), then by MAP_SCALE so it doesn't look too big beside the car.
#
# The racing line is the "minimum curvature" line (the one lap-time tools start from): inside the
# track, less a margin for the car's width, the path that bends as little as possible.
#
# This folder (_cad) starts with "_", so GitHub Pages does not publish it.
import sys, os, io, json, gzip, re, struct, math
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.sparse.csgraph import dijkstra, connected_components
from scipy.cluster.hierarchy import linkage, fcluster
import scipy.sparse as sparse
from skimage.morphology import skeletonize, closing, disk

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.expanduser("~"), "Downloads",
    "yas-marina-circuit-abu-dhabi-2021-layout", "source", "abudhabi_compressed.glb")
OUT = os.path.join(ROOT, "models", "yas")

LAP_M = 5281.0      # the 2021 layout's official lap length, metres
MM_PER_M = 100.0    # 1:10 scale, like the car
MAP_SCALE = 0.75    # the circuit drawn this much smaller again, so it doesn't look too big next to the car
DS = 50.0           # mm between centreline points
MARGIN = 150.0      # mm: the car's half width (113 mm) and a little room, kept inside each edge by the racing line
START_LIGHTS = (-191.0, -124.0)  # model metres (x, z): the start lights over the main straight
# the lap, in driving order (model metres, x and z after turning the model Y-up): the main straight,
# turn 1, the esses, the new turn 5 hairpin, the back straight, the banked turn 9, the marina and hotel
WAYPOINTS = [(-340, -362), (-180, -100), (-65, 147), (40, 60), (157, -100), (230, -235), (420, -257), (500, -295),
             (620, -347), (640, -400), (700, -407), (762, -430), (600, -447), (90, -451), (-300, -451), (-470, -430),
             (-530, -310), (-700, 0), (-790, 300), (-740, 480), (-600, 460), (-700, 200), (-620, 20), (-530, 20),
             (-420, 45), (-440, -110), (-470, -240), (-400, -320)]
SKIP = {"bka", "bbgrass.002"}   # the desert skybox (the viewer draws its own night sky) and a stray black block
# left out to keep the download small and the drawing fast on phones: the light poles (a quarter of all the
# triangles; the viewer draws a plain pole under each floodlight instead), parked cars and TV cameras
SKIP_RX = r"^(lightpole|vehicle_generic|TVCamera)"
# textures with logos (sponsors, the game mod's own brand, racing teams): replaced by Western Engineering boards
LOGO_IMAGES = {"banda", "CLIPPINGZONE", "logomone", "twallrbs", "loga", "tentdcgp", "etihad", "logoalianz", "flag_dcgp",
               "dcgp_gate_banner", "dcgp_tent", "dcgp_wall_blue", "dcgp_wall_gray", "dcgp_wall_red", "dcgp_wall_purple",
               "dcgp_wall_yellow", "dcgp_hotpitsign1", "mule_badges", "plate01", "speed_lo", "logo_yas", "national",
               "dcgp_podium_back"}
GRASS_LOGOS = {"spos_grass", "moza grass", "sim grass", "drift shift grass", "mar_grass", "mapa grass", "sim grass1",
               "DCGP GRASS", "vosan grass"}

# how each material is shaded (first match wins), by material name
KINDS = [
    ("asphalt", r"^(roada|rmbl_s|ructe|srdt|rategreen_a|rdax|road|asph-new|black\.010)$"),
    ("kerb", r"^(rmble|rmblw|rmbl|rmble_green)$"),
    ("paint", r"^(srdt_green|road_gr_przesz|zgredek|01_-_Default|line_white.*|krt_line)$"),
    ("skid", r"^(skids|Material\.003|Material\.007)$"),
    ("grass", r"(grass|^vos|^Material\.0(0[1246]|11|13)$|^material_3439)"),
    ("gravel", r"^grvl$"),
    ("lamp", r"^light01ref"),
    ("pole", r"^lightpole"),
    ("ledshell", r"^yas_kafel_lights$"),
    ("window", r"^(yas_window|yas_window1|wind02)$"),
    ("glass", r"(szklo|glass|abuglass|wind_a)"),
    ("light", r"^(dcgp_leds|dcgp_led\.001|Material\.008|rdltglow.|lg_pit_exit_light_a|blue|red|green|dcgp_gate_leds|dcgp_gate_light_glass)$"),
    ("people", r"^(crowd0.|pessoas.*|ludzie1|People.*|people|crew_human|pitstall_crew)$"),
    ("foliage", r"^palm$"),
    ("fence", r"^(fence.*|fence_track|dcgp_support_lattice)$"),
    ("tyres", r"^(tires_vinyl|TyreRed.*)$"),
    ("metal", r"(metal|^gsmetal|TVGantry|TVCamera|brdgbar|dcgp_support_frame|fence_post|^black\.008$)"),
    ("cladding", r"^(hotel_cladding|gstand_s2|gstand_ac|gstand_z2)$"),
]
DECAL = {"asphalt": 1, "paint": 2, "kerb": 3, "skid": 4}   # drawn over the ground in this order

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def load(path):
    f = open(path, "rb"); f.read(12)
    cl, _ = struct.unpack("<II", f.read(8)); j = json.loads(f.read(cl))
    bl, _ = struct.unpack("<II", f.read(8)); b = f.read(bl)
    if j.get("extensionsRequired"):
        sys.exit("This .glb needs " + ", ".join(j["extensionsRequired"]) + " (compressed meshes); save it without compression.")

    def acc(i):
        a = j["accessors"][i]; v = j["bufferViews"][a["bufferView"]]
        off = v.get("byteOffset", 0) + a.get("byteOffset", 0); n = NC[a["type"]]; dt = np.dtype(CT[a["componentType"]])
        stride = v.get("byteStride", 0)
        if stride and stride != n * dt.itemsize:
            raw = np.frombuffer(b, np.uint8, count=stride * a["count"], offset=off).reshape(a["count"], stride)
            arr = raw[:, :n * dt.itemsize].copy().view(dt).reshape(a["count"], n)
        else:
            arr = np.frombuffer(b, dt, count=a["count"] * n, offset=off).reshape(a["count"], n)
        if a.get("normalized"): arr = arr.astype(np.float32) / np.iinfo(dt).max
        return arr

    def image(i):
        im = j["images"][i]; v = j["bufferViews"][im["bufferView"]]
        return im["name"], Image.open(io.BytesIO(b[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]]))

    prims = []
    for p in j["meshes"][0]["primitives"]:
        m = j["materials"][p["material"]]
        if m["name"] in SKIP or re.match(SKIP_RX, m["name"]): continue
        P = acc(p["attributes"]["POSITION"]).astype(np.float64)
        P = np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)   # the node turns the model Z-up to Y-up
        N = acc(p["attributes"]["NORMAL"]).astype(np.float64); N = np.stack([N[:, 0], -N[:, 2], N[:, 1]], 1)
        tex = m.get("pbrMetallicRoughness", {}).get("baseColorTexture")
        prims.append(dict(mat=m, name=m["name"], P=P, N=N, UV=acc(p["attributes"]["TEXCOORD_0"]).astype(np.float32),
                          I=acc(p["indices"]).reshape(-1).astype(np.int64),
                          img=j["textures"][tex["index"]]["source"] if tex else None))
    return j, prims, image


def periodic_smooth(a, sigma):
    return gaussian_filter1d(a, sigma, axis=0, mode="wrap")


def resample(P, n):
    """n points evenly spaced round the closed polyline P."""
    Q = np.vstack([P, P[:1]]); d = np.hypot(*np.diff(Q, axis=0).T); s = np.concatenate([[0], np.cumsum(d)])
    t = np.linspace(0, s[-1], n, endpoint=False)
    return np.stack([np.interp(t, s, Q[:, k]) for k in range(Q.shape[1])], 1), s[-1]


def centreline(prims):
    road = [p for p in prims if p["name"] == "roada"]
    allP = np.vstack([p["P"] for p in road])
    R = 2.0  # pixels per metre
    x0, z0 = allP[:, 0].min() - 20, allP[:, 2].min() - 20
    W, H = int((allP[:, 0].max() + 20 - x0) * R), int((allP[:, 2].max() + 20 - z0) * R)
    im = Image.new("L", (W, H), 0); d = ImageDraw.Draw(im)
    for p in road:
        P = p["P"]
        for t in p["I"].reshape(-1, 3):
            d.polygon([((P[k, 0] - x0) * R, (P[k, 2] - z0) * R) for k in t], fill=255)
    mask = closing(np.array(im) > 0, disk(3))
    sk = skeletonize(mask)
    ys, xs = np.nonzero(sk)
    idx = -np.ones(sk.shape, np.int64); idx[ys, xs] = np.arange(len(ys))
    rows, cols, w = [], [], []
    for dy, dx in [(0, 1), (1, 0), (1, 1), (1, -1)]:
        y2, x2 = ys + dy, xs + dx; ok = (y2 >= 0) & (y2 < H) & (x2 >= 0) & (x2 < W)
        j2 = np.full(len(ys), -1); j2[ok] = idx[y2[ok], x2[ok]]; g = j2 >= 0
        rows += list(np.nonzero(g)[0]); cols += list(j2[g]); w += [math.hypot(dx, dy)] * int(g.sum())
    G = sparse.coo_matrix((w, (rows, cols)), shape=(len(ys),) * 2).tocsr(); G = G + G.T
    snap = lambda p: int(np.argmin((xs - (p[0] - x0) * R) ** 2 + (ys - (p[1] - z0) * R) ** 2))
    nodes = [snap(p) for p in WAYPOINTS]; path = []
    for a, b in zip(nodes, nodes[1:] + nodes[:1]):
        _, pred = dijkstra(G, indices=a, return_predecessors=True)
        seg = [b]
        while seg[-1] != a:
            if seg[-1] < 0: sys.exit("The waypoints are not joined by the track surface; check WAYPOINTS.")
            seg.append(pred[seg[-1]])
        path += seg[::-1][:-1]
    # a waypoint that landed on a short spur makes the path go out and back: cut every such loop out
    seen, clean = {}, []
    for v in path:
        if v in seen and len(clean) - seen[v] < 400: del clean[seen[v] + 1:]; seen = {u: i for i, u in enumerate(clean)}
        else: seen[v] = len(clean); clean.append(v)
    path = clean
    P = np.stack([xs[path] / R + x0, ys[path] / R + z0], 1)
    P, L = resample(P, int(len(P)))
    P, L = resample(P, int(L / 2.0))                 # every 2 m, then take out any spike where the path doubles back
    while True:
        a, b = P - np.roll(P, 1, axis=0), np.roll(P, -1, axis=0) - P
        cos = (a * b).sum(1) / np.maximum(np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1), 1e-9)
        bad = cos < 0.7
        if not bad.any(): break
        P = P[~bad]
    P, L = resample(P, int(L / 0.5))                 # every 0.5 m
    P = periodic_smooth(P, 12)                       # about 6 m: takes out the pixel steps
    # start at the start lights, driving down the main straight
    k = int(np.argmin(np.hypot(P[:, 0] - START_LIGHTS[0], P[:, 1] - START_LIGHTS[1])))
    P = np.roll(P, -k, axis=0)
    return P, mask, (x0, z0, R)


def edges(P, mask, grid):
    """Room from the centre line to the left and right edges of the track surface (metres)."""
    x0, z0, R = grid
    d = np.gradient(P, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True)
    left = np.stack([d[:, 1], -d[:, 0]], 1)   # heading (dx, dz): left is (dz, -dx)
    out = []
    for side in (1, -1):
        w = np.full(len(P), 25.0)
        for s in np.arange(0.25, 25, 0.25)[::-1]:
            q = P + left * side * s
            px = np.clip(((q[:, 0] - x0) * R).astype(int), 0, mask.shape[1] - 1); py = np.clip(((q[:, 1] - z0) * R).astype(int), 0, mask.shape[0] - 1)
            w = np.where(~mask[py, px], s, w)   # the nearest spot off the surface
        out.append(w)
    hl, hr = out
    # where the pit lane or another road joins, the surface runs on: keep to the track's usual width there
    hl = np.clip(median_filter(hl, 81, mode="wrap"), 4, 11); hr = np.clip(median_filter(hr, 81, mode="wrap"), 4, 11)
    return periodic_smooth(hl, 60), periodic_smooth(hr, 60)   # about 30 m: the edges run smooth


def heights(Ps, prims):
    """The track surface's height under each point of each set in Ps (metres). Where two roads cross, one over
    the other, it keeps to the surface that carries on from the point before, so the lap never jumps between them."""
    tris = []
    for p in prims:
        if kind_of(p["name"]) in ("asphalt", "kerb", "paint"):
            tris.append(p["P"][p["I"].reshape(-1, 3)])
    T = np.vstack(tris); C = 8.0
    cells = {}
    lo = np.floor(T[:, :, [0, 2]].min(1) / C).astype(int); hi = np.floor(T[:, :, [0, 2]].max(1) / C).astype(int)
    for i in range(len(T)):
        for cx in range(lo[i, 0], hi[i, 0] + 1):
            for cz in range(lo[i, 1], hi[i, 1] + 1): cells.setdefault((cx, cz), []).append(i)
    return [surface_at(P, T, cells, C) for P in Ps]


def surface_at(P, T, cells, C):
    h = np.full(len(P), np.nan); prev = None
    for k, (x, z) in enumerate(P):
        ys = []
        for i in cells.get((int(math.floor(x / C)), int(math.floor(z / C))), []):
            a, b, c = T[i]
            v0 = c[[0, 2]] - a[[0, 2]]; v1 = b[[0, 2]] - a[[0, 2]]; v2 = np.array([x, z]) - a[[0, 2]]
            den = v0[0] * v1[1] - v1[0] * v0[1]
            if abs(den) < 1e-12: continue
            u = (v2[0] * v1[1] - v1[0] * v2[1]) / den; v = (v0[0] * v2[1] - v2[0] * v0[1]) / den
            if u >= -1e-6 and v >= -1e-6 and u + v <= 1 + 1e-6:
                ys.append(a[1] + u * (c[1] - a[1]) + v * (b[1] - a[1]))
        if ys:
            h[k] = max(ys) if prev is None else min(ys, key=lambda y: abs(y - prev))
            prev = h[k]
    ok = ~np.isnan(h); n = np.arange(len(h))
    h = np.interp(n, n[ok], h[ok], period=len(h))
    return periodic_smooth(median_filter(h, 9, mode="wrap"), 8)


def racing_line(kc, lo, hi, ds):
    """Minimum curvature: offsets n (+ left) within lo..hi, path curvature about kc - n''."""
    N = len(kc); n = None
    for H in (4000.0, 2000.0, 1000.0, 500.0):
        f = max(1, int(round(H / ds))); M = N // f; Hm = N * ds / M
        sel = (np.arange(M) * N / M).astype(int)
        k = np.array([kc[(np.arange(s - f // 2, s - f // 2 + f)) % N].mean() for s in sel])
        L = np.minimum(np.array([lo[(np.arange(s - f, s + f)) % N].max() for s in sel]), 0)
        U = np.maximum(np.array([hi[(np.arange(s - f, s + f)) % N].min() for s in sel]), 0)
        x = np.zeros(M) if n is None else np.interp(np.arange(M) * N / M, np.arange(len(n)) * N / len(n), n, period=N)
        x = np.clip(x, L, U)
        c = lambda x: k - (np.roll(x, -1) - 2 * x + np.roll(x, 1)) / (Hm * Hm)
        for sweep in range(4000):
            for par in (0, 1, 2):   # Gauss-Seidel in three interleaved sets (each point's update reaches 2 either side)
                cc = c(x); dlt = (np.roll(cc, 1) + np.roll(cc, -1) - 2 * cc) * Hm * Hm / 6
                m = (np.arange(M) % 3) == par
                if M % 3 and par == 2: m[-1] = False   # the lap wraps: keep the last point out of a set with its neighbours
                x[m] = np.clip(x[m] + 1.5 * dlt[m], L[m], U[m])
        n = x
    n = np.interp(np.arange(N), np.arange(len(n)) * N / len(n), n, period=N)
    n = periodic_smooth(n, 20)   # about 1 m
    return np.clip(n, lo, hi)


def floodlights(prims, O, SC):
    """Every floodlight mast: where its lamps are and the way they point (world mm), and how many lamps."""
    fx = []
    for p in prims:
        if not p["name"].startswith("light01ref"): continue
        P, UV, T = p["P"], p["UV"], p["I"].reshape(-1, 3)
        key = np.round(P * 20).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.reshape(-1)
        TT = inv[T]; n = inv.max() + 1
        r = np.concatenate([TT[:, 0], TT[:, 1], TT[:, 2]]); c = np.concatenate([TT[:, 1], TT[:, 2], TT[:, 0]])
        _, lab = connected_components(sparse.coo_matrix((np.ones(len(r)), (r, c)), shape=(n, n)), directed=False)
        tl = lab[TT[:, 0]]; cen = P[T].mean(1)
        fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); area = np.linalg.norm(fn, axis=1)
        fn /= np.maximum(area[:, None], 1e-9)
        lens = (UV[T].mean(1)[:, 1] % 1) > 0.5       # the round lens in the lamp texture's lower half
        for k in np.unique(tl):
            s = tl == k; Ls = s & lens
            if s.sum() < 4 or not Ls.any(): continue
            fx.append(np.concatenate([cen[s].mean(0), (fn[Ls] * area[Ls, None]).sum(0)]))
    A = np.array(fx)
    lab = fcluster(linkage(A[:, [0, 2]], "single"), 4.0, "distance")
    out = []
    for k in np.unique(lab):
        s = lab == k; p = (A[s, :3].mean(0) - O) * SC; dv = A[s, 3:6].sum(0); dv /= np.linalg.norm(dv)
        out.append([round(float(p[0])), round(float(p[1])), round(float(p[2])), round(float(dv[0]), 3), round(float(dv[1]), 3), round(float(dv[2]), 3), int(s.sum())])
    return out


def kind_of(name):
    for k, rx in KINDS:
        if re.search(rx, name): return k
    return "default"


def main():
    if not os.path.exists(SRC): sys.exit("Can't find the circuit model: " + SRC)
    os.makedirs(OUT, exist_ok=True)
    j, prims, image = load(SRC)
    print("loaded", len(prims), "materials,", sum(len(p["I"]) // 3 for p in prims), "triangles")

    # ---- the lap ----
    P, mask, grid = centreline(prims)
    Pr, Lm = resample(P, len(P))
    SC = MM_PER_M * LAP_M / Lm * MAP_SCALE
    N = int(round(LAP_M * MM_PER_M * MAP_SCALE / DS))
    P, _ = resample(P, N)
    hl, hr = edges(P, mask, grid)
    cx, cz = (P[:, 0] - P[0, 0]) * SC, (P[:, 1] - P[0, 1]) * SC
    dx, dz = np.gradient(np.concatenate([cx[-2:], cx, cx[:2]]))[2:-2], np.gradient(np.concatenate([cz[-2:], cz, cz[:2]]))[2:-2]
    th = np.unwrap(np.arctan2(-dz, -dx))            # heading: 0 = towards -X, + turning right (the viewer's convention)
    turn = 2 * math.pi * round((th[-1] - th[0]) / (2 * math.pi))
    kc = np.gradient(np.concatenate([th[-2:] - turn, th, th[:2] + turn]))[2:-2] / DS
    kc = periodic_smooth(kc, 30)                     # about 1.5 m
    lo, hi = -(hr * SC - MARGIN), hl * SC - MARGIN
    n = racing_line(kc, lo, hi, DS)
    # heights: the centre line, the racing line (where the car drives), and either side of it one half track
    # apart (97 mm), for the road's sideways tilt under the car
    side = np.stack([-np.sin(th), np.cos(th)], 1)
    at = lambda off: P + side * (off / SC)[:, None]
    hy, hn, yl, yr = heights([P, at(n), at(n + 97), at(n - 97)], prims)
    O = np.array([P[0, 0], hy[0], P[0, 1]])
    cy, ry, bank = (hy - O[1]) * SC, (hn - O[1]) * SC, (yl - yr) * SC / 194
    print("racing line height %.0f to %.0f mm, tilt %.3f to %.3f" % (ry.min(), ry.max(), bank.min(), bank.max()))
    print("lap: %.0f m in the model, scaled by %.4f to %.0f mm; %d points; turns %.0f degrees; widths %.1f to %.1f m"
          % (Lm, SC / MM_PER_M, N * DS, N, math.degrees(turn), (hl + hr).min(), (hl + hr).max()))
    lights = floodlights(prims, O, SC)
    print(len(lights), "floodlight masts,", sum(l[6] for l in lights), "lamps")

    # a picture of the lap and the racing line, to check by eye (not published: it's in _cad)
    x0, z0, R = grid
    vis = Image.fromarray((mask * 70).astype(np.uint8)).convert("RGB"); dv = ImageDraw.Draw(vis)
    back = lambda x, z: ((x / SC + O[0] - x0) * R, (z / SC + O[2] - z0) * R)
    lx, lz = -np.sin(th), np.cos(th)
    dv.line([back(a, b) for a, b in zip(cx, cz)], fill=(90, 90, 255), width=1)
    dv.line([back(a, b) for a, b in zip(cx + lx * n, cz + lz * n)], fill=(255, 40, 40), width=2)
    vis.save(os.path.join(HERE, "track_check.png"))

    # ---- the layout: what the viewer builds its own circuit from ----
    ground_png, gbox, grid_h, blocks, water = layout(prims, O, SC, P, mask, grid)
    ground_png.save(os.path.join(OUT, "ground.png"), optimize=True)
    wl, wr = walls(cx, cz, th, kc, hl * SC, hr * SC, SC)
    old = os.path.join(OUT, "track.geo")
    if os.path.exists(old): os.remove(old)   # the old file with the downloaded model's meshes, no longer used
    r1 = lambda a, d=1: [round(float(v), d) for v in a]
    track = {"about": "Made by _cad/build_track.py from the Yas Marina circuit model. Units: mm at 1:10 scale; Y up.",
             "lapLength": N * DS, "DS": DS, "scale": SC, "turn": turn, "water": water,
             "cx": r1(cx), "cz": r1(cz), "cy": r1(cy, 2), "th": r1(th, 5), "kc": [float("%.4g" % v) for v in kc], "n": r1(n), "ry": r1(ry, 2), "bank": [round(float(v), 4) for v in bank],
             "hl": r1(hl * SC, 0), "hr": r1(hr * SC, 0), "lights": lights, "mapScale": MAP_SCALE,
             "ground": "models/yas/ground.png", "gbox": r1(gbox, 0), "gh": grid_h, "blocks": blocks,
             "wallStep": WALL_STEP, "wl": [int(v) for v in wl[::WALL_STEP]], "wr": [int(v) for v in wr[::WALL_STEP]]}
    with open(os.path.join(OUT, "track.json"), "w") as f: json.dump(track, f, separators=(",", ":"))
    print("track.json: %.0f kB, ground.png: %.0f kB, %d blocks" % (os.path.getsize(os.path.join(OUT, "track.json")) / 1e3,
          os.path.getsize(os.path.join(OUT, "ground.png")) / 1e3, len(blocks)))


GROUND_KINDS = {"grass": 0, "asphalt": 1, "kerb": 1, "paint": 1, "skid": 1, "gravel": 2}
NOT_BUILDINGS = {"grass", "asphalt", "kerb", "paint", "skid", "gravel", "lamp", "pole", "foliage", "fence", "people", "light", "tyres"}
WALL_STEP = 4        # wall offsets kept every 4th centre line point (20 cm)


def tris_of(p):
    return p["P"][p["I"].reshape(-1, 3)]


def raster(tris, vals, order, box, R, shape, mode="F", fill0=0.0):
    """Draw triangles (model metres, seen from above) into a picture, in the given order (later ones on top)."""
    x0, z0 = box[0], box[1]
    im = Image.new(mode, shape, int(fill0) if mode == "L" else fill0); d = ImageDraw.Draw(im)
    for i in order:
        t = tris[i]
        d.polygon([((t[0, 0] - x0) * R, (t[0, 2] - z0) * R), ((t[1, 0] - x0) * R, (t[1, 2] - z0) * R), ((t[2, 0] - x0) * R, (t[2, 2] - z0) * R)],
                  fill=vals[i] if mode == "F" else int(vals[i]))
    return np.array(im)


def layout(prims, O, SC, P, road_mask, road_grid):
    """The circuit's surroundings, simplified: a ground map seen from above (grass, asphalt, paved ground, water),
    the ground's height on a coarse grid, and every building and grandstand as a block."""
    from skimage.measure import label
    from scipy.ndimage import binary_dilation, binary_opening, distance_transform_edt, zoom
    M = 160.0                                              # metres of surroundings past the lap
    x0, z0 = P[:, 0].min() - M, P[:, 1].min() - M; x1, z1 = P[:, 0].max() + M, P[:, 1].max() + M
    R = min(1.0, 1024.0 / (x1 - x0), 1024.0 / (z1 - z0))    # pixels per metre (about 1.5 m a pixel)
    Wp, Hp = int((x1 - x0) * R), int((z1 - z0) * R)
    box = (x0, z0)
    # ground: the top ground surface in each pixel (grass, asphalt or paved), and its height
    gt, gk = [], []
    for p in prims:
        k = kind_of(p["name"]); T = tris_of(p)
        if k in GROUND_KINDS: cls = GROUND_KINDS[k]
        elif k == "default":
            nrm = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); ny = np.abs(nrm[:, 1]) / np.maximum(np.linalg.norm(nrm, axis=1), 1e-9)
            T = T[ny > 0.95]; cls = 2                       # flat, plain surfaces: concrete and sand (high ones dropped below)
        else: continue
        gt.append(T); gk += [cls] * len(T)
    gt = np.vstack(gt); gk = np.array(gk); gy = gt[:, :, 1].mean(1)
    road_y = np.median(gy[gk == 1])
    keep = gy < road_y + 6.0                                 # not roofs
    gt, gk, gy = gt[keep], gk[keep], gy[keep]
    order = np.argsort(gy)
    cls = raster(gt, gk + 1, order, box, R, (Wp, Hp), "L")   # 0 = nothing (water), 1 grass, 2 asphalt, 3 paved
    hgt = raster(gt, gy, order, box, R, (Wp, Hp), "F", np.nan)
    water_y = float(np.percentile(gy, 0.5)) - 0.4
    # asphalt far from the track (car parks, service roads) is drawn as paved ground
    rx0, rz0, RR = road_grid
    yy, xx = np.mgrid[0:Hp, 0:Wp]
    ry_, rx_ = (yy / R + z0 - rz0) * RR, (xx / R + x0 - rx0) * RR
    inside = (ry_ >= 0) & (ry_ < road_mask.shape[0]) & (rx_ >= 0) & (rx_ < road_mask.shape[1])
    on_road = road_mask[np.clip(ry_.astype(int), 0, road_mask.shape[0] - 1), np.clip(rx_.astype(int), 0, road_mask.shape[1] - 1)] & inside
    near_road = distance_transform_edt(~on_road) / R < 35
    cls = np.where((cls == 2) & ~near_road, 3, cls)
    # the picture: grass, asphalt and paved ground in red, green and blue; none of them is the marina
    rgb = np.stack([(cls == 1), (cls == 2), (cls == 3)], 2).astype(np.uint8) * 255
    land = cls > 0
    img = Image.fromarray(rgb, "RGB")
    # the ground's height every 8 pixels, in mm; the marina at the water's level
    hf = np.where(land, hgt, np.nan)
    idx = distance_transform_edt(np.isnan(hf), return_distances=False, return_indices=True)
    hf = hf[tuple(idx)]
    step = 8; gw, gh = Wp // step + 1, Hp // step + 1
    hs = np.zeros((gh, gw))
    for j in range(gh):
        for i in range(gw):
            blk = hf[j * step:(j + 1) * step + 1, i * step:(i + 1) * step + 1]
            lnd = land[j * step:(j + 1) * step + 1, i * step:(i + 1) * step + 1]
            hs[j, i] = np.min(blk) if lnd.mean() > 0.3 else water_y - 1.0
    grid_h = {"w": gw, "h": gh, "step": step / R * SC, "y": [int(round((v - O[1]) * SC)) for v in hs.reshape(-1)]}
    gbox = [(x0 - O[0]) * SC, (z0 - O[2]) * SC, (x0 + Wp / R - O[0]) * SC, (z0 + Hp / R - O[2]) * SC]
    # buildings and grandstands: everything else that stands up, seen from above (its top and its underside)
    bt, top, bot, typ = [], [], [], []
    for p in prims:
        k = kind_of(p["name"])
        if k in NOT_BUILDINGS: continue
        T = tris_of(p); nm = p["name"]
        ty = 2 if k in ("ledshell",) or nm.startswith("hotel") else 1 if re.search(r"gstand|seat|stand", nm, re.I) else 3
        bt.append(T); top += list(T[:, :, 1].max(1)); bot += list(T[:, :, 1].min(1)); typ += [ty] * len(T)
    bt = np.vstack(bt); top = np.array(top); bot = np.array(bot); typ = np.array(typ)
    tmax = raster(bt, top, np.argsort(top), box, R, (Wp, Hp), "F", np.nan)
    bmin = raster(bt, bot, np.argsort(-bot), box, R, (Wp, Hp), "F", np.nan)
    tty = raster(bt, typ, np.argsort(top), box, R, (Wp, Hp), "L")
    # grandstand seats are often their own material (crowd): a building with people on it is a grandstand
    crowd = [tris_of(p) for p in prims if kind_of(p["name"]) == "people"]
    if crowd:
        ct = np.vstack(crowd); cm = raster(ct, np.ones(len(ct)), range(len(ct)), box, R, (Wp, Hp), "L") > 0
        tty = np.where(cm & (tty == 3), 1, tty)
    tall = np.nan_to_num(tmax - hf, nan=0) > 3.0
    # the track itself (and a little either side) is never inside a block
    corridor = binary_dilation(on_road, iterations=max(1, int(4 * R)))
    tall = binary_opening(tall & ~corridor, iterations=1)
    lab = label(tall)
    blocks = []

    def fit(ys, xs, depth):
        if len(ys) * (1 / R) ** 2 < 60: return
        X = np.stack([xs, ys], 1).astype(float); c = X.mean(0); U = np.linalg.svd(X - c, full_matrices=False)[2]
        a = (X - c) @ U[0]; b = (X - c) @ U[1]
        alo, ahi, blo, bhi = np.percentile(a, 1), np.percentile(a, 99), np.percentile(b, 1), np.percentile(b, 99)
        # how much of the fitted rectangle is the track, or empty ground: split it in two along its length if too much
        g = np.mgrid[alo:ahi:1.0, blo:bhi:1.0].reshape(2, -1).T
        Q = c + g[:, :1] * U[0] + g[:, 1:] * U[1]
        qi = np.clip(Q[:, 1].astype(int), 0, Hp - 1); qj = np.clip(Q[:, 0].astype(int), 0, Wp - 1)
        bad = corridor[qi, qj].mean() if len(Q) else 0; fill = len(ys) / max(1, len(Q))
        if (bad > 0.01 or fill < 0.55) and depth < 4:
            m = a < np.median(a); fit(ys[m], xs[m], depth + 1); fit(ys[~m], xs[~m], depth + 1); return
        if bad > 0.01: return
        L, Wd = (ahi - alo) / R, (bhi - blo) / R
        if Wd < 3: return
        tp = np.nanpercentile(tmax[ys, xs], 90); gnd = np.nanmedian(hf[ys, xs]); bo = np.nanpercentile(bmin[ys, xs], 10)
        y0 = bo if bo - gnd > 4 else gnd
        cen = c + U[0] * (alo + ahi) / 2 + U[1] * (blo + bhi) / 2
        t = np.bincount(tty[ys, xs], minlength=4)[1:]; ty = int(np.argmax(t)) + 1
        blocks.append([round(float((cen[0] / R + x0 - O[0]) * SC)), round(float((cen[1] / R + z0 - O[2]) * SC)),
                       round(float(L * SC)), round(float(Wd * SC)), round(float(math.atan2(U[0][1], U[0][0])), 3),
                       round(float((y0 - O[1]) * SC)), round(float((tp - O[1]) * SC)), ty])
    for k in range(1, lab.max() + 1):
        ys, xs = np.nonzero(lab == k)
        fit(ys, xs, 0)
    return img, gbox, grid_h, blocks, round(float((water_y - O[1]) * SC))


def walls(cx, cz, th, kc, hl, hr, SC):
    """How far the barrier is from the centre line on each side (mm; 0 = none there): a few metres past the
    edge, more on the outside of tighter corners, and never closer than 3 m to another part of the track."""
    from scipy.spatial import cKDTree
    N = len(cx); m = MM_PER_M * MAP_SCALE                  # mm per real metre
    R = 1 / np.maximum(np.abs(kc), 1e-9) / m               # corner radius, real metres
    wide = 3 + 9 * np.clip((220 - R) / 170, 0, 1)
    out_left = kc > 0                                      # + curvature turns right: the outside is on the left
    lx, lz = -np.sin(th), np.cos(th)
    P = np.stack([cx, cz], 1); tree = cKDTree(P); half = np.maximum(hl, hr)
    res = []
    for side, edge in ((1, hl), (-1, hr)):
        want = edge + m * np.where((side > 0) == out_left, wide, 2.5)
        best = np.zeros(N)
        for f in np.linspace(1, 0, 9):
            w = edge + m * 1.0 + (want - edge - m * 1.0) * f
            Q = P + np.stack([lx, lz], 1) * (side * w)[:, None]
            d, j = tree.query(Q, k=40)
            arc = np.abs(j - np.arange(N)[:, None]); arc = np.minimum(arc, N - arc) * DS
            far = arc > 60 * m                             # other parts of the lap: more than 60 m of track away
            clear = np.where(far, d - half[j] - 3 * m, np.inf).min(1) > 0
            best = np.where((best == 0) & clear, w, best)
        best = median_filter(best, 9, mode="wrap")
        has = (best > 0).astype(float)   # smoothed over the stretches with a wall only, so the ends don't bend in
        res.append(np.where(best > 0, periodic_smooth(best, 30) / np.maximum(periodic_smooth(has, 30), 1e-6), 0))
    return res


if __name__ == "__main__":
    main()
