"""A blue dolphin. It stands upright in the water, looks at you, and has a jaw that opens."""
import sys
import numpy as np
from sdf import *
from glb import Model
from face import eye

SPINE = curve([  # x, y, z, thickness: from the tail to the forehead
    (0, -1.03, 0.16, 0.060), (0, -0.92, 0.00, 0.085), (0, -0.74, -0.14, 0.150), (0, -0.46, -0.195, 0.265), (0, -0.14, -0.14, 0.370),
    (0, 0.18, -0.06, 0.425), (0, 0.48, 0.00, 0.445), (0, 0.76, 0.06, 0.470), (0, 0.90, 0.11, 0.440)], 90)
BEAK, JAW = curve([(0, 0.74, 0.36, 0.255), (0, 0.690, 0.58, 0.165), (0, 0.680, 0.72, 0.125), (0, 0.695, 0.80, 0.105)], 24), curve([(0, 0.59, 0.30, 0.21), (0, 0.575, 0.52, 0.125), (0, 0.588, 0.67, 0.092), (0, 0.608, 0.735, 0.074)], 24)
HINGE = F([0, 0.60, 0.30])


def lips(p):
    """Height of the line between the jaws. It rises at the corners: a dolphin always smiles."""
    x, z = np.abs(p[..., 0]), p[..., 2]
    return 0.628 + 0.022 * step(0.55, 0.85, z) + 0.95 * np.maximum(0.52 - z, 0) ** 1.6 + 0.05 * step(0.18, 0.40, x)


def mouth(p):
    y, z = p[..., 1] - lips(p), p[..., 2]
    slit = np.abs(y) - 0.0125
    inside = np.maximum(0.300 - z, np.abs(p[..., 0]) - 0.43)
    return np.maximum(slit, inside)


def fins(p):
    q = p.copy(); q[..., 0] = np.abs(q[..., 0])
    arm = blade(q, (0.34, 0.16, 0.10), basis((0.74, -0.62, 0.26), (0.55, 0.72, 0.0)), [(0, 0, 0.135), (0.17, 0.005, 0.135), (0.33, -0.03, 0.105), (0.46, -0.085, 0.062), (0.54, -0.135, 0.030)], 2.5)
    fluke = blade(q, (0.0, -0.98, 0.15), basis((0.93, -0.30, 0.22), (0.24, 0.72, -0.65)), [(0, 0, 0.115), (0.16, 0.035, 0.115), (0.31, 0.015, 0.085), (0.43, -0.045, 0.048), (0.50, -0.10, 0.022)], 2.7)
    back = blade(p, (0, 0.20, -0.42), basis((0, 0.10, -1), (0, 1, 0.1)), [(0, 0.02, 0.17), (0.12, -0.03, 0.125), (0.23, -0.11, 0.075), (0.31, -0.20, 0.032)], 2.6)
    return arm, fluke, back


def solid(p):
    d = tube(p, SPINE)
    d = melt(d, tube(p, BEAK), 0.10)
    d = melt(d, tube(p, JAW), 0.05)
    q = p.copy(); q[..., 0] = np.abs(q[..., 0])
    d = melt(d, ball(q, (0.265, 0.625, 0.275), 0.165), 0.16)  # cheeks
    d = cut(d, ball(q, (0.325, 0.880, 0.400), 0.150), 0.03)  # where the eyes sit
    for f, k in zip(fins(p), (0.10, 0.11, 0.09)):
        d = melt(d, f, k)
    return d


def whole(p):
    return cut(solid(p), mouth(p), 0.02)


m = Model()
m.skin, m.eye, m.light = m.material('skin', rough=0.34), m.material('eye', rough=0.08), m.material('light', rough=0.2, emissiveFactor=[0.9, 0.9, 0.9])

JOINTS = {'root': (None, (0, 0, -0.06)), 'body': ('root', (0, -0.05, -0.14)), 'chest': ('body', (0, 0.32, -0.05)), 'head': ('chest', (0, 0.52, 0.00)), 'jaw': ('head', HINGE),
          'tail1': ('root', (0, -0.38, -0.23)), 'tail2': ('tail1', (0, -0.68, -0.17)), 'tail3': ('tail2', (0, -0.93, 0.02)),
          'armL': ('chest', (0.36, 0.17, 0.10)), 'armR': ('chest', (-0.36, 0.17, 0.10)), 'handL': ('armL', (0.60, -0.03, 0.19)), 'handR': ('armR', (-0.60, -0.03, 0.19))}
for name, (parent, at) in JOINTS.items():
    m.node(name, parent, at)
names = list(JOINTS)[1:]
skin = m.bones(names)

v, n, t = mesh(whole, (-1.02, -1.45, -0.95), (1.02, 1.42, 1.02), 0.0110, 15000)

W = follow(v, [((0, -0.25, -0.2), (0, 0.10, -0.1), .33), ((0, 0.12, -0.1), (0, 0.32, -0.03), .42), ((0, 0.60, 0.04), (0, 0.90, 0.15), .45), ((9, 9, 9), (9, 9, 8), .1),
               ((0, -0.40, -0.2), (0, -0.60, -0.18), .20), ((0, -0.70, -0.16), (0, -0.86, -0.06), .10), ((-0.34, -1.06, 0.24), (0.34, -1.06, 0.24), .09),
               ((0.46, 0.06, 0.14), (0.54, 0.0, 0.17), .09), ((-0.46, 0.06, 0.14), (-0.54, 0.0, 0.17), .09), ((0.64, -0.08, 0.2), (0.76, -0.2, 0.25), .06), ((-0.64, -0.08, 0.2), (-0.76, -0.2, 0.25), .06)], 0.075)
# The jaw: everything below the lips, from the hinge forward, softly at the throat.
below = step(0.004, -0.004, v[:, 1] - lips(v)) * step(0.24, 0.42, v[:, 2]) * step(0.32, 0.44, v[:, 1] + 0.12 * step(0.45, 0.6, v[:, 2])) * step(0.43, 0.33, np.abs(v[:, 0]))
j = names.index('jaw')
W[:, j] = 0
W = W * (1 - below[:, None]); W[:, j] = below

# Colours: deep blue back, bright sides, a pale belly, and pink inside the mouth.
x, y, z = np.abs(v[:, 0]), v[:, 1], v[:, 2]
k = np.argmin(np.abs(SPINE[None, :, 1] - y[:, None]), 1)
front = (z - SPINE[k, 2]) / np.maximum(SPINE[k, 3], 0.05)
a_, fl_, bk_ = fins(v)
body = tube(v, SPINE)
on_fin = np.maximum.reduce([step(0.05, -0.02, f - np.maximum(body, 0)) * step(0.0, 0.05, body) for f in (a_, fl_, bk_)])
c = mix(colour('#2F9BEA'), colour('#0B5FC0'), step(0.25, -0.75, front))
c = mix(c, colour('#59B8F5'), step(0.10, 0.45, front) * 0.55)
belly = step(0.26, 0.62, front - 0.42 * step(0.12, 0.42, x)) * step(0.66, 0.46, y) * step(-0.92, -0.62, y)
belly = np.maximum(belly, step(0.010, -0.012, y - lips(v) + 0.012) * step(0.20, 0.34, z) * step(0.36, 0.48, y))
belly = belly * (1 - on_fin)
c = mix(c, colour('#F4F8FB'), belly)
c = mix(c, colour('#1470CF'), on_fin * 0.55)
q = np.stack([x, y, z], -1).astype(F)
c = mix(c, colour('#FF8FB0'), 0.55 * step(0.115, 0.02, np.linalg.norm((q - F([0.385, 0.665, 0.385])) * F([0.8, 1, 0.9]), axis=1)))  # blush
inner = step(-0.004, -0.016, solid(v)) * step(0.022, 0.012, np.abs(y - lips(v))) * (z > 0.29)
c = mix(c, colour('#E0607E'), inner)
s = shade(whole, v, n)
c = c * mix(F([0.30, 0.42, 0.66]), F([1, 1, 1]), s)
m.part('skin', m.skin, v, n, t, c, skin=skin, weights=W)

for side, sx in (('L', 1), ('R', -1)):
    eye(m, side, (0.290 * sx, 0.865, 0.372), (0.40 * sx, 0.06, 0.90), 0.162, ('#0E3B78', '#3E9BE8', '#06142B'), '#2A8FE2', '#052255', pupil=0.62, ring=0.92, rest=0.95, line=0.36)
m.save(sys.argv[1] + '/dolphin.glb')
