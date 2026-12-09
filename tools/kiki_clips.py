"""Thêm các clip cho Kiki đói vào starly-wardrobe.glb (09/12/2026).
- HungryIdle / HungryUnsure / HungryOops / HungryScratch / HungryLook: thân giống Doze / Unsure / Oops / Scratch / LookAround nhưng mặt nhăn nhó khó chịu (mặt của Concern).
- SitUp: nằm ngửa gập bụng cố ngồi dậy 2 lần, mặt nhăn nhó.
Chạy: python build_kiki.py goc.glb moi.glb"""
import json, struct, math, sys
src, dst = sys.argv[1], sys.argv[2]
b = open(src, 'rb').read()
jl = struct.unpack('<I', b[12:16])[0]
j = json.loads(b[20:20+jl])
binhdr = 20 + jl
bl = struct.unpack('<I', b[binhdr:binhdr+4])[0]
binary = bytearray(b[binhdr+8:binhdr+8+bl])
NEW = {'SitUp', 'HungryIdle', 'HungryUnsure', 'HungryOops', 'HungryScratch', 'HungryLook'}
j['animations'] = [a for a in j['animations'] if a['name'] not in NEW]
anim = {a['name']: a for a in j['animations']}
node = {n['name']: i for i, n in enumerate(j['nodes'])}
BODY = {'Mascot master', 'Landing squash', 'Head motion', 'Shoulder L', 'Shoulder R', 'Tail motion', 'Open textbook', 'Turning page'}

def add_accessor(values, typ, comps, minmax=False):
    global binary
    while len(binary) % 4: binary.append(0)
    off = len(binary)
    for v in values:
        binary += struct.pack('<' + 'f' * comps, *(v if comps > 1 else [v]))
    j['bufferViews'].append({'buffer': 0, 'byteOffset': off, 'byteLength': len(values) * 4 * comps})
    acc = {'bufferView': len(j['bufferViews']) - 1, 'componentType': 5126, 'count': len(values), 'type': typ}
    if minmax: acc['min'] = [min(values)]; acc['max'] = [max(values)]
    j['accessors'].append(acc)
    return len(j['accessors']) - 1

def is_body(c):
    return j['nodes'][c['target']['node']]['name'] in BODY

def merge(name, body_from, face_from, override=None):
    """Thân (các nút BODY) lấy từ body_from, mặt lấy từ face_from; override: {(nút, path): (thời gian, giá trị)}"""
    override = override or {}
    samplers, channels = [], []
    def take(clip, pick):
        for c in anim[clip]['channels']:
            key = (j['nodes'][c['target']['node']]['name'], c['target']['path'])
            if not pick(c) or key in override: continue
            samplers.append(dict(anim[clip]['samplers'][c['sampler']]))
            channels.append({'sampler': len(samplers) - 1, 'target': dict(c['target'])})
    take(body_from, is_body)
    take(face_from, lambda c: not is_body(c))
    for (n, path), (times, values) in override.items():
        ti = add_accessor(times, 'SCALAR', 1, minmax=True)
        out = add_accessor(values, 'VEC4' if path == 'rotation' else 'VEC3', 4 if path == 'rotation' else 3)
        samplers.append({'input': ti, 'output': out, 'interpolation': 'LINEAR'})
        channels.append({'sampler': len(samplers) - 1, 'target': {'node': node[n], 'path': path}})
    j['animations'].append({'name': name, 'samplers': samplers, 'channels': channels})

def qx(deg):
    a = math.radians(deg) / 2
    return [math.sin(a), 0.0, 0.0, math.cos(a)]

FACE = 'Concern'  # mày chau, miệng méo: khó chịu vì đói
merge('HungryIdle', 'Doze', FACE)
merge('HungryUnsure', 'Unsure', FACE)
merge('HungryOops', 'Oops', FACE)
merge('HungryScratch', 'Scratch', FACE)
merge('HungryLook', 'LookAround', FACE)
T   = [0.0, 0.45, 0.62, 0.78, 0.94, 1.10, 1.40, 1.75, 2.20, 2.36, 2.52, 2.68, 2.84, 3.15, 3.60]
HEAD= [0,   38,   44,   39,   45,   40,   0,    0,    42,   48,   43,   49,   44,   0,    0  ]
ARM = [0,  -70,  -78,  -72,  -80,  -74,   -8,   -8,  -74,  -82,  -76,  -84,  -78,  -8,   0  ]
TILT= [0,   10,   13,   10,   14,   11,    0,    0,   12,   15,   12,   16,   13,   0,    0  ]
merge('SitUp', 'Determined', FACE, {
    ('Head motion', 'rotation'): (T, [qx(d) for d in HEAD]),
    ('Shoulder L', 'rotation'): (T, [qx(d) for d in ARM]),
    ('Shoulder R', 'rotation'): (T, [qx(d) for d in ARM]),
    ('Mascot master', 'rotation'): (T, [qx(d) for d in TILT]),
})
while len(binary) % 4: binary.append(0)
j['buffers'][0]['byteLength'] = len(binary)
js = json.dumps(j, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binary))
out += struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(binary), 0x004E4942) + binary
open(dst, 'wb').write(out)
print('ok', len(out), [a['name'] for a in j['animations']][-4:])
