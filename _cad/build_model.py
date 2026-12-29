# Convert a SolidWorks STEP assembly into the mesh file the site's 3D viewer (model-viewer.js) draws.
#
#   python _cad/build_model.py                 (the front of the car, with the default paths below)
#   python _cad/build_model.py <in.step> <out.json> <moves.json>
#
# Needs Python 3 with:  pip install gmsh numpy      (no CAD software needed)
#
# - Every solid in the STEP file stays a separate part, named by its STEP name plus its copy
#   number (1, 2, 3 ... for each name, in the order the solids appear in the STEP tree), e.g.
#   "rod-end-ball_M3_Bambu-PJ001.step" copy 3. Parts inside a subassembly (the hubs) are named
#   by the part itself, not the subassembly, and are already in their assembled place.
#   These are the "part" and "copy" keys in the moves file, which says how each part slides
#   when the explode slider moves.
# - The model is moved so the centre of its assembled bounding box is at 0, 0, 0 (units stay mm).
# - The moves file is {"groups": {...}, "parts": [...]}: an entry's moves are those of every
#   group it names plus its own "moves", and "right": [name, copy] adds the matching part on the
#   car's right side with the same label, type and moves, Z negated. Expanded, the entries must
#   cover every part exactly once: the script stops with a message listing any part that is
#   missing, listed twice, or not in the model. (An older plain list of entries still works,
#   with warnings instead.)
# - This folder (_cad) starts with "_", so GitHub Pages does not publish it: visitors only
#   ever get the converted model in models/, never the STEP file.
import sys, os, json, base64, re
from collections import Counter
import numpy as np
import gmsh

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
step, out, moves_path = (sys.argv[1:4] if len(sys.argv) >= 4 else [
    os.path.join(HERE, "step", "CarAssembly_with-rear-suspension_website.step"),
    os.path.join(ROOT, "models", "front.json"),
    os.path.join(ROOT, "models", "front-moves.json")])

def expand(moves):
    """The moves file as one flat list: [{"part", "copy", "label", "type", "steps"}, ...]."""
    if isinstance(moves, list):  # older format: already one entry per part
        return moves
    groups, out = moves.get("groups", {}), []
    for e in moves["parts"]:
        missing = [g for g in e.get("groups", []) if g not in groups]
        if missing: sys.exit("ERROR: %r copy %d uses group(s) %s, which aren't defined in \"groups\"." % (e["part"], e["copy"], missing))
        steps = [s for g in e.get("groups", []) for s in groups[g]] + e.get("moves", [])
        out.append({"part": e["part"], "copy": e["copy"], "label": e.get("label", e["part"]), "type": e.get("type", ""), "steps": steps})
        if "right" in e:  # the matching part on the right side: the same moves, mirrored across the centre line
            out.append({"part": e["right"][0], "copy": e["right"][1], "label": e.get("label", e["part"]), "type": e.get("type", ""),
                        "steps": [{"move": [s["move"][0], s["move"][1], -s["move"][2]], "from": s["from"], "to": s["to"]} for s in steps]})
    return out

gmsh.initialize()
gmsh.option.setNumber("General.Terminal", 0)
gmsh.option.setNumber("Geometry.OCCImportLabels", 1)    # keep the STEP part names
gmsh.model.occ.importShapes(step)
gmsh.model.occ.synchronize()
# mesh fineness: small parts (3 mm screws) need small triangles, big flat faces don't
gmsh.option.setNumber("Mesh.MeshSizeFromCurvature", 8)
gmsh.option.setNumber("Mesh.MeshSizeMax", 8.0)
gmsh.option.setNumber("Mesh.MeshSizeMin", 0.45)
gmsh.option.setNumber("Mesh.Algorithm", 6)
gmsh.model.mesh.generate(2)

solids = gmsh.model.getEntities(3)
# STEP name of each solid: the last piece of gmsh's label "Shapes/<assembly>/NAUO7/<name>"
def step_name(tag):
    label = gmsh.model.getEntityName(3, tag) or ""
    return re.sub(r"^.*/", "", label) or "solid-%d" % tag

lo = np.full(3, 1e18); hi = np.full(3, -1e18)
for _, tag in solids:
    b = gmsh.model.getBoundingBox(3, tag)
    lo = np.minimum(lo, b[:3]); hi = np.maximum(hi, b[3:])
center = (lo + hi) / 2

def b64(a): return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()

parts, seen, tris_total = [], Counter(), 0
for _, vol in solids:
    name = step_name(vol)
    seen[name] += 1
    surfs = [abs(t) for d, t in gmsh.model.getBoundary([(3, vol)], oriented=False)]
    P, N, I = [], [], []
    for s in surfs:
        tags, xyz, uv = gmsh.model.mesh.getNodes(2, s, includeBoundary=True, returnParametricCoord=True)
        if len(tags) == 0: continue
        xyz = np.array(xyz).reshape(-1, 3)
        nrm = np.array(gmsh.model.getNormal(s, uv)).reshape(-1, 3)
        local = {int(t): len(P) + i for i, t in enumerate(tags)}
        etypes, _, enodes = gmsh.model.mesh.getElements(2, s)
        for et, en in zip(etypes, enodes):
            if et != 2: continue
            for a in np.array(en, dtype=np.int64).reshape(-1, 3):
                I.extend(local[int(v)] for v in a)
        P.extend(xyz.tolist()); N.extend(nrm.tolist())
    # outline edges: every CAD edge between two faces (cylinder seams are skipped)
    curves = set()
    for s in surfs:
        for d, c in gmsh.model.getBoundary([(2, s)], oriented=False): curves.add(abs(c))
    E = []
    for c in curves:
        up, _ = gmsh.model.getAdjacencies(1, c)
        if len([f for f in up if f in surfs]) < 2: continue
        tags, xyz, _ = gmsh.model.mesh.getNodes(1, c, includeBoundary=True)
        pos = {int(t): xyz[3 * i:3 * i + 3] for i, t in enumerate(tags)}
        etypes, _, enodes = gmsh.model.mesh.getElements(1, c)
        for et, en in zip(etypes, enodes):
            if et != 1: continue
            for a, b in np.array(en, dtype=np.int64).reshape(-1, 2):
                E.extend(pos[int(a)]); E.extend(pos[int(b)])
    P = np.array(P, dtype=np.float64) - center
    E = (np.array(E, dtype=np.float64).reshape(-1, 3) - center) if E else np.zeros((0, 3))
    N = np.array(N, dtype=np.float64)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    if np.abs(P).max() > 327 or (len(E) and np.abs(E).max() > 327):
        sys.exit("The model is more than 327 mm from its centre; the file format (0.01 mm steps) can't hold it.")
    big = len(P) > 65535
    parts.append({
        "part": name, "copy": seen[name],
        "pos": b64(np.round(P * 100).astype(np.int16)),          # 0.01 mm steps
        "nrm": b64(np.round(N * 127).astype(np.int8)),
        "idx": b64(np.array(I, dtype=np.uint32 if big else np.uint16)), "idx32": big,
        "edge": b64(np.round(E * 100).astype(np.int16)),
    })
    tris_total += len(I) // 3
    print("%-60s copy %d  tris %6d" % (name, seen[name], len(I) // 3))
gmsh.finalize()

json.dump({"units": "mm", "scale": 0.01, "up": "y", "center": [round(v, 3) for v in center], "parts": parts},
          open(out, "w"), separators=(",", ":"))
print("\n%d parts, %d triangles, centre (%.1f, %.1f, %.1f) mm -> %s (%.0f KB)" % (
    len(parts), tris_total, *center, os.path.relpath(out, ROOT), os.path.getsize(out) / 1024))

# check the moves file against the parts that are really in the model
if os.path.exists(moves_path):
    raw = json.load(open(moves_path, encoding="utf-8"))
    strict = not isinstance(raw, list)   # the grouped format must cover every part exactly once
    moves = expand(raw)
    have = {(p["part"], p["copy"]) for p in parts}
    want = Counter((m["part"], m["copy"]) for m in moves)
    kind = "ERROR" if strict else "WARNING"
    problems = []
    for key in sorted(have - set(want)):
        problems.append("%s: no entry in %s for part %r copy %d." % (kind, os.path.basename(moves_path), *key))
    for key in sorted(set(want) - have):
        problems.append("%s: %s has an entry for %r copy %d, but the model has no such part." % (kind, os.path.basename(moves_path), *key))
    for key, n in sorted(want.items()):
        if n > 1: problems.append("%s: %r copy %d is used %d times in %s." % (kind, key[0], key[1], n, os.path.basename(moves_path)))
    for p in problems: print(p)
    if strict and problems:
        sys.exit("Stopped: %s doesn't cover the %d parts exactly once (%d problem(s) above). The model file was written, but fix the moves file before publishing." % (os.path.basename(moves_path), len(parts), len(problems)))
    print("Moves file: %d entries expand to %d parts, %s" % (len(raw["parts"]) if strict else len(raw), len(moves),
          "every part covered exactly once" if not problems else "%d problem(s) above" % len(problems)))
else:
    print("WARNING: no moves file at %s; every part will stay in place." % moves_path)
