"""Writes a rigged model as one small .glb file: whole numbers instead of fractions wherever that cannot be seen."""
import json
import struct
import numpy as np


class Model:
    def __init__(self):
        self.nodes, self.meshes, self.skins, self.materials, self.views, self.accessors = [], [], [], [], [], []
        self.names, self.data = {}, bytearray()

    def node(self, name, parent=None, at=(0, 0, 0), turn=None, **more):
        """at: in the world. Bones and parts are described where they are, not relative to each other."""
        i = len(self.nodes)
        self.names[name] = i
        self.nodes.append({'name': name, '_at': np.array(at, float), '_parent': parent, **({'rotation': [float(x) for x in turn]} if turn is not None else {}), **more})
        return i

    def material(self, name, **values):
        self.materials.append({'name': name, 'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': values.pop('rough', 0.6)}, **values})
        return len(self.materials) - 1

    def _put(self, array, target=None, stride=None):
        while len(self.data) % 4:
            self.data.append(0)
        raw = array.tobytes()
        view = {'buffer': 0, 'byteOffset': len(self.data), 'byteLength': len(raw)}
        if stride:
            view['byteStride'] = stride
        if target:
            view['target'] = target
        self.data += raw
        self.views.append(view)
        return len(self.views) - 1

    def _attribute(self, a, kind, code, normalized=False, limits=False, target=34962):
        """Pads every point to a multiple of four bytes, which graphics chips want."""
        size = a.dtype.itemsize * a.shape[1]
        pad = (4 - size % 4) % 4
        if pad:
            a = np.concatenate([a, np.zeros((len(a), pad // a.dtype.itemsize), a.dtype)], 1)
        entry = {'bufferView': self._put(a, target, size + pad), 'componentType': code, 'count': len(a), 'type': kind}
        if normalized:
            entry['normalized'] = True
        if limits:
            n = {'VEC3': 3, 'VEC4': 4}[kind]
            entry['min'], entry['max'] = a[:, :n].min(0).tolist(), a[:, :n].max(0).tolist()
        self.accessors.append(entry)
        return len(self.accessors) - 1

    def part(self, name, material, v, n, t, rgb, parent=None, at=(0, 0, 0), turn=None, skin=None, weights=None, shapes=None):
        """One mesh. With skin it bends with the bones; without, it hangs on its parent. shapes: other positions to blend to."""
        at = np.array(at, float)
        # Neighbouring points next to each other: the graphics chip likes that, and the file packs better.
        order = np.unique(t.ravel(), return_index=True)
        rank = order[0][np.argsort(order[1])]
        back = np.empty(len(v), int); back[rank] = np.arange(len(rank))
        v, n, rgb, t = v[rank], n[rank], rgb[rank], back[t]
        if weights is not None:
            weights = weights[rank]
        local = v - at if skin is None else v
        scale = float(np.abs(local).max())
        attributes = {
            'POSITION': self._attribute(np.round(local / scale * 32767).astype(np.int16), 'VEC3', 5122, True, True),
            'NORMAL': self._attribute(np.round(n * 127).astype(np.int8), 'VEC3', 5120, True),
            'COLOR_0': self._attribute(np.round(np.clip(rgb, 0, 1) * 65535).astype(np.uint16), 'VEC3', 5123, True),
        }
        primitive = {'attributes': attributes, 'material': material}
        if shapes:
            primitive['targets'] = [{'POSITION': self._attribute(np.round((s[rank] - v) / scale * 32767).astype(np.int16), 'VEC3', 5122, True, True)} for s in shapes.values()]
        if skin is not None:
            top = np.argsort(-weights, 1)[:, :4]
            w = np.take_along_axis(weights, top, 1)
            if w.shape[1] < 4:
                top, w = (np.pad(x, ((0, 0), (0, 4 - x.shape[1]))) for x in (top, w))
            w8 = np.round(w / w.sum(1, keepdims=True) * 255).astype(int)
            w8[:, 0] += 255 - w8.sum(1)
            top[w8 == 0] = 0
            attributes['JOINTS_0'] = self._attribute(top.astype(np.uint8), 'VEC4', 5121)
            attributes['WEIGHTS_0'] = self._attribute(w8.astype(np.uint8), 'VEC4', 5121, True)
        self.accessors.append({'bufferView': self._put(t.astype(np.uint16).ravel(), 34963), 'componentType': 5123, 'count': t.size, 'type': 'SCALAR'})
        primitive['indices'] = len(self.accessors) - 1
        mesh = {'name': name, 'primitives': [primitive]}
        if shapes:
            mesh['extras'] = {'targetNames': list(shapes)}
            mesh['weights'] = [0] * len(shapes)
        self.meshes.append(mesh)
        self.node(name, parent, at if skin is None else (0, 0, 0), turn, mesh=len(self.meshes) - 1, scale=[scale] * 3, **({'skin': skin} if skin is not None else {}))
        if skin is not None:
            # Bent meshes ignore their own size, so it goes into the bones' starting positions.
            self.skins[skin]['_scale'] = self.skins[skin].get('_scale', [])
            self.skins[skin]['_scale'].append((self.names[name], scale))
        return len(self.nodes) - 1

    def bones(self, names):
        self.skins.append({'joints': [self.names[n] for n in names]})
        return len(self.skins) - 1

    def save(self, path):
        skins = []
        for s in self.skins:
            for node, scale in s.get('_scale', []):
                inverse = np.zeros((len(s['joints']), 16), np.float32)
                for i, j in enumerate(s['joints']):
                    m = np.eye(4); m[:3, :3] *= scale; m[:3, 3] = -self.nodes[j]['_at']
                    inverse[i] = m.T.ravel()
                self.accessors.append({'bufferView': self._put(inverse), 'componentType': 5126, 'count': len(inverse), 'type': 'MAT4'})
                skins.append({'joints': s['joints'], 'inverseBindMatrices': len(self.accessors) - 1})
                self.nodes[node]['skin'] = len(skins) - 1
        nodes, roots = [], []
        for i, n in enumerate(self.nodes):
            parent = n['_parent']
            up = self.nodes[self.names[parent]] if parent else None
            out = {k: x for k, x in n.items() if k[0] != '_'}
            if 'skin' in out:
                out.pop('scale')
            else:
                out['translation'] = [round(float(x), 5) for x in n['_at'] - (up['_at'] if up else 0)]
            nodes.append(out)
            if up is None:
                roots.append(i)
            else:
                nodes[self.names[parent]].setdefault('children', []).append(i)
        while len(self.data) % 4:
            self.data.append(0)
        doc = {'asset': {'version': '2.0', 'generator': 'scripts/characters'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
               'scene': 0, 'scenes': [{'nodes': roots}], 'nodes': nodes, 'meshes': self.meshes, 'skins': skins, 'materials': self.materials,
               'accessors': self.accessors, 'bufferViews': self.views, 'buffers': [{'byteLength': len(self.data)}]}
        if not skins:
            doc.pop('skins')
        text = json.dumps(doc, separators=(',', ':')).encode()
        text += b' ' * (-len(text) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(self.data)))
            f.write(struct.pack('<I4s', len(text), b'JSON') + text)
            f.write(struct.pack('<I4s', len(self.data), b'BIN\0') + bytes(self.data))
        print(path, sum(self.accessors[p['indices']]['count'] // 3 for m in self.meshes for p in m['primitives']), 'triangles,', (28 + len(text) + len(self.data)) // 1024, 'KB')
