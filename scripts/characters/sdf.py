"""Shapes as distance functions: smooth, round forms that melt into each other, turned into light meshes.

x: to the right of the picture, y: up, z: towards the viewer. A character is about 2 units tall.
"""
import numpy as np
from skimage.measure import marching_cubes
from scipy.ndimage import zoom
from concurrent.futures import ThreadPoolExecutor
import fast_simplification

F = np.float32


def ball(p, c, r):
    return np.linalg.norm(p - F(c), axis=-1) - r


def egg(p, c, r, turn=None):
    q = p - F(c)
    if turn is not None:
        q = q @ F(turn)
    r = F(r)
    k0 = np.linalg.norm(q / r, axis=-1)
    k1 = np.linalg.norm(q / (r * r), axis=-1)
    return np.where(k1 > 1e-6, k0 * (k0 - 1) / np.maximum(k1, 1e-6), -r.min())


def limb(p, a, b, ra, rb):
    """From a to b, as thick as ra at a and rb at b."""
    a, b = F(a), F(b)
    ba = b - a
    h = np.clip(((p - a) @ ba) / float(ba @ ba), 0, 1)
    return np.linalg.norm(p - a - h[..., None] * ba, axis=-1) - (ra + (rb - ra) * h)


def melt(a, b, k):
    """Union with a soft seam as wide as k."""
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def cut(a, b, k=0.0):
    """a without b."""
    return -melt(-a, b, k) if k else np.maximum(a, -b)


def curve(points, n):
    """A smooth line through the points. Every column is interpolated, so radii can come along."""
    P = np.array(points, float)
    P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    for t in np.linspace(0, len(points) - 1 - 1e-9, n):
        i = int(t)
        f = t - i
        a, b, c, d = P[i:i + 4]
        out.append(0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3))
    return np.array(out, F)


def tube(p, line):
    """Balls along a line (x, y, z, radius), close enough together to look like one body."""
    d = np.full(p.shape[:-1], 9, F)
    for a, b in zip(line[:-1], line[1:]):
        d = np.minimum(d, limb(p, a[:3], b[:3], a[3], b[3]))
    return d


def basis(u, v):
    """Turns the world into a local frame: rows are the directions u, v and their normal w."""
    u = np.array(u, float); u /= np.linalg.norm(u)
    v = np.array(v, float); v -= u * (u @ v); v /= np.linalg.norm(v)
    return np.array([u, v, np.cross(u, v)], F)


def blade(p, origin, frame, line, flat):
    """A fin: a tube in the plane of the frame, pressed flat across it."""
    q = (p - F(origin)) @ frame.T
    q = q * F([1, 1, flat])
    line = curve([(a, b, 0, r) for a, b, r in line], 5 * len(line))
    return tube(q, line) / (1 + (flat - 1) * 0.35)


def mesh(f, low, high, step, faces):
    """The surface of f inside the box, with at most this many triangles. Normals come from f, so few triangles look smooth."""
    # First roughly, then finely, but only near the surface.
    wide = 5
    count = [int(np.ceil((b - a) / (step * wide))) for a, b in zip(low, high)]
    at = lambda i, s: F(low) + i.astype(F) * s
    rough = np.stack(np.meshgrid(*[np.arange(c + 1) for c in count], indexing='ij'), -1)
    d = f(at(rough, step * wide)).astype(F)
    fine = zoom(d, [(c * wide + 1) / (c + 1) for c in count], order=1, grid_mode=False)
    near = np.argwhere(np.abs(fine) < step * wide * 1.9)
    parts = np.array_split(near, max(1, len(near) // 400_000))
    with ThreadPoolExecutor(4) as pool:
        fine[tuple(near.T)] = np.concatenate(list(pool.map(lambda i: f(at(i, step)), parts)))
    d = fine
    v, t, _, _ = marching_cubes(d, 0, spacing=(step,) * 3)
    v = (v + F(low)).astype(F)
    t = t[:, ::-1].astype(np.int32)
    if len(t) > faces:
        v, t = fast_simplification.simplify(v, t, target_count=faces, agg=4)
    v = v.astype(F)
    n = slope(f, v)
    for _ in range(3):  # back onto the surface
        v = v - n * f(v)[:, None] * 0.7
    n = slope(f, v)
    a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    side = np.einsum('ij,ij->i', np.cross(b - a, c - a), n[t].sum(1))
    if (side < 0).mean() > 0.5:
        t = t[:, ::-1]
    return v, n, t


def slope(f, v, e=2e-3):
    n = np.stack([f(v + F(o) * e) - f(v - F(o) * e) for o in np.eye(3)], -1)
    return (n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)).astype(F)


def shade(f, v, n, reach=0.22, power=1.0):
    """How much light reaches each point, 0 to 1: folds are darker."""
    s = np.zeros(len(v), F)
    for i in range(1, 6):
        h = reach * i / 5
        s += (h - np.minimum(f(v + n * h), h)) / 1.6 ** (i - 1)
    return np.clip(1 - power * s / (reach * 1.4), 0, 1)


def mix(a, b, t):
    t = np.asarray(t, F)[..., None]
    return F(a) * (1 - t) + F(b) * t


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def colour(hexa):
    """The way screens store colours, turned into light, which is what the models need."""
    c = np.array([int(hexa[i:i + 2], 16) / 255 for i in (1, 3, 5)], F)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(F)


def follow(v, bones, tau):
    """Which bones each point follows: the nearest ones, softly. bones: (a, b, radius)."""
    d = np.stack([limb(v, a, b, r, r) for a, b, r in bones], -1)
    w = np.exp(-(d - d.min(-1, keepdims=True)) / tau)
    return w / w.sum(-1, keepdims=True)
