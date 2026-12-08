"""Genera la mappa fantasy di Eldoria (territori, confini, adiacenze) in src/map.json.
Eseguire una volta: python3 tools/gen_map.py
"""
import json, math
import numpy as np
from scipy import ndimage
from scipy.cluster.vq import kmeans2
from shapely.geometry import box, Polygon, MultiPolygon
from shapely.ops import unary_union
import shapely

W, H, C = 1600, 1000, 5          # canvas e dimensione cella raster
GW, GH = W // C, H // C
rng = np.random.default_rng(7)

# ---- continenti: parti (isole/terraferma) fatte di cerchi, con n territori ----
CONTINENTS = [
  dict(id="gelidia", name="Gelidia, Terre del Gelo", color="#9fc3d9", parts=[
    dict(n=9, circles=[(560,120,80),(680,105,90),(800,125,95),(930,110,90),(1050,130,80),(640,170,60),(900,175,70)])]),
  dict(id="sylvaren", name="Sylvaren, Foresta Elfica", color="#7fb069", parts=[
    dict(n=8, circles=[(300,330,120),(230,430,100),(380,440,95),(330,250,85),(420,330,70)])]),
  dict(id="valdoria", name="Regno di Valdoria", color="#e0c068", parts=[
    dict(n=12, circles=[(760,430,130),(860,500,130),(700,540,100),(830,360,100),(950,420,85),(780,600,90)])]),
  dict(id="khazdur", name="Khazdur, Montagne dei Nani", color="#b39b8e", parts=[
    dict(n=9, circles=[(1250,330,115),(1340,270,90),(1180,400,85),(1330,400,80),(1200,250,70)])]),
  dict(id="morvath", name="Morvath, Terre Oscure", color="#9a82b8", parts=[
    dict(n=9, circles=[(1300,720,115),(1220,780,90),(1390,650,85),(1400,780,85),(1240,680,70)])]),
  dict(id="sharrak", name="Sharrak, Deserto Dorato", color="#e8a465", parts=[
    dict(n=9, circles=[(800,830,110),(700,860,85),(900,860,95),(840,760,70),(980,820,60)])]),
  dict(id="smeraldo", name="Arcipelago di Smeraldo", color="#5fb3a1", parts=[
    dict(n=2, circles=[(250,740,70),(320,720,45)]),
    dict(n=1, circles=[(420,800,48)]),
    dict(n=2, circles=[(200,880,55),(280,900,50)]),
    dict(n=1, circles=[(400,920,42)]),
    dict(n=1, circles=[(110,780,40)]),
    dict(n=1, circles=[(520,900,40)])]),
  dict(id="pyrrhos", name="Pyrrhos, Isole di Fuoco", color="#d9746a", parts=[
    dict(n=3, circles=[(1420,110,70),(1490,150,55)]),
    dict(n=2, circles=[(1540,300,50),(1520,360,35)]),
    dict(n=2, circles=[(1330,90,45),(1250,80,35)]),
    dict(n=1, circles=[(1560,460,38)])]),
]

NAMES = {
 "gelidia": ["Brinavalle","Cima Algida","Fiordo Nero","Vetta di Ymir","Lago Cristallo","Steppa Bianca","Porto Boreale","Ghiacciaio Muto","Rocca Inverna"],
 "sylvaren": ["Bosco Lunare","Radura d'Argento","Valle dei Salici","Querciantica","Sorgente Elfica","Selva Smeraldina","Torre di Lirien","Colli Fatati"],
 "valdoria": ["Altamura","Campi d'Oro","Ponte Regio","Castelfiume","Borgo Leone","Pianure di Aster","Corona Bianca","Vallalta","Marca Orientale","Rocca Grifone","Colle dei Re","Porto Valdo"],
 "khazdur": ["Forgia Profonda","Picco di Durin","Miniere di Ferro","Sala dei Martelli","Gola Tonante","Cresta di Pietra","Passo del Drago","Bastione Grigio","Vena d'Argento"],
 "morvath": ["Palude Nera","Torre del Negromante","Bosco Cinereo","Valle delle Ombre","Rovine di Morth","Fossa Cremisi","Lande Spettrali","Cittadella Scura","Guado dei Corvi"],
 "sharrak": ["Oasi di Zahir","Dune Cantanti","Città di Ottone","Canyon Rosso","Sabbie Erranti","Tempio del Sole","Pozzo dei Djinn","Mar di Sale","Porta del Deserto"],
 "smeraldo": ["Isola Corallo","Baia Turchese","Isola delle Sirene","Atollo Perlato","Scoglio del Kraken","Isola Lanterna","Rifugio Pirata","Isola Medusa"],
 "pyrrhos": ["Monte Ardente","Caldera Nera","Isola Fenice","Lago di Lava","Cenere Alta","Scogli di Brace","Isola Salamandra","Faro Vulcanico"],
}

# rumore liscio per coste naturali
def _n(sig):
    a = ndimage.gaussian_filter(rng.standard_normal((GH, GW)), sig)
    return a / np.abs(a).max()
noise = 0.65 * _n(7) + 0.35 * _n(2.5)

yy, xx = np.mgrid[0:GH, 0:GW]
px, py = (xx + 0.5) * C, (yy + 0.5) * C

label = -np.ones((GH, GW), dtype=int)     # territorio
territories = []
for ci, cont in enumerate(CONTINENTS):
    names = list(NAMES[cont["id"]])
    for part in cont["parts"]:
        f = np.full((GH, GW), -9.0)
        for (cx, cy, r) in part["circles"]:
            f = np.maximum(f, 1 - np.hypot(px - cx, py - cy) / r)
        mask = (f + 0.32 * noise > 0.05) & (label < 0)
        # tieni la componente più grande
        lab, nlab = ndimage.label(mask)
        if nlab > 1:
            sizes = ndimage.sum(mask, lab, range(1, nlab + 1))
            mask = lab == (1 + int(np.argmax(sizes)))
        pts = np.column_stack([px[mask], py[mask]])
        k = part["n"]
        if k == 1:
            cents = pts.mean(axis=0, keepdims=True)
        else:
            cents, _ = kmeans2(pts, k, minit="++", seed=int(rng.integers(1e6)), iter=60)
        d = ((pts[:, None, :] - cents[None, :, :]) ** 2).sum(-1)
        assign = d.argmin(1)
        idx = np.argwhere(mask)
        base = len(territories)
        for j in range(k):
            territories.append(dict(continent=cont["id"], name=names.pop(0)))
        for (r_, c_), a in zip(idx, assign):
            label[r_, c_] = base + a

# rimuovi frammenti staccati di ogni territorio (resta la componente principale)
for t in range(len(territories)):
    m = label == t
    lab, n = ndimage.label(m)
    if n > 1:
        sizes = ndimage.sum(m, lab, range(1, n + 1))
        keep = 1 + int(np.argmax(sizes))
        label[(lab > 0) & (lab != keep)] = -1

# separa continenti diversi che si toccano (canale di mare)
cont_of = np.array([CONTINENTS.index(next(c for c in CONTINENTS if c["id"] == t["continent"])) for t in territories])
cmap = np.where(label >= 0, cont_of[np.clip(label, 0, None)], -1)
for ci in range(len(CONTINENTS)):
    other = (cmap >= 0) & (cmap != ci)
    near = ndimage.binary_dilation(cmap == ci, iterations=3)
    label[near & other] = -1
    cmap = np.where(label >= 0, cont_of[np.clip(label, 0, None)], -1)

# adiacenze terrestri
adj = set()
for dy, dx in [(0, 1), (1, 0)]:
    a = label[: GH - dy, : GW - dx]
    b = label[dy:, dx:]
    m = (a >= 0) & (b >= 0) & (a != b)
    for u, v in zip(a[m], b[m]):
        adj.add((min(u, v), max(u, v)))
land_adj = set(adj)

# poligoni
polys = []
for t in range(len(territories)):
    cells = np.argwhere(label == t)
    g = unary_union([box(c * C, r * C, (c + 1) * C, (r + 1) * C) for r, c in cells])
    polys.append(g)
simp = shapely.coverage_simplify(polys, tolerance=6.0)

def pts_of(g):
    if isinstance(g, MultiPolygon):
        g = max(g.geoms, key=lambda p: p.area)
    return g

def chaikin(coords, it=2):
    for _ in range(it):
        out = []
        n = len(coords)
        for i in range(n):
            p, q = coords[i], coords[(i + 1) % n]
            out.append((0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]))
            out.append((0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]))
        coords = out
    return coords

# coste: contorno del continente levigato (solo per disegno della costa)
coast_paths = []
for ci, cont in enumerate(CONTINENTS):
    u = unary_union([polys[t] for t in range(len(territories)) if cont_of[t] == ci])
    geoms = u.geoms if isinstance(u, MultiPolygon) else [u]
    for g in geoms:
        g = g.simplify(3)
        cc = chaikin(list(g.exterior.coords)[:-1], 3)
        coast_paths.append(dict(continent=cont["id"], d="M" + "L".join(f"{x:.0f},{y:.0f}" for x, y in cc) + "Z"))

# --- levigatura dei confini che conserva i bordi condivisi ---
from collections import Counter
land_all = unary_union(polys)
coast_line = land_all.boundary
vcount = Counter()
rings = []
for t in range(len(territories)):
    g = pts_of(simp[t])
    ring = [(round(x, 3), round(y, 3)) for x, y in list(g.exterior.coords)[:-1]]
    rings.append(ring)
    for v in set(ring):
        vcount[v] += 1
from shapely.geometry import Point
def is_junction(v):
    c = vcount[v]
    if c >= 3: return True
    if c == 2 and coast_line.distance(Point(v)) < 1.0: return True
    return False

def chaikin_open(pts, it=3):
    for _ in range(it):
        if len(pts) < 3: return pts
        out = [pts[0]]
        for i in range(len(pts) - 1):
            p, q = pts[i], pts[i + 1]
            out.append((0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]))
            out.append((0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]))
        out.append(pts[-1])
        pts = out
    return pts

smooth_rings = []
for ring in rings:
    J = [k for k, v in enumerate(ring) if is_junction(v)]
    if not J:
        smooth_rings.append(chaikin(ring, 2)); continue
    r = ring[J[0]:] + ring[:J[0]]
    J = [k for k, v in enumerate(r) if is_junction(v)] + [len(r)]
    r = r + [r[0]]
    out = []
    for a, b in zip(J[:-1], J[1:]):
        arc = chaikin_open(r[a:b + 1], 2)
        out.extend(arc[:-1])
    smooth_rings.append(out)

out_t = []
for t, tt in enumerate(territories):
    coords = smooth_rings[t]
    d = "M" + "L".join(f"{x:.0f},{y:.0f}" for x, y in coords) + "Z"
    lp = shapely.ops.polylabel(pts_of(polys[t]), tolerance=2)
    coastal = bool(polys[t].distance(coast_line) < 2.0) if False else bool(polys[t].buffer(1.5).intersects(coast_line))
    out_t.append(dict(id=t, name=tt["name"], continent=tt["continent"], d=d,
                      x=round(lp.x), y=round(lp.y), area=float(polys[t].area), coastal=coastal))

# collegamenti marittimi: rendi connesso ogni continente, poi collega i continenti
def closest(ta_list, tb_list):
    best = None
    for a in ta_list:
        for b in tb_list:
            dd = polys[a].distance(polys[b])
            if best is None or dd < best[0]:
                best = (dd, a, b)
    return best

sea = []
def components(nodes, edges):
    parent = {n: n for n in nodes}
    def f(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]; x = parent[x]
        return x
    for a, b in edges:
        if a in parent and b in parent:
            parent[f(a)] = f(b)
    comps = {}
    for n in nodes:
        comps.setdefault(f(n), []).append(n)
    return list(comps.values())

for ci, cont in enumerate(CONTINENTS):
    nodes = [t for t in range(len(territories)) if cont_of[t] == ci]
    while True:
        comps = components(nodes, adj)
        if len(comps) == 1:
            break
        # unisci la componente più piccola alla più vicina
        comps.sort(key=len)
        a_c = comps[0]
        best = None
        for other in comps[1:]:
            c = closest(a_c, other)
            if best is None or c[0] < best[0]:
                best = c
        _, a, b = best
        adj.add((min(a, b), max(a, b))); sea.append((a, b))
    # aggiungi un secondo legame tra isole vicine per varietà
    if cont["id"] in ("smeraldo", "pyrrhos"):
        pass

def link(c1, c2, k=1):
    A = [t for t in range(len(territories)) if territories[t]["continent"] == c1]
    B = [t for t in range(len(territories)) if territories[t]["continent"] == c2]
    used = set()
    for _ in range(k):
        best = None
        for a in A:
            for b in B:
                if a in used or b in used: continue
                dd = polys[a].distance(polys[b])
                if best is None or dd < best[0]:
                    best = (dd, a, b)
        _, a, b = best
        used.update([a, b])
        adj.add((min(a, b), max(a, b))); sea.append((a, b))

for c1, c2, k in [("gelidia","sylvaren",1),("gelidia","valdoria",2),("gelidia","pyrrhos",1),("gelidia","khazdur",1),
                  ("sylvaren","valdoria",2),("sylvaren","smeraldo",1),("valdoria","khazdur",2),
                  ("valdoria","sharrak",2),("khazdur","morvath",1),("khazdur","pyrrhos",1),("morvath","sharrak",1),
                  ("smeraldo","sharrak",1),("morvath","pyrrhos",1)]:
    link(c1, c2, k)

from shapely.ops import nearest_points
def sea_line(a, b):
    p, q = nearest_points(pts_of(simp[a]), pts_of(simp[b]))
    # estendi un po' dentro la terra
    import math
    dx, dy = q.x - p.x, q.y - p.y; L = math.hypot(dx, dy) or 1
    e = 12
    return dict(a=int(a), b=int(b), x1=round(p.x - dx / L * e), y1=round(p.y - dy / L * e),
                x2=round(q.x + dx / L * e), y2=round(q.y + dy / L * e))

# bonus continente stile Risiko: dipende da dimensione e numero di territori di confine
conts_out = []
for cont in CONTINENTS:
    ids = [t for t in range(len(territories)) if territories[t]["continent"] == cont["id"]]
    border = {a for a, b in adj if territories[a]["continent"] != territories[b]["continent"] and (a in ids)} | \
             {b for a, b in adj if territories[a]["continent"] != territories[b]["continent"] and (b in ids)}
    bonus = max(2, round(0.3 * len(ids) + 0.55 * len(border)))
    conts_out.append(dict(id=cont["id"], name=cont["name"], color=cont["color"], territories=ids,
                          border=len(border), bonus=bonus))

# --- decorazioni del terreno ---
DECO = {"gelidia": ["peak", "pine"], "sylvaren": ["tree", "tree", "pine"], "valdoria": ["castle", "wheat", "tree"],
        "khazdur": ["mountain", "mountain", "peak"], "morvath": ["deadtree", "spire", "deadtree"],
        "sharrak": ["dune", "palm", "dune"], "smeraldo": ["palm", "palm"], "pyrrhos": ["volcano", "rock"]}
deco_rng = np.random.default_rng(11)
decos = []
anchors = [(t["x"], t["y"]) for t in out_t]
for t in range(len(territories)):
    cid = territories[t]["continent"]
    poly = pts_of(polys[t]).buffer(-9)
    if poly.is_empty: continue
    minx, miny, maxx, maxy = poly.bounds
    placed = 0
    for _ in range(80):
        if placed >= 2: break
        x, y = deco_rng.uniform(minx, maxx), deco_rng.uniform(miny, maxy)
        if not poly.contains(Point(x, y)): continue
        tx, ty = out_t[t]["x"], out_t[t]["y"]
        if abs(x - tx) < 46 and -22 < y - ty < 36: continue  # lascia libero numero e nome
        if any((x - d["x"]) ** 2 + (y - d["y"]) ** 2 < 30 ** 2 for d in decos): continue
        kinds = DECO[cid]
        decos.append(dict(k=kinds[int(deco_rng.integers(len(kinds)))], x=round(x), y=round(y), s=round(float(deco_rng.uniform(0.85, 1.2)), 2)))
        placed += 1
# mare: navi e mostri marini in zone libere
sea_spots = []
for _ in range(400):
    x, y = deco_rng.uniform(60, W - 60), deco_rng.uniform(60, H - 60)
    if land_all.distance(Point(x, y)) < 45: continue
    if any((x - a) ** 2 + (y - b) ** 2 < 160 ** 2 for a, b in sea_spots): continue
    sea_spots.append((x, y))
    if len(sea_spots) >= 7: break
for k, (x, y) in enumerate(sea_spots):
    decos.append(dict(k=["ship", "serpent", "ship", "whale", "serpent", "ship", "kraken"][k], x=round(x), y=round(y), s=1.0, sea=True))

data = dict(width=W, height=H, decorations=decos, continents=conts_out, territories=out_t,
            adjacency=sorted([list(e) for e in adj]),
            seaLinks=[sea_line(a, b) for a, b in sea], coast=coast_paths)
data["adjacency"] = [[int(a), int(b)] for a, b in data["adjacency"]]
json.dump(data, open("src/map.json", "w"), ensure_ascii=False)
for c in conts_out:
    print(c["name"], len(c["territories"]), "terr, confini", c["border"], "bonus", c["bonus"])
print("territori", len(out_t), "adiacenze", len(adj), "rotte", len(sea))
