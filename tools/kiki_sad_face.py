"""Khuôn mặt buồn CỐ ĐỊNH cho các clip đói (12/12/2026): từ khung đầu tới khung cuối, không còn lóe nụ cười
khi đổi clip. Miệng: nụ cười lật ngược (mếu). Lông mày: nhíu buồn. Chạy: python sad_face.py in.glb out.glb"""
import json, struct, sys

SAD_CLIPS = ("HungryIdle", "HungryUnsure", "HungryOops", "HungryScratch", "HungryLook", "SitUp")
SMILE = {"rotation": (0.0, 0.0, 1.0, 0.0), "scale": (0.78, 0.7, 0.78)}
SMILE_DY = float(sys.argv[3]) if len(sys.argv) > 3 else -0.03

def load(path):
    b = open(path, "rb").read()
    jl = struct.unpack("<I", b[12:16])[0]
    g = json.loads(b[20:20 + jl])
    off = 20 + jl
    bl = struct.unpack("<I", b[off:off + 4])[0]
    return g, bytearray(b[off + 8:off + 8 + bl])

def save(path, g, binb):
    while len(binb) % 4: binb.append(0)
    g["buffers"][0]["byteLength"] = len(binb)
    js = json.dumps(g, separators=(",", ":")).encode()
    while len(js) % 4: js += b" "
    total = 12 + 8 + len(js) + 8 + len(binb)
    out = struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(js), 0x4E4F534A) + js
    out += struct.pack("<II", len(binb), 0x004E4942) + bytes(binb)
    open(path, "wb").write(out)

CT = {5126: ("f", 4), 5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2)}
NC = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}
NORM = {5120: 127, 5122: 32767, 5121: 255, 5123: 65535}

def read(g, binb, i):
    a = g["accessors"][i]; bv = g["bufferViews"][a["bufferView"]]; t, s = CT[a["componentType"]]; n = NC[a["type"]]
    st = bv.get("byteStride", s * n); o = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    rows = [list(struct.unpack_from("<" + t * n, binb, o + k * st)) for k in range(a["count"])]
    if a.get("normalized"): rows = [[x / NORM[a["componentType"]] for x in r] for r in rows]
    return rows

def add(g, binb, rows, typ):
    while len(binb) % 4: binb.append(0)
    off = len(binb)
    for r in rows: binb += struct.pack("<" + "f" * len(r), *r)
    g["bufferViews"].append({"buffer": 0, "byteOffset": off, "byteLength": len(binb) - off})
    g["accessors"].append({"bufferView": len(g["bufferViews"]) - 1, "componentType": 5126, "count": len(rows), "type": typ})
    return len(g["accessors"]) - 1

def main(src, dst):
    g, binb = load(src)
    names = [n.get("name", "") for n in g["nodes"]]
    base = {n: {k: g["nodes"][names.index(n)].get(k) for k in ("translation", "rotation", "scale")} for n in ("Smile",)}
    for an in g["animations"]:
        if an["name"] not in SAD_CLIPS: continue
        for c in an["channels"]:
            node = names[c["target"]["node"]]; path = c["target"]["path"]
            if node not in ("Smile", "BrowL", "BrowR"): continue
            s = an["samplers"][c["sampler"]]
            rows = read(g, binb, s["output"])
            if node == "Smile":
                if path == "translation":
                    t = base["Smile"]["translation"]; val = [t[0], t[1] + SMILE_DY, t[2]]
                else:
                    val = list(SMILE[path])
            else:  # lông mày: lấy khung lệch nhiều nhất (nhíu nhất) giữ suốt clip
                val = max(rows, key=lambda r: sum(abs(a - b) for a, b in zip(r, rows[0])))
            s["output"] = add(g, binb, [val] * len(rows), g["accessors"][s["output"]]["type"])
    save(dst, g, binb)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
