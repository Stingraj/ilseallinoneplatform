"""A butterfly with a friendly face. The wings are thin, patterned and shimmer."""
import sys
import numpy as np
from sdf import *
from glb import Model
from face import eye, mouth

two = lambda p: np.concatenate([np.abs(p[..., :1]), p[..., 1:]], -1)
FEEL = curve([(0.10, 0.80, 0.02, 0.022), (0.20, 1.00, 0.04, 0.017), (0.36, 1.14, 0.08, 0.015), (0.50, 1.13, 0.12, 0.015), (0.545, 1.05, 0.13, 0.016), (0.50, 1.00, 0.13, 0.018)], 40)


def head(p):
    q = two(p)
    d = egg(q, (0, 0.46, 0.05), (0.395, 0.375, 0.355))
    d = melt(d, ball(q, (0.195, 0.330, 0.190), 0.180), 0.16)
    d = cut(d, ball(q, (0.185, 0.470, 0.500), 0.140), 0.05)
    return melt(d, ball(q, (0, 0.345, 0.385), 0.030), 0.04)


def feelers(p):
    return np.minimum(tube(two(p), FEEL), ball(two(p), FEEL[-1, :3], 0.046))


def trunk(p):
    d = egg(p, (0, -0.02, 0.0), (0.185, 0.230, 0.180))
    line = curve([(0, -0.18, 0.00, 0.150), (0, -0.42, 0.015, 0.142), (0, -0.66, 0.05, 0.108), (0, -0.84, 0.10, 0.052)], 40)
    d = melt(d, tube(p, line), 0.06)
    d = d + 0.010 * np.sin(p[..., 1] * 46) * step(-0.18, -0.30, p[..., 1])
    return d


def arm(p):
    d = melt(limb(p, (0.13, 0.05, 0.08), (0.255, -0.045, 0.20), 0.040, 0.034), limb(p, (0.255, -0.045, 0.20), (0.215, -0.060, 0.345), 0.034, 0.036), 0.02)
    return melt(d, ball(p, (0.205, -0.050, 0.385), 0.055), 0.03)


m = Model()
m.skin, m.fur, m.wing = m.material('skin', rough=0.55), m.material('fur', rough=0.95), m.material('wing', rough=0.55, doubleSided=True)
m.eye, m.light, m.mouth = m.material('eye', rough=0.08), m.material('light', rough=0.2, emissiveFactor=[0.9, 0.9, 0.9]), m.material('mouth', rough=0.45)
for name, parent, at in [('root', None, (0, 0, 0)), ('body', 'root', (0, -0.05, 0)), ('head', 'body', (0, 0.18, 0)), ('tail', 'body', (0, -0.22, 0)), ('armL', 'body', (0.13, 0.05, 0.08)), ('armR', 'body', (-0.13, 0.05, 0.08)),
                         ('wingL', 'body', (0.07, 0.04, -0.10)), ('wingR', 'body', (-0.07, 0.04, -0.10)), ('hindL', 'body', (0.07, -0.08, -0.12)), ('hindR', 'body', (-0.07, -0.08, -0.12))]:
    m.node(name, parent, at)

v, n, t = mesh(head, (-0.55, 0.0, -0.42), (0.55, 0.95, 0.55), 0.010, 9000)
q = two(v)
c = mix(colour('#5B3A8E'), colour('#7D55B8'), step(0.2, 0.8, v[:, 1]))
c = mix(c, colour('#FFF1E2'), step(0.035, -0.040, egg(q, (0.10, 0.415, 0.40), (0.265, 0.250, 0.30))))
c = mix(c, colour('#FF86A6'), 0.6 * step(0.115, 0.02, np.linalg.norm(q - F([0.262, 0.290, 0.325]), axis=1)))
m.part('face', m.skin, v, n, t, c * mix(F([0.45, 0.35, 0.55]), F([1, 1, 1]), shade(head, v, n, 0.16)), 'head', (0, 0.18, 0))
v, n, t = mesh(feelers, (-0.66, 0.66, -0.08), (0.66, 1.24, 0.24), 0.008, 2200)
m.part('feelers', m.skin, v, n, t, mix(colour('#4A2E78'), colour('#F2B705'), step(0.075, 0.05, ball(two(v), FEEL[-1, :3], 0))), 'head', (0, 0.18, 0))
v, n, t = mesh(trunk, (-0.36, -0.98, -0.26), (0.36, 0.30, 0.42), 0.009, 5200)
rings = step(-0.25, 0.25, np.sin(v[:, 1] * 46 + 2.2)) * step(-0.195, -0.215, v[:, 1])  # the ring above would only show as specks
c = mix(mix(colour('#6A459F'), colour('#4A2E78'), step(-0.1, -0.8, v[:, 1])), colour('#FFC93C'), rings * step(-0.05, 0.10, v[:, 2] + 0.06))
m.part('trunk', m.fur, v, n, t, c * mix(F([0.4, 0.3, 0.5]), F([1, 1, 1]), shade(trunk, v, n, 0.12)), skin=m.bones(['body', 'tail']), weights=np.stack([step(-0.42, -0.18, v[:, 1]), 1 - step(-0.42, -0.18, v[:, 1])], 1))


def wing(edge, root, veins, sx, bend, colours, dots):
    """A sheet between the root and an outline, coloured point by point. edge: (x, y) round the wing."""
    nr, na = 36, 84
    line = curve([(x, y, 0) for x, y in edge], na + 1)[:, :2]
    s = np.linspace(0, 1, nr + 1) ** 0.85
    p2 = (F(root) + (line[None] - F(root)) * s[:, None, None].astype(F)).reshape(-1, 2)
    ss, aa = [g.ravel() for g in np.meshgrid(s, np.linspace(0, 1, na + 1), indexing='ij')]
    far = np.linalg.norm(p2 - F(root), axis=1)
    z = -0.10 + bend * far ** 1.6 + 0.018 * np.sin(aa * veins * 2 * np.pi) * ss * (1 - ss) * 2
    v = np.stack([p2[:, 0], p2[:, 1], z], 1).astype(F)
    i = (np.arange(nr)[:, None] * (na + 1) + np.arange(na)[None]).ravel(); w = na + 1
    t = np.concatenate([np.stack([i, i + w, i + 1], 1), np.stack([i + 1, i + w, i + w + 1], 1)])
    g = np.zeros_like(v)
    fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for k in range(3):
        np.add.at(g, t[:, k], fn)
    if g[:, 2].mean() < 0:
        g, t = -g, t[:, ::-1]
    n = (g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)).astype(F)
    glow, body, tip, dark = map(colour, colours)
    c = mix(mix(glow, body, step(0.05, 0.50, ss)), tip, step(0.45, 0.90, ss))
    vein = np.abs((aa * veins) % 1 - 0.5) * 2  # 1 on a vein
    c = mix(c, dark, step(0.90 - 0.10 * ss, 1.0, vein) * step(0.10, 0.3, ss) * 0.85)
    border = 0.86 + 0.030 * np.cos(aa * veins * 2 * np.pi)
    c = mix(c, dark, step(border - 0.02, border + 0.015, ss))
    d = np.hypot((aa * dots - np.floor(aa * dots) - 0.5) * 1.0, (ss - 0.935) * 13)
    c = mix(c, colour('#FFFFFF'), step(0.36, 0.24, d) * step(0.20, 0.28, aa) * step(0.86, 0.78, aa))
    flip = F([sx, 1, 1])
    return v * flip, n * flip, t if sx > 0 else t[:, ::-1], c


FORE = [(0.10, 0.10), (0.34, 0.50), (0.68, 0.90), (1.02, 1.08), (1.20, 0.98), (1.18, 0.66), (1.06, 0.34), (0.94, 0.08), (0.62, -0.06), (0.30, -0.08), (0.10, 0.00)]
HIND = [(0.10, 0.00), (0.42, 0.02), (0.76, -0.06), (0.94, -0.28), (0.92, -0.58), (0.72, -0.86), (0.48, -0.94), (0.30, -0.74), (0.18, -0.42), (0.09, -0.14)]
for side, sx in (('L', 1), ('R', -1)):
    v, n, t = mesh(arm, (0.05, -0.16, 0.0), (0.33, 0.12, 0.47), 0.0075, 1100)
    flip = F([sx, 1, 1])
    c = mix(colour('#6A459F'), colour('#FFF1E2'), step(0.30, 0.335, v[:, 2])) * mix(F([0.4, 0.3, 0.5]), F([1, 1, 1]), shade(arm, v, n, 0.06))
    m.part('hand' + side, m.fur, v * flip, n * flip, t if sx > 0 else t[:, ::-1], c, 'arm' + side, (0.13 * sx, 0.05, 0.08))
    v, n, t, c = wing(HIND, (0.09, -0.06), 6, sx, -0.10, ('#FFE08A', '#FF8A3D', '#F0457E', '#3A1D5E'), 9)
    m.part('hindsheet' + side, m.wing, v - F([0, 0, 0.03]), n, t, c, 'hind' + side, (0.07 * sx, -0.08, -0.12))
    v, n, t, c = wing(FORE, (0.09, 0.04), 7, sx, -0.06, ('#FFC44D', '#FF5FA2', '#C4149B', '#3A1D5E'), 11)
    m.part('foresheet' + side, m.wing, v, n, t, c, 'wing' + side, (0.07 * sx, 0.04, -0.10))
    eye(m, side, (0.178 * sx, 0.455, 0.270), (0.18 * sx, 0.02, 0.98), 0.135, ('#1E5B4E', '#58D0A0', '#0A2A24'), '#FBE6D6', '#2C1850', pupil=0.56, ring=0.90, rest=1.15)
mouth(m, head, (0, 0.262), 0.085, '#B5524A', drop=0.105, curl=0.035)
m.save(sys.argv[1] + '/butterfly.glb')
