"""Eyes and lids, the same for everyone: a ball that can turn, a lid that can close, and a small light in it."""
import numpy as np
from sdf import F, colour, mix, step


def sphere(rings, around, top=0.0, bottom=np.pi):
    """A ball of one unit, or a slice of it, with its pole towards the viewer (z)."""
    a = np.linspace(top, bottom, rings + 1)
    b = np.linspace(0, 2 * np.pi, around + 1)
    aa, bb = np.meshgrid(a, b, indexing='ij')
    v = np.stack([np.sin(aa) * np.cos(bb), np.sin(aa) * np.sin(bb), np.cos(aa)], -1).reshape(-1, 3)
    i = np.arange(rings)[:, None] * (around + 1) + np.arange(around)[None]
    i = i.ravel()
    w = around + 1
    t = np.concatenate([np.stack([i, i + w, i + 1], 1), np.stack([i + 1, i + w, i + w + 1], 1)])
    p = v[t]
    return v.astype(F), v.astype(F), t[np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) > 1e-7]


def towards(d):
    """The turn that points z in direction d and keeps the head level, as (x, y, z, w)."""
    z = np.array(d, float); z /= np.linalg.norm(z)
    x = np.cross([0, 1, 0], z); x /= np.linalg.norm(x)
    y = np.cross(z, x)
    m = np.stack([x, y, z], 1)
    w = np.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    return np.array([(m[2, 1] - m[1, 2]) / (4 * w), (m[0, 2] - m[2, 0]) / (4 * w), (m[1, 0] - m[0, 1]) / (4 * w), w]), m


def eye(model, side, at, look, r, iris, skin, lash, head='head', pupil=0.40, ring=0.72, white='#FFFFFF', lid=1.07, rest=0.8, line=0.13):
    """side: L or R. pupil and ring: how far the dark middle and the coloured ring reach, in radians. rest: how far the open lid
    is turned back. line: how thick the dark edge of the lid is."""
    turn, frame = towards(look)
    at = np.array(at, float)
    model.node('eye' + side, head, at, turn)
    v, n, t = sphere(30, 40)
    angle = np.arccos(np.clip(v[:, 2], -1, 1))
    low = step(0.6, -0.8, v[:, 1] / np.maximum(np.sin(angle), 1e-3))  # light falls through the iris and out below
    c = mix(mix(colour(iris[0]), colour(iris[1]), low), colour(white), step(ring, ring + 0.05, angle))
    c = mix(colour(iris[2]), c, np.clip(np.abs(angle - ring + 0.03) / 0.09, 0, 1) ** 1.5 * (angle < ring) + (angle >= ring))
    c = mix(colour('#07060A'), c, step(pupil, pupil + 0.05, angle))
    c = c * (1 - 0.28 * step(0.15, 1.0, v[:, 1])[:, None] * (angle > ring)[:, None])  # the lid's shadow on the white
    model.part('ball' + side, model.eye, v * r + at, n, t, c, 'eye' + side, at)
    # The lids: shells with a dark edge. The lower one stays; the upper one is half a ball, and turning it forward closes the eye.
    for name, size, reach, angle in (('lid', lid, np.pi / 2, -rest), ('under', lid - 0.022, np.pi / 2 - 0.62, None)):
        v, n, t = sphere(14, 32, 0, reach)
        v, n = (np.stack([q[:, 0], q[:, 2], -q[:, 1]], 1) for q in (v, n))
        if angle is None:
            v, n = v * F([1, -1, -1]), n * F([1, -1, -1])
            edge = step(np.cos(reach) + 0.05, np.cos(reach) + 0.01, -v[:, 1]) * 0.35
        else:
            edge = step(line + 0.04, line - 0.04, v[:, 1])
        model.part(name + side, model.skin, (v * r * size + at).astype(F), n, t, mix(colour(skin), colour(lash), edge), 'eye' + side, at, None if angle is None else (np.sin(angle / 2), 0, 0, np.cos(angle / 2)))
    up, right = frame[:, 1], np.array([1, 0, 0])
    for name, d, size in (('glint', frame[:, 2] * 0.90 + up * 0.36 - right * 0.24, 0.17), ('spark', frame[:, 2] * 0.93 - up * 0.30 + right * 0.22, 0.075)):
        v, n, t = sphere(6, 12)
        d = F(d / np.linalg.norm(d))
        p = at + d * r * 0.985
        model.part(name + side, model.light, ((v - np.outer(v @ d, d) * 0.75) * r * size + p).astype(F), n, t, np.ones_like(v), head, p)


def onto(f, x, y, start=1.5, lift=0.004):
    """The point on the front of f behind (x, y), and the way it faces."""
    from sdf import slope
    p = np.stack([x, y, np.full_like(x, start)], -1).astype(F)
    for _ in range(60):
        p[:, 2] -= np.clip(f(p), -0.05, 0.1) * 0.8
    n = slope(f, p)
    return p + n * lift, n


def mouth(model, f, at, wide, lip, parent='head', opened=0.62, drop=0.15, curl=0.05, colours=('#5A1420', '#F0788C')):
    """A smile that can open into a laugh. at: its middle (x, y). It lies on the surface of f."""
    nu, nv = 36, 14
    u, s = np.meshgrid(np.linspace(-1, 1, nu + 1), np.linspace(0, 1, nv + 1), indexing='ij')
    u, s = u.ravel(), s.ravel()
    taper = np.sqrt(np.maximum(1 - u * u, 0))
    line = at[1] + curl * u * u
    thin = 0.0085 * (0.35 + 0.65 * taper)
    shut = np.stack([at[0] + u * wide, line + thin * (1 - 2 * s)], 1)
    top = at[1] + curl * 0.75 * u * u + 0.012
    big = np.stack([at[0] + u * wide * opened * 1.35, top - s * taper ** 0.75 * drop], 1)
    a, n = onto(f, shut[:, 0], shut[:, 1])
    b, _ = onto(f, big[:, 0], big[:, 1])
    i = (np.arange(nu)[:, None] * (nv + 1) + np.arange(nv)[None]).ravel()
    w = nv + 1
    t = np.concatenate([np.stack([i, i + 1, i + w], 1), np.stack([i + w, i + 1, i + w + 1], 1)])
    tongue = step(0.50, 0.62, s + 0.25 * (1 - taper)) * step(0.35, 0.6, taper)
    c = mix(colour(colours[0]), colour(colours[1]), tongue)
    c = mix(c, colour(lip), np.maximum(step(0.93, 1, s), step(0.07, 0, s)) * 0.8)
    centre = np.array([at[0], at[1], a[:, 2].mean()])
    model.part('mouth', model.mouth, a, n, t, c, parent, centre, shapes={'open': b})
