import numpy as np

def compact(P, N, I, UV=None):
    used = np.unique(I)
    remap = -np.ones(len(P), np.int64); remap[used] = np.arange(len(used))
    out = [P[used], N[used], remap[I]]
    if UV is not None: out.append(UV[used])
    return out

def shell(P, N, I, off, tri_keep=None, vert_off=None):
    """Lớp vải: đẩy bề mặt ra ngoài theo pháp tuyến. vert_off: độ dày riêng từng đỉnh."""
    o = off if vert_off is None else vert_off[:, None]
    Q = P + N * o
    J = I if tri_keep is None else I[tri_keep]
    return compact(Q, N.copy(), J)

def cyl_uv(P, I, center, ru=3.0, rv=3.0, axis_y=True):
    """UV hình trụ quanh trục y, có tách đường nối phía sau để vải không bị kéo dãn."""
    u = (np.arctan2(P[:, 0] - center[0], P[:, 2] - center[2]) / (2 * np.pi) + 0.5)
    v = (P[:, 1] - center[1])
    P2, I2 = P, I.copy()
    UV = np.stack([u * ru, v * rv], 1)
    # tam giác vắt qua đường nối (u nhảy ~1): nhân bản đỉnh có u nhỏ thành u+1
    tu = u[I]
    bad = (tu.max(1) - tu.min(1)) > 0.5
    extra = {}
    newP, newUV, src = [], [], []
    for t in np.where(bad)[0]:
        for k in range(3):
            vi = I[t, k]
            if u[vi] < 0.5:
                if vi not in extra:
                    extra[vi] = len(P) + len(src); src.append(vi)
                I2[t, k] = extra[vi]
    if src:
        src = np.array(src)
        P2 = np.vstack([P, P[src]])
        UV = np.vstack([UV, np.stack([(u[src] + 1) * ru, v[src] * rv], 1)])
    return P2, src, I2, UV

def apply_seam(P, N, I, center, ru, rv):
    P2, src, I2, UV = cyl_uv(P, I, center, ru, rv)
    N2 = np.vstack([N, N[src]]) if len(src) else N
    return P2, N2, I2, UV

def lathe(profile, seg=48):
    """profile: list (r, y). Quay quanh trục y. Trả P, N, I, UV (u=góc, v=chỉ số dọc)."""
    prof = np.array(profile, float)
    n = len(prof)
    ang = np.linspace(0, 2 * np.pi, seg + 1)
    P = np.zeros(((seg + 1) * n, 3)); UV = np.zeros(((seg + 1) * n, 2))
    for i, a in enumerate(ang):
        P[i * n:(i + 1) * n] = np.stack([prof[:, 0] * np.sin(a), prof[:, 1], prof[:, 0] * np.cos(a)], 1)
        UV[i * n:(i + 1) * n] = np.stack([np.full(n, i / seg), np.arange(n) / (n - 1)], 1)
    I = []
    for i in range(seg):
        for k in range(n - 1):
            a, b = i * n + k, (i + 1) * n + k
            I += [[a, b, a + 1], [a + 1, b, b + 1]]
    I = np.array(I)
    return P, normals(P, I), I, UV

def normals(P, I):
    N = np.zeros_like(P)
    f = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
    for k in range(3): np.add.at(N, I[:, k], f)
    l = np.linalg.norm(N, axis=1, keepdims=True); l[l == 0] = 1
    return N / l

def tube(path, radius, seg=16, cap=True):
    """Ống tròn chạy theo đường path (n,3); radius số hoặc mảng n."""
    path = np.asarray(path, float); n = len(path)
    r = np.broadcast_to(np.asarray(radius, float), (n,))
    T = np.gradient(path, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    ref = np.array([0, 0, 1.0]) if abs(T[0] @ [0, 0, 1]) < 0.9 else np.array([1.0, 0, 0])
    Nn = np.cross(T[0], ref); Nn /= np.linalg.norm(Nn)
    frames = []
    for i in range(n):
        Nn = Nn - T[i] * (Nn @ T[i]); Nn /= np.linalg.norm(Nn)
        frames.append((Nn, np.cross(T[i], Nn)))
    P, UV = [], []
    for i in range(n):
        a, b = frames[i]
        for j in range(seg + 1):
            t = 2 * np.pi * j / seg
            P.append(path[i] + r[i] * (np.cos(t) * a + np.sin(t) * b)); UV.append((j / seg, i / (n - 1)))
    P = np.array(P); UV = np.array(UV); I = []
    for i in range(n - 1):
        for j in range(seg):
            p, q = i * (seg + 1) + j, (i + 1) * (seg + 1) + j
            I += [[p, q, p + 1], [p + 1, q, q + 1]]
    if cap:
        for end, sgn in ((0, -1), (n - 1, 1)):
            c = len(P); P = np.vstack([P, path[end]]); UV = np.vstack([UV, [0.5, end / (n - 1)]])
            base = end * (seg + 1)
            for j in range(seg):
                I.append([c, base + j, base + j + 1] if sgn > 0 else [c, base + j + 1, base + j])
    I = np.array(I)
    return P, normals(P, I), I, UV

def ellipsoid(center, radii, seg=24, rings=16, squareness=1.0):
    """Ellipsoid / hộp bo tròn (squareness<1 vuông hơn)."""
    P, UV = [], []
    for i in range(rings + 1):
        v = -np.pi / 2 + np.pi * i / rings
        for j in range(seg + 1):
            u = -np.pi + 2 * np.pi * j / seg
            sp = lambda w, e: np.sign(w) * abs(w) ** e
            cv, sv, cu, su = np.cos(v), np.sin(v), np.cos(u), np.sin(u)
            P.append([radii[0] * sp(cv, squareness) * sp(cu, squareness), radii[1] * sp(sv, squareness), radii[2] * sp(cv, squareness) * sp(su, squareness)])
            UV.append((j / seg, i / rings))
    P = np.array(P) + center; I = []
    for i in range(rings):
        for j in range(seg):
            a, b = i * (seg + 1) + j, (i + 1) * (seg + 1) + j
            I += [[a, a + 1, b], [a + 1, b + 1, b]]
    I = np.array(I)
    N = normals(P, I)
    # bảo đảm pháp tuyến hướng ra ngoài
    if ((P - np.asarray(center)) * N).sum() < 0: I = I[:, [0, 2, 1]]; N = -N
    return P, N, I, np.array(UV)

def torus(center, axis, R, r, seg=48, sides=12):
    axis = np.asarray(axis, float); axis /= np.linalg.norm(axis)
    a = np.cross(axis, [0, 0, 1.0] if abs(axis[2]) < 0.9 else [1.0, 0, 0]); a /= np.linalg.norm(a); b = np.cross(axis, a)
    path = [np.asarray(center) + R * (np.cos(t) * a + np.sin(t) * b) for t in np.linspace(0, 2 * np.pi, seg + 1)]
    return tube(np.array(path), r, sides, cap=False)

def transform(P, N, R=None, t=(0, 0, 0)):
    R = np.eye(3) if R is None else np.asarray(R)
    return P @ R.T + t, N @ R.T

def rot(axis, deg):
    axis = np.asarray(axis, float); axis /= np.linalg.norm(axis); a = np.radians(deg)
    K = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
    return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K

def boundary_loops(I):
    """Các vòng biên (cạnh chỉ thuộc 1 tam giác), trả list mảng chỉ số đỉnh theo thứ tự."""
    from collections import defaultdict
    cnt = defaultdict(int)
    for a, b, c in I:
        for e in ((a, b), (b, c), (c, a)):
            cnt[tuple(sorted(e))] += 1
    nxt = defaultdict(list)
    for (a, b), k in cnt.items():
        if k == 1: nxt[a].append(b); nxt[b].append(a)
    seen, loops = set(), []
    for s in list(nxt):
        if s in seen: continue
        loop = [s]; seen.add(s); prev, cur = None, s
        while True:
            cands = [v for v in nxt[cur] if v != prev and v not in seen]
            if not cands: break
            prev, cur = cur, cands[0]; loop.append(cur); seen.add(cur)
        loops.append(np.array(loop))
    return loops

def smooth_loop(pts, k=5, it=3):
    pts = np.asarray(pts, float)
    for _ in range(it):
        acc = np.zeros_like(pts)
        for d in range(-k, k + 1): acc += np.roll(pts, d, axis=0)
        pts = acc / (2 * k + 1)
    return np.vstack([pts, pts[:1]])

def covered_by(P, cover_P, cover_N, margin=0.0):
    """Đỉnh nằm bên trong / sát dưới bề mặt cover (vd găng tay)."""
    out = np.zeros(len(P), bool)
    for s in range(0, len(P), 2000):
        d = ((P[s:s + 2000, None, :] - cover_P[None, :, :]) ** 2).sum(-1)
        j = d.argmin(1)
        out[s:s + 2000] = ((P[s:s + 2000] - cover_P[j]) * cover_N[j]).sum(1) < margin
    return out
