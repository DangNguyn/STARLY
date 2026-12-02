# Thêm động tác NinjaOut / NinjaIn / LeapAway vào starly glb (khối xoay/dịch, không khung xương).
# Dùng: python3 add_ninja.py vào.glb ra.glb
import json, math, struct, sys

src, dst = sys.argv[1], sys.argv[2]
b = open(src, 'rb').read()
jlen = struct.unpack('<I', b[12:16])[0]
j = json.loads(b[20:20 + jlen])
bin_off = 20 + jlen + 8
binary = bytearray(b[bin_off:bin_off + j['buffers'][0]['byteLength']])
j['animations'] = [a for a in j['animations'] if a['name'] not in ('NinjaOut', 'NinjaIn', 'LeapAway')]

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
def qmul(a, b):  # a rồi b (xoay b trong hệ của a)
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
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
    'LeapAway': {  # 1.6 s (màn chào sau đăng nhập): quay lưng, ngoái lại, nhún lấy đà, bật lên (0,8 s), bay tới logo (0,8 s).
        # Đường bay parabol + độ nghiêng theo hướng bay do trang tính; clip lo dáng người trong lúc bay.
        ('Mascot master', 'rotation'): [(0, ID), (.12, quat_y(60)), (.24, quat_y(120)), (.36, quat_y(180)), (.84, quat_y(180)),
                                        (1.1, qmul(quat_y(180), quat_xyz(18))), (1.35, qmul(quat_y(180), quat_xyz(24))), (1.6, qmul(quat_y(180), quat_xyz(30)))],
        ('Mascot master', 'translation'): [(0, [0, 0, 0]), (.18, [0, .08, 0]), (.36, [0, 0, 0]), (.62, [0, -.06, 0]), (.76, [0, -.06, 0]),
                                           (.84, [0, .04, 0]), (1.6, [0, .04, 0])],
        # nén khi nhún, giãn dài lúc bật, co tròn ở đỉnh, giãn ra khi lao xuống
        ('Landing squash', 'scale'): [(0, [1, 1, 1]), (.3, [1.05, .96, 1.05]), (.4, [1, 1, 1]), (.62, DIP), (.76, DIP),
                                      (.84, STRETCH), (1.0, [.94, 1.08, .94]), (1.18, [1.05, .95, 1.05]), (1.38, [.95, 1.06, .95]), (1.6, [.92, 1.1, .92])],
        # ngoái nhìn người học → ngẩng lên lúc bật → nhìn thẳng → cúi nhìn logo khi lao xuống
        ('Head motion', 'rotation'): [(0, ID), (.36, ID), (.46, quat_xyz(0, 75, -6)), (.6, quat_xyz(0, 75, -6)), (.72, quat_xyz(10)),
                                      (.86, quat_xyz(-16)), (1.1, quat_xyz(-4)), (1.35, quat_xyz(12)), (1.6, quat_xyz(16))],
        # vung tay ra sau lấy đà → giơ thẳng lên khi bật → vươn ra trước kiểu siêu nhân, đập nhẹ giữ thăng bằng
        ('Shoulder L', 'rotation'): [(0, ID), (.46, quat_xyz(0, 0, -50)), (.6, quat_xyz(0, 0, -50)), (.76, quat_xyz(40)),
                                     (.88, quat_xyz(-160, 0, -12)), (1.04, quat_xyz(-160, 0, -16)), (1.22, quat_xyz(-118, 0, -24)),
                                     (1.36, quat_xyz(-104, 0, -34)), (1.48, quat_xyz(-118, 0, -22)), (1.6, quat_xyz(-125, 0, -16))],
        ('Shoulder R', 'rotation'): [(0, ID), (.46, quat_xyz(0, 0, 50)), (.6, quat_xyz(0, 0, 50)), (.76, quat_xyz(40)),
                                     (.88, quat_xyz(-160, 0, 12)), (1.04, quat_xyz(-160, 0, 16)), (1.22, quat_xyz(-118, 0, 24)),
                                     (1.36, quat_xyz(-104, 0, 34)), (1.48, quat_xyz(-118, 0, 22)), (1.6, quat_xyz(-125, 0, 16))],
    },
}

# Làm mượt như khoá "Auto Clamped" của Blender: nội suy Hermite, tiếp tuyến tự động đi xuyên các khoá giữa,
# bằng 0 ở điểm đổi chiều / đứng yên (không vọt quá). Lấy mẫu 60 khung/giây.
# Chỉ dùng cho clip mới; NinjaOut/NinjaIn giữ nguyên như đã duyệt.
SMOOTH = {'LeapAway'}
def ease_keys(keys, is_quat, fps=60):
    ts = [k[0] for k in keys]; vs = [list(k[1]) for k in keys]
    if is_quat:  # cùng bán cầu để nội suy không quay vòng dài
        for i in range(1, len(vs)):
            if sum(a * b for a, b in zip(vs[i - 1], vs[i])) < 0: vs[i] = [-x for x in vs[i]]
    n = len(vs)
    def tangent(i, c):
        if i == 0 or i == n - 1: return 0.0
        a, b, d = vs[i - 1][c], vs[i][c], vs[i + 1][c]
        if (b - a) * (d - b) <= 0: return 0.0  # cực trị hoặc đứng yên: kẹp
        m = (d - a) / (ts[i + 1] - ts[i - 1])
        lim = 3 * min(abs(b - a) / (ts[i] - ts[i - 1]), abs(d - b) / (ts[i + 1] - ts[i]))
        return max(-lim, min(lim, m))  # giới hạn để không vọt quá khoá
    out = []
    for i in range(n - 1):
        t0, t1 = ts[i], ts[i + 1]; dt = t1 - t0
        steps = max(1, round(dt * fps))
        m0 = [tangent(i, c) for c in range(len(vs[i]))]; m1 = [tangent(i + 1, c) for c in range(len(vs[i]))]
        for k in range(steps):
            u = k / steps; u2, u3 = u * u, u * u * u
            h00, h10, h01, h11 = 2 * u3 - 3 * u2 + 1, u3 - 2 * u2 + u, -2 * u3 + 3 * u2, u3 - u2
            v = [h00 * p0 + h10 * dt * a + h01 * p1 + h11 * dt * b for p0, p1, a, b in zip(vs[i], vs[i + 1], m0, m1)]
            if is_quat:
                q = math.sqrt(sum(x * x for x in v)); v = [x / q for x in v]
            out.append((round(t0 + dt * u, 5), v))
    out.append((ts[-1], vs[-1]))
    return out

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
        if name in SMOOTH: keys = ease_keys(keys, path == 'rotation')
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
