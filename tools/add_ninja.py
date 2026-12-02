# Thêm 2 động tác NinjaOut / NinjaIn vào starly glb (khối xoay/dịch, không khung xương).
# Dùng: python3 add_ninja.py vào.glb ra.glb
import json, math, struct, sys

src, dst = sys.argv[1], sys.argv[2]
b = open(src, 'rb').read()
jlen = struct.unpack('<I', b[12:16])[0]
j = json.loads(b[20:20 + jlen])
bin_off = 20 + jlen + 8
binary = bytearray(b[bin_off:bin_off + j['buffers'][0]['byteLength']])
j['animations'] = [a for a in j['animations'] if a['name'] not in ('NinjaOut', 'NinjaIn')]

def read(i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
    n = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a['type']]; f = {5126: 'f', 5122: 'h', 5120: 'b'}[a['componentType']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride', n * struct.calcsize(f))
    v = list(struct.unpack_from('<' + f * n, binary, off))
    if a.get('normalized'): v = [x / (32767 if f == 'h' else 127) for x in v]
    return v

def write(values, kind):
    while len(binary) % 4: binary.append(0)
    flat = [x for v in values for x in (v if isinstance(v, (list, tuple)) else [v])]
    data = struct.pack('<' + 'f' * len(flat), *flat)
    j['bufferViews'].append({'buffer': 0, 'byteOffset': len(binary), 'byteLength': len(data)})
    binary.extend(data)
    acc = {'bufferView': len(j['bufferViews']) - 1, 'componentType': 5126, 'count': len(values), 'type': kind}
    if kind == 'SCALAR': acc['min'] = [min(values)]; acc['max'] = [max(values)]
    j['accessors'].append(acc)
    return len(j['accessors']) - 1

def quat_y(deg):
    r = math.radians(deg) / 2; return [0, math.sin(r), 0, math.cos(r)]
def quat_xyz(x=0, y=0, z=0):
    # độ, thứ tự X rồi Y rồi Z
    cx, sx = math.cos(math.radians(x) / 2), math.sin(math.radians(x) / 2)
    cy, sy = math.cos(math.radians(y) / 2), math.sin(math.radians(y) / 2)
    cz, sz = math.cos(math.radians(z) / 2), math.sin(math.radians(z) / 2)
    return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz]

ID = [0, 0, 0, 1]
SEAL_L = quat_xyz(-62, 0, -28)   # tay kết ấn trước ngực
SEAL_R = quat_xyz(-62, 0, 28)
TADA_L = [-0.493, 0.503, 0.268, 0.657]  # dang tay (lấy từ Jump)
TADA_R = [-0.493, -0.503, -0.268, 0.657]
DIP = [1.15, 0.78, 1.15]
STRETCH = [0.88, 1.2, 0.88]

clips = {
    'NinjaOut': {  # 0.9 s: nhún, kết ấn, bật lên xoay tít
        ('Landing squash', 'scale'): [(0, [1, 1, 1]), (.22, DIP), (.4, DIP), (.52, STRETCH), (.9, STRETCH)],
        ('Mascot master', 'translation'): [(0, [0, 0, 0]), (.22, [0, -.03, 0]), (.4, [0, -.03, 0]), (.6, [0, .45, 0]), (.9, [0, .9, 0])],
        ('Mascot master', 'rotation'): [(0, ID), (.4, ID), (.5, quat_y(90)), (.6, quat_y(180)), (.7, quat_y(270)), (.8, quat_y(360)), (.9, quat_y(450))],
        ('Shoulder L', 'rotation'): [(0, ID), (.22, SEAL_L), (.5, SEAL_L), (.9, SEAL_L)],
        ('Shoulder R', 'rotation'): [(0, ID), (.22, SEAL_R), (.5, SEAL_R), (.9, SEAL_R)],
        ('Head motion', 'rotation'): [(0, ID), (.22, quat_xyz(8)), (.4, quat_xyz(8)), (.6, quat_xyz(-6)), (.9, ID)],
    },
    'NinjaIn': {  # 0.85 s: xoay đáp xuống, nhún, dang tay "tèn ten"
        ('Mascot master', 'translation'): [(0, [0, .6, 0]), (.28, [0, 0, 0]), (.85, [0, 0, 0])],
        ('Mascot master', 'rotation'): [(0, quat_y(-270)), (.07, quat_y(-180)), (.14, quat_y(-90)), (.21, quat_y(-30)), (.28, ID), (.85, ID)],
        ('Landing squash', 'scale'): [(0, STRETCH), (.24, STRETCH), (.32, DIP), (.48, [.95, 1.07, .95]), (.62, [1.03, .97, 1.03]), (.85, [1, 1, 1])],
        ('Shoulder L', 'rotation'): [(0, SEAL_L), (.32, SEAL_L), (.5, TADA_L), (.7, TADA_L), (.85, ID)],
        ('Shoulder R', 'rotation'): [(0, SEAL_R), (.32, SEAL_R), (.5, TADA_R), (.7, TADA_R), (.85, ID)],
        ('Head motion', 'rotation'): [(0, ID), (.32, quat_xyz(8)), (.5, quat_xyz(-6)), (.85, ID)],
    },
}

node_id = {n['name']: i for i, n in enumerate(j['nodes'])}
base = next(a for a in j['animations'] if a['name'] == 'Idle')  # giữ mặt / mắt như Idle ở khung đầu
for name, tracks in clips.items():
    end = max(k[-1][0] for k in tracks.values())
    anim = {'name': name, 'channels': [], 'samplers': []}
    times_cache = {}
    def add(node, path, keys):
        times = [k[0] for k in keys]; key = tuple(times)
        if key not in times_cache: times_cache[key] = write(times, 'SCALAR')
        out = write([k[1] for k in keys], 'VEC4' if path == 'rotation' else 'VEC3')
        anim['samplers'].append({'input': times_cache[key], 'output': out, 'interpolation': 'LINEAR'})
        anim['channels'].append({'sampler': len(anim['samplers']) - 1, 'target': {'node': node, 'path': path}})
    done = set()
    for (node, path), keys in tracks.items():
        add(node_id[node], path, keys); done.add((node_id[node], path))
    for ch in base['channels']:
        tgt = (ch['target']['node'], ch['target']['path'])
        if tgt in done: continue
        v = read(base['samplers'][ch['sampler']]['output'])
        add(tgt[0], tgt[1], [(0, v), (end, v)]); done.add(tgt)
    j['animations'].append(anim)

while len(binary) % 4: binary.append(0)
j['buffers'][0]['byteLength'] = len(binary)
js = json.dumps(j, separators=(',', ':')).encode()
js += b' ' * ((4 - len(js) % 4) % 4)
out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binary))
out += struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(binary), 0x004E4942) + bytes(binary)
open(dst, 'wb').write(out)
print(dst, len(out), [a['name'] for a in j['animations']][-3:])
