"""A baby that sits, in a romper with paint on it, with a small brush."""
import sys
import numpy as np
from sdf import *
from glb import Model
from face import eye, mouth, onto

SKIN, WARM, HAIR = '#F1BE9E', '#E67A66', '#5A3320'
two = lambda p: np.concatenate([np.abs(p[..., :1]), p[..., 1:]], -1)


def head(p):
    q = two(p)
    d = egg(q, (0, 0.44, 0), (0.555, 0.525, 0.520))
    d = melt(d, ball(q, (0.265, 0.235, 0.225), 0.250), 0.22)
    d = melt(d, ball(q, (0, 0.085, 0.265), 0.165), 0.16)
    ear = cut(egg(q, (0.560, 0.355, -0.02), (0.085, 0.135, 0.085), basis((1, 0.1, 0.45), (0, 1, 0)).T), egg(q, (0.610, 0.360, 0.045), (0.050, 0.085, 0.05)), 0.04)
    d = melt(d, ear, 0.05)
    d = cut(d, ball(q, (0.212, 0.372, 0.560), 0.130), 0.09)
    d = melt(d, egg(q, (0, 0.300, 0.530), (0.062, 0.050, 0.050)), 0.055)
    d = melt(d, ball(q, (0, 0.150, 0.445), 0.050), 0.10)
    return melt(d, limb(q, (0, 0.05, 0.02), (0, -0.22, 0), 0.16, 0.17), 0.10)


def romper(p):
    q = two(p)
    d = egg(q, (0, -0.53, 0.02), (0.335, 0.440, 0.315))
    d = melt(d, limb(q, (0, -0.17, 0), (0.18, -0.20, 0), 0.14, 0.12), 0.12)
    d = melt(d, limb(q, (0.255, -0.225, 0.02), (0.470, -0.440, 0.140), 0.135, 0.122), 0.09)
    d = melt(d, ball(q, (0, -0.81, -0.05), 0.285), 0.16)
    d = melt(d, limb(q, (0.195, -0.795, 0.08), (0.390, -0.835, 0.520), 0.185, 0.140), 0.10)
    return d


CUFFS = [(F([0.470, -0.440, 0.140]), F([0.215, -0.215, 0.12]), 0.118, 0.027), (F([0.395, -0.836, 0.530]), F([0.2, -0.04, 0.45]), 0.132, 0.029), (F([0, -0.115, 0.01]), F([0, 1, 0.12]), 0.180, 0.034)]


def cuffs(p):
    q = two(p)
    return np.minimum.reduce([ring(q, *c) for c in CUFFS])


def ring(p, at, along, wide, thick):
    along = along / np.linalg.norm(along)
    h = (p - at) @ F(along)
    r = np.linalg.norm(p - at - h[..., None] * F(along), axis=-1)
    return np.sqrt((r - wide) ** 2 + h * h) - thick


def hand(p):  # the left one
    d = limb(p, (0.440, -0.410, 0.120), (0.545, -0.500, 0.300), 0.092, 0.080)
    d = melt(d, egg(p, (0.565, -0.505, 0.395), (0.082, 0.070, 0.088)), 0.05)
    for i, (x, y) in enumerate([(0.515, -0.475), (0.550, -0.462), (0.590, -0.470), (0.622, -0.490)]):
        d = melt(d, limb(p, (x, y - 0.02, 0.44), (x + 0.012 * (i - 1), y - 0.052, 0.500 - 0.008 * i), 0.030, 0.027), 0.018)
    return melt(d, limb(p, (0.510, -0.500, 0.385), (0.470, -0.470, 0.445), 0.034, 0.028), 0.03)


def foot(p):
    d = limb(p, (0.385, -0.835, 0.50), (0.430, -0.845, 0.650), 0.105, 0.092)
    d = melt(d, limb(p, (0.440, -0.880, 0.690), (0.480, -0.700, 0.740), 0.092, 0.082), 0.06)
    for i in range(5):
        d = melt(d, ball(p, (0.425 + 0.034 * i, -0.612 - 0.010 * i * i / 2, 0.765 - 0.004 * i), [0.040, 0.030, 0.027, 0.025, 0.022][i]), 0.016)
    return d


m = Model()
m.skin, m.cloth, m.hair = m.material('skin', rough=0.52), m.material('cloth', rough=0.95), m.material('hair', rough=0.60)
m.eye, m.light, m.mouth = m.material('eye', rough=0.08), m.material('light', rough=0.2, emissiveFactor=[0.9, 0.9, 0.9]), m.material('mouth', rough=0.45)
for name, parent, at in [('root', None, (0, -0.90, 0)), ('body', 'root', (0, -0.78, 0)), ('chest', 'body', (0, -0.42, 0)), ('head', 'chest', (0, -0.08, 0)),
                         ('armL', 'chest', (0.255, -0.225, 0.02)), ('armR', 'chest', (-0.255, -0.225, 0.02)), ('handL', 'armL', (0.440, -0.410, 0.120)), ('handR', 'armR', (-0.440, -0.410, 0.120)),
                         ('legL', 'root', (0.18, -0.79, 0.08)), ('legR', 'root', (-0.18, -0.79, 0.08))]:
    m.node(name, parent, at)


def flesh(f, v, n, warm=()):
    c = np.tile(colour(SKIN), (len(v), 1))
    for at, r, k in warm:
        c = mix(c, colour(WARM), k * step(r, r * 0.15, np.linalg.norm(two(v) - F(at), axis=1)))
    return c * mix(F([0.62, 0.36, 0.30]), F([1, 1, 1]), shade(f, v, n, 0.16))


v, n, t = mesh(head, (-0.75, -0.42, -0.62), (0.75, 1.05, 0.72), 0.011, 9000)
c = flesh(head, v, n, [((0.330, 0.235, 0.41), 0.190, 0.62), ((0, 0.30, 0.59), 0.09, 0.35), ((0.63, 0.36, 0.02), 0.14, 0.45), ((0, 0.055, 0.42), 0.10, 0.20)])
around = np.arctan2(v[:, 0], v[:, 2] - 0.05)
line = 0.735 - 0.38 * step(0.9, 2.2, np.abs(around)) + 0.030 * np.sin(around * 9 + 1) + 0.016 * np.sin(around * 23)
down = step(line - 0.10, line + 0.16, v[:, 1] + 0.5 * np.maximum(-v[:, 2] - 0.1, 0) * (v[:, 1] > 0.12)) * step(0.60, 0.54, np.abs(v[:, 0]) * (v[:, 1] < 0.5))
strand = 0.5 + 0.5 * np.sin(around * 34 + 4 * np.sin(v[:, 1] * 6))
c = mix(c, mix(colour(HAIR), colour('#8A5836'), strand * 0.5) * shade(head, v, n)[:, None], down * (0.78 + 0.22 * strand))
m.part('face', m.skin, v, n, t, c, 'head', (0, -0.08, 0))

for side, sx in (('L', 1), ('R', -1)):
    flip = F([sx, 1, 1])
    for name, f, low, high, tip, faces in (('palm', hand, (0.30, -0.66, 0.0), (0.72, -0.36, 0.60), ((0.57, -0.51, 0.50), 0.09, 0.4), 1900), ('foot', foot, (0.26, -1.02, 0.38), (0.66, -0.52, 0.88), ((0.48, -0.62, 0.79), 0.12, 0.45), 1700)):
        v, n, t = mesh(f, low, high, 0.0075, faces)
        c = np.tile(colour(SKIN), (len(v), 1))
        c = mix(c, colour(WARM), tip[2] * step(tip[1], 0.02, np.linalg.norm(v - F(tip[0]), axis=1))) * mix(F([0.62, 0.36, 0.30]), F([1, 1, 1]), shade(f, v, n, 0.10))
        at = {'palm': (0.440 * sx, -0.410, 0.120), 'foot': (0.18 * sx, -0.79, 0.08)}[name]
        m.part(name + side, m.skin, v * flip, n * flip, t if sx > 0 else t[:, ::-1], c, {'palm': 'hand', 'foot': 'leg'}[name] + side, at)

names = ['body', 'chest', 'armL', 'armR', 'handL', 'handR', 'legL', 'legR']
cloth = m.bones(names)


def pull(v):
    return follow(v, [((0, -0.80, -0.03), (0, -0.62, 0), .30), ((0, -0.42, 0), (0, -0.20, 0), .25), ((0.30, -0.27, 0.05), (0.40, -0.37, 0.1), .12), ((-0.30, -0.27, 0.05), (-0.40, -0.37, 0.1), .12),
                      ((0.46, -0.43, 0.13), (0.52, -0.49, 0.2), .10), ((-0.46, -0.43, 0.13), (-0.52, -0.49, 0.2), .10), ((0.27, -0.81, 0.25), (0.40, -0.84, 0.54), .15), ((-0.27, -0.81, 0.25), (-0.40, -0.84, 0.54), .15)], 0.05)


v, n, t = mesh(romper, (-0.72, -1.16, -0.45), (0.72, 0.0, 0.75), 0.011, 6500)
m.part('romper', m.cloth, v, n, t, colour('#FCF8F0') * mix(F([0.52, 0.47, 0.50]), F([1, 1, 1]), shade(lambda p: np.minimum(romper(p), cuffs(p)), v, n, 0.18)), skin=cloth, weights=pull(v))
a, b, c = mesh(cuffs, (-0.72, -1.16, -0.45), (0.72, 0.0, 0.75), 0.011, 3800)
m.part('cuffs', m.cloth, a, b, c, colour('#D6009A') * mix(F([0.6, 0.5, 0.6]), F([1, 1, 1]), shade(lambda p: np.minimum(romper(p), cuffs(p)), a, b, 0.10)), skin=cloth, weights=pull(a))

# Paint, in the colours of the caps around Ilse's paintings: uneven round drops that lie on the cloth.
rng = np.random.default_rng(5)
paints = ['#D6009A', '#1F8FE0', '#F2B705', '#2E9F57', '#F2662B', '#7A4FC0']
free = np.minimum(cuffs(v), 9) > 0.07
spots, V, N, T, C = [], [], [], [], []
for _ in range(4000):
    i = rng.integers(len(v)); r = rng.choice([0.020, 0.030, 0.042, 0.055], p=[.35, .3, .2, .15])
    if len(spots) == 44 or not free[i] or v[i, 1] < -1.0 or any(np.linalg.norm(v[i] - p) < r + q + 0.045 for p, q in spots):
        continue
    spots.append((v[i], r))
    x = np.cross(n[i], [0.3, 1, 0.2]); x /= np.linalg.norm(x); y = np.cross(n[i], x)
    w = np.linspace(0, 2 * np.pi, 22, endpoint=False)
    edge = r * (1 + 0.16 * np.sin(w * 3 + rng.uniform(0, 6)) + 0.09 * np.sin(w * 5 + rng.uniform(0, 6)))
    p = np.concatenate([[v[i]]] + [v[i] + (np.cos(w) * edge * k)[:, None] * x + (np.sin(w) * edge * k)[:, None] * y for k in (0.5, 0.85, 1.0)]).astype(F)
    for _k in range(6):
        p -= slope(romper, p) * romper(p)[:, None]
    s = slope(romper, p)
    p += s * F([0.007] * 45 + [0.0015] * 22)[:, None]
    o, k = sum(map(len, V)), np.arange(22); l = (k + 1) % 22
    T += [np.stack([np.zeros(22, int), 1 + k, 1 + l], 1) + o] + [np.concatenate([np.stack([a_ + k, a_ + 22 + k, a_ + l], 1), np.stack([a_ + l, a_ + 22 + k, a_ + 22 + l], 1)]) + o for a_ in (1, 23)]
    V.append(p); N.append(s); C.append(np.tile(colour(paints[len(spots) % 6]), (67, 1)))
V, N, T, C = map(np.concatenate, (V, N, T, C))
A, B, D = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
wrong = np.einsum('ij,ij->i', np.cross(B - A, D - A), N[T].sum(1)) < 0
T[wrong] = T[wrong][:, ::-1]
m.paint = m.material('paint', rough=0.35)
m.part('drops', m.paint, V, N, T, C, skin=cloth, weights=pull(V))


def curls(p):
    """One soft curl on top, with smaller ones that fall over the forehead."""
    d = np.full(p.shape[:-1], 9, F)
    a = np.linspace(0, 1, 44)
    turn = 1.2 + a * 6.6
    wide = 0.125 * (1 - a) ** 0.7
    d = tube(p, F(np.stack([wide * np.sin(turn), 0.955 + 0.155 * a ** 0.8, 0.09 + wide * np.cos(turn), 0.062 * (1 - a) ** 0.6 + 0.012], 1)))
    for x, to, long, thick in ((-0.04, -0.15, 0.31, 0.066), (0.05, 0.06, 0.35, 0.070), (0.10, 0.24, 0.29, 0.062), (-0.10, -0.31, 0.24, 0.052)):
        a = np.linspace(0, 1, 26)
        xs, zs = x + (to - x) * a ** 1.2, 0.10 + long * a
        rise = 0.44 + 0.535 * np.sqrt(np.maximum(0.05, 1 - (xs / 0.57) ** 2 - (zs / 0.535) ** 2))
        d = melt(d, tube(p, F(np.stack([xs, rise + 0.004 + 0.012 * np.sin(a * 3), zs, thick * (1 - a ** 2.2) ** 0.8 + 0.010], 1))), 0.045)
    return d


v, n, t = mesh(curls, (-0.50, 0.70, -0.16), (0.50, 1.28, 0.62), 0.0085, 3400)
c = mix(colour(HAIR), colour('#8A5836'), 0.6 * (0.5 + 0.5 * np.sin(v[:, 0] * 60 + v[:, 2] * 14)))
m.part('hair', m.hair, v, n, t, c * mix(F([0.4, 0.35, 0.35]), F([1, 1, 1]), shade(lambda p: np.minimum(curls(p), head(p)), v, n, 0.10)), 'head', (0, -0.08, 0))

for side, sx in (('L', 1), ('R', -1)):
    eye(m, side, (0.212 * sx, 0.375, 0.378), (0.17 * sx, 0.0, 0.98), 0.146, ('#3A1D0E', '#A5622E', '#1D0D06'), SKIN, '#3A2016', pupil=0.52, ring=0.84)
    x = np.linspace(0.115, 0.290, 9)
    p, _ = onto(head, x * sx, 0.600 + 0.026 * np.sin((x - 0.10) / 0.2 * np.pi), lift=0.0)
    line = np.concatenate([p, (0.010 + 0.005 * np.sin(np.linspace(0.3, np.pi, 9)))[:, None]], 1).astype(F)
    f = lambda q: tube(q, line)
    lo, hi = p.min(0) - 0.04, p.max(0) + 0.04
    v, n, t = mesh(f, lo, hi, 0.006, 300)
    m.part('brow' + side, m.hair, v, n, t, np.tile(colour(HAIR), (len(v), 1)), 'head', p.mean(0))
mouth(m, head, (0, 0.165), 0.125, '#C25E58', drop=0.145)


def brush(p):
    a, b = F([-0.470, -0.560, 0.430]), F([-0.700, -0.130, 0.560])
    return tube(p, curve([(*(a + (b - a) * s), r) for s, r in ((-0.1, 0.012), (0.2, 0.020), (0.55, 0.026), (0.72, 0.022))], 16)), \
        tube(p, F([(*(a + (b - a) * s), r) for s, r in ((0.70, 0.028), (0.84, 0.030))])), tube(p, curve([(*(a + (b - a) * s), r) for s, r in ((0.84, 0.026), (0.95, 0.040), (1.08, 0.026), (1.18, 0.006))], 12))


m.wood = m.material('brush', rough=0.35)
for i, (name, hexa) in enumerate((('handle', '#F2B705'), ('ferrule', '#C9CDD2'), ('bristles', '#D6009A'))):
    v, n, t = mesh(lambda q: brush(q)[i], (-0.80, -0.68, 0.36), (-0.40, 0.02, 0.66), 0.007, 420)
    m.part(name, m.wood, v, n, t, np.tile(colour(hexa), (len(v), 1)), 'handR', (-0.440, -0.410, 0.120))
m.save(sys.argv[1] + '/baby.glb')
