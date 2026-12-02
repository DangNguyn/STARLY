"""Thêm 3 bộ đồ (pajama, grad, aodai) vào starly-wardrobe.glb.
Chạy (cần numpy, Pillow), từ thư mục tools/outfits:
    python build.py ../../frontend/public/mascot/starly-wardrobe.glb out.glb
File vào phải là bản CHƯA có đồ bộ (script tự dừng nếu đã có).
Mỗi bộ 4 nút: Wear.outfit.<id> (thân, theo Landing squash), Wear.outfitHead.<id> (đầu),
Wear.outfitL.<id> (tay trái + đồ cầm), Wear.outfitR.<id> (tay phải). Toạ độ lưới = toạ độ gốc của mô hình."""
import sys, numpy as np
sys.path.insert(0, '.')
from glb import GLB
from geo import *
import textures as tx

g = GLB(sys.argv[1] if len(sys.argv) > 1 else 'base.glb')
OUT = sys.argv[2] if len(sys.argv) > 2 else 'out.glb'
if any(n['name'].startswith('Wear.outfit') for n in g.j['nodes']):
    sys.exit('File đã có đồ bộ: hãy chạy từ bản glb gốc chưa có đồ bộ.')

body = g.prims(g.j['nodes'][g.node_index('Body | integrated legs')]['mesh'])[0]
armL = g.prims(g.j['nodes'][g.node_index('Arm.L')]['mesh'])[0]
armR = g.prims(g.j['nodes'][g.node_index('Arm.R')]['mesh'])[0]
def wear_mesh(name): return g.j['nodes'][g.node_index(name)]['extras']['wearMesh']
SH_L = np.array([0.321, 0.818, 0.024]); SH_R = np.array([-0.321, 0.818, 0.024])
gloveL = g.prims(wear_mesh('Wear.gloveL.white'))[0][0]; gloveR = g.prims(wear_mesh('Wear.gloveR.white'))[0][0]
HAND_L, HAND_R = gloveL.mean(0), gloveR.mean(0)
HEAD_C, HEAD_R = np.array([0, 1.421, 0]), np.array([0.614, 0.579, 0.516])

def tex(im): return g.add_image(tx.png(im))
def mat(name, rgb, rough=0.75, t=None, metal=0.0):
    c = [x / 255 for x in rgb]
    # glTF baseColorFactor là tuyến tính: đổi từ sRGB
    lin = [((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c]
    return g.add_material('Outfit ' + name, lin if t is None else [1, 1, 1], rough, t, True, metal)

# ---------- hàm dựng chung ----------
BP, BN, BI = body[0], body[1], body[2]

def body_part(off, ymin=-1, ymax=9, extra=None, xabs_min=None):
    """Lớp vải theo thân. extra(P)->độ dày cộng thêm từng đỉnh."""
    ty = BP[:, 1][BI]
    keep = (ty.min(1) >= ymin) & (ty.max(1) <= ymax)
    vo = np.full(len(BP), float(off))
    if extra is not None: vo = vo + extra(BP)
    return shell(BP, BN, BI, off, keep, vo)

def arm_part(arm, origin, hand, off, tmax, flare=None):
    P, N, I = arm[0], arm[1], arm[2]
    ax = (hand - origin) / np.linalg.norm(hand - origin)
    t = (P - origin) @ ax
    keep = t[I].max(1) <= tmax
    vo = np.full(len(P), float(off))
    if flare is not None: vo = vo + flare(t)
    return shell(P, N, I, off, keep, vo), ax

def contour_ring(P, origin, axis, t0, width=0.012, bins=40, push=0.0):
    """Đường viền quanh phần vải tại vị trí t0 dọc trục (để làm viền/cổ tay/gấu)."""
    axis = axis / np.linalg.norm(axis)
    t = (P - origin) @ axis
    sel = P[np.abs(t - t0) < width]
    a = np.cross(axis, [0, 0, 1.0] if abs(axis[2]) < 0.9 else [1.0, 0, 0]); a /= np.linalg.norm(a); b = np.cross(axis, a)
    c = origin + axis * t0
    rel = sel - c
    ang = np.arctan2(rel @ b, rel @ a); rad = np.linalg.norm(rel - np.outer(rel @ axis, axis), axis=1)
    path = []
    for k in range(bins):
        lo = -np.pi + 2 * np.pi * k / bins
        m = (ang >= lo) & (ang < lo + 2 * np.pi / bins)
        r = rad[m].max() if m.any() else np.nan
        path.append(r)
    path = np.array(path)
    ok = ~np.isnan(path)
    path = np.interp(np.arange(bins), np.where(ok)[0], path[ok], period=bins)
    th = -np.pi + 2 * np.pi * (np.arange(bins) + 0.5) / bins
    pts = [c + (r + push) * (np.cos(q) * a + np.sin(q) * b) for r, q in zip(path, th)]
    pts.append(pts[0])
    return np.array(pts)

def front_z(x, y, P=None, push=0.0):
    P = BP if P is None else P
    m = (np.abs(P[:, 0] - x) < 0.02) & (np.abs(P[:, 1] - y) < 0.02)
    return P[m, 2].max() + push

def part(P, N, I, material, uv=None):
    return (P, N, I, material, uv)

def merge(parts):
    return parts

def add_outfit(oid, body_parts, head_parts, l_parts, r_parts):
    for slot, parent, tr, parts in (
        ('outfit', 'Landing squash', None, body_parts),
        ('outfitHead', 'Head motion', [0, -0.91, 0], head_parts),
        ('outfitL', 'Shoulder L', [-0.321, -0.818, -0.024], l_parts),
        ('outfitR', 'Shoulder R', [0.321, -0.818, -0.024], r_parts),
    ):
        if not parts: continue
        mesh = g.add_mesh(f'Outfit {slot} {oid}', [p for p in parts if p[0] is not None])
        for p in parts:
            if p[0] is None:  # dùng lại nguyên prim có sẵn (vd mũ tốt nghiệp)
                g.j['meshes'][mesh]['primitives'].append(p[1])
        g.add_wear(f'Wear.{slot}.{oid}', parent, mesh, tr)

def reuse(wear_name, material_map=None, uv=None):
    """Lấy lại prim của món có sẵn, đổi vật liệu nếu cần."""
    out = []
    for p in g.j['meshes'][wear_mesh(wear_name)]['primitives']:
        q = {'attributes': {k: v for k, v in p['attributes'].items() if k in ('POSITION', 'NORMAL')}, 'indices': p['indices'], 'material': p['material']}
        if material_map and p['material'] in material_map:
            m = material_map[p['material']]
            if isinstance(m, tuple):  # (material, uv_fn): cần UV mới
                mm, fn = m
                P = g.acc(p['attributes']['POSITION']).astype(float)
                q['attributes']['TEXCOORD_0'] = g.add_acc(fn(P), 'uv'); q['material'] = mm
            else:
                q['material'] = m
        out.append((None, q))
    return out

MATS = {m['name']: i for i, m in enumerate(g.j['materials'])}

# ====================================================================
# 1) ĐỒ NGỦ CHUỐI (cyan nhạt)
# ====================================================================
banana_t = tex(tx.banana_fabric())
m_pj = mat('pajama banana', (255, 255, 255), 0.85, banana_t)
m_pj_white = mat('pajama piping', (240, 252, 252), 0.8)
m_pj_btn = mat('pajama button', (255, 250, 236), 0.35)

def fabric(P, N, I, m, center=(0, 0, 0), ru=3.0, rv=3.0):
    P2, N2, I2, UV = apply_seam(P, N, I, np.asarray(center, float), ru, rv)
    return part(P2, N2, I2, m, UV)

# áo + quần chung một lớp: áo dày hơn, quần mỏng hơn, chuyển dần ở hông
pj_off = lambda P: np.interp(P[:, 1], [0.30, 0.38], [0.017 - 0.028, 0.0])
whole = body_part(0.028, ymin=0.10, extra=pj_off)
shirt = body_part(0.028, ymin=0.30)
pants = body_part(0.017, ymin=0.10, ymax=0.40)
pj_body = [fabric(*whole, m_pj, ru=3, rv=3.2)]
# viền gấu áo + gấu quần
for y0, P_, push in ((0.315, shirt[0], 0.004), (0.12, pants[0], 0.004)):
    ring = contour_ring(P_, np.array([0, 0, 0.0]), np.array([0, 1.0, 0]), y0, 0.012, 48, push)
    pj_body.append(part(*tube(ring, 0.014, 10, cap=False)[:3], m_pj_white))
# hàng cúc giữa bụng
for y in (0.44, 0.57, 0.70):
    z = front_z(0, y, shirt[0])
    P, N, I, _ = ellipsoid([0, y, z + 0.004], [0.028, 0.028, 0.012], 16, 10)
    pj_body.append(part(P, N, I, m_pj_btn))
# dép lê: dùng dáng giày có sẵn, đổi màu thành dép bông
m_slipper = mat('slipper', (96, 196, 206), 0.95)
pj_body += reuse('Wear.shoes.plain', {MATS['Wardrobe navy']: m_slipper, MATS['Wardrobe cream']: m_pj_white})

# nón ngủ: dáng mũ Noel, vải chuối + viền/quả bông trắng
pj_head = reuse('Wear.hat.santa', {MATS['Wardrobe red']: (m_pj, lambda P: np.stack([np.arctan2(P[:, 0], P[:, 2]) / np.pi * 1.5, P[:, 1] * 2.5], 1)), MATS['Wardrobe cream']: m_pj_white})

# tay áo: phủ phần tay không nằm trong găng, viền theo mép cắt
gloveL_PN = g.prims(wear_mesh('Wear.gloveL.white'))[0]; gloveR_PN = g.prims(wear_mesh('Wear.gloveR.white'))[0]
def sleeves(arm, glove, m, off, cuff_mat, ru=2, rv=3, origin=(0, 0, 0), cuff_r=0.011, extra=None, shrink=0.006):
    P, N, I = arm[0], arm[1], arm[2]
    inside = covered_by(P, glove[0], glove[1], shrink)
    keep = ~inside[I].any(1)
    vo = np.full(len(P), float(off)) + (extra(P) if extra else 0)
    Q, NQ, J = shell(P, N, I, off, keep, vo)
    out = [fabric(Q, NQ, J, m, origin, ru, rv) if m is not None else None]
    loops = sorted(boundary_loops(J), key=len)
    if cuff_mat is not None and loops:
        ring = smooth_loop(Q[loops[-1]] + NQ[loops[-1]] * 0.002, 3, 3)
        out.append(part(*tube(ring, cuff_r, 10, cap=False)[:3], cuff_mat))
    return [o for o in out if o is not None]

pjL = sleeves(armL, gloveL_PN, m_pj, 0.015, m_pj_white, origin=SH_L)
pjR = sleeves(armR, gloveR_PN, m_pj, 0.015, m_pj_white, origin=SH_R)
# gối nằm: gối bo tròn, tay trái nắm mép gối
R_p = rot([0, 0, 1], -22) @ rot([1, 0, 0], 8)
P, N, I, UV = ellipsoid([0, 0, 0], [0.17, 0.11, 0.075], 32, 20, squareness=0.62)
P, N = transform(P, N, R_p, np.array([0.40, 0.50, 0.41]))
m_pillow = mat('pillow', (255, 255, 255), 0.9, banana_t)
pjL.append(part(P, N, I, m_pillow, UV * np.array([2.0, 1.2])))
seam = contour_ring(P, P.mean(0), R_p @ np.array([0, 0, 1.0]), 0, 0.012, 48, 0.0)
pjL.append(part(*tube(smooth_loop(seam[:-1], 1, 2), 0.009, 8, cap=False)[:3], m_pj_white))

add_outfit('pajama', pj_body, pj_head, pjL, pjR)

BODY_NRM = g.j['meshes'][g.j['nodes'][g.node_index('Body | integrated legs')]['mesh']]['primitives'][0]['attributes']['NORMAL']
pos_cache = {}
def body_layer(off_fn, key, ymin=-1, ymax=9, mask=None):
    """Lớp vải trơn theo thân: dùng lại pháp tuyến gốc (nhẹ file), chỉ thêm vị trí mới."""
    if key not in pos_cache:
        pos_cache[key] = g.add_acc(off_fn(BP, BN), 'pos')
    ty = BP[:, 1][BI]
    keep = (ty.min(1) >= ymin) & (ty.max(1) <= ymax)
    if mask is not None: keep &= mask
    return pos_cache[key], BODY_NRM, BI[keep]

def surf_z(Q, x, y, front=True, r=0.025):
    x = np.atleast_1d(x); y = np.atleast_1d(y); out = np.empty(len(x))
    side = Q[Q[:, 2] > 0] if front else Q[Q[:, 2] < 0]
    for i, (a, b) in enumerate(zip(x, y)):
        m = (np.abs(side[:, 0] - a) < r) & (np.abs(side[:, 1] - b) < r)
        out[i] = (side[m, 2].max() if front else side[m, 2].min()) if m.any() else np.nan
    return out

def grid_mesh(X, Y, Z):
    """Lưới (rows, cols) → P, N, I, UV (u theo cột, v theo hàng)."""
    rows, cols = X.shape
    P = np.stack([X, Y, Z], -1).reshape(-1, 3)
    UV = np.stack(np.meshgrid(np.linspace(0, 1, cols), np.linspace(0, 1, rows)), -1).reshape(-1, 2)
    I = []
    for r in range(rows - 1):
        for c in range(cols - 1):
            a = r * cols + c; b = a + cols
            I += [[a, b, a + 1], [a + 1, b, b + 1]]
    I = np.array(I); N = normals(P, I)
    if N[:, 2].mean() < 0 and Z.mean() > 0: I = I[:, [0, 2, 1]]; N = -N
    if N[:, 2].mean() > 0 and Z.mean() < 0: I = I[:, [0, 2, 1]]; N = -N
    return P, N, I, UV

# ====================================================================
# 2) TỐT NGHIỆP: áo choàng xanh navy, dải STARLY, mũ, giày đen, cuộn bằng
# ====================================================================
m_gown = mat('gown navy', (24, 34, 82), 0.55)
m_gown_dark = mat('gown cuff', (16, 22, 56), 0.6)
m_gold = mat('gown gold cord', (242, 190, 40), 0.35, metal=0.2)
m_zip = mat('gown zip', (220, 226, 240), 0.5)
t_st1 = tex(tx.stole('STARLY')); t_st2 = tex(tx.stole(None))
m_st1 = mat('stole STARLY', (255, 255, 255), 0.6, t_st1); m_st2 = mat('stole pattern', (255, 255, 255), 0.6, t_st2)

def gown_off(P, N):
    flare = np.clip(0.58 - P[:, 1], 0, None) * 0.30
    rad = P.copy(); rad[:, 1] = 0; l = np.linalg.norm(rad, axis=1, keepdims=True); l[l == 0] = 1
    return P + N * 0.03 + rad / l * flare[:, None] + np.array([0, -1.0, 0]) * (flare[:, None] * 0.25)
gown_P = gown_off(BP, BN)
gr_body = [part(*body_layer(gown_off, 'gown', ymin=0.16), m_gown)]
hem = contour_ring(gown_P[BP[:, 1] >= 0.16], np.zeros(3), np.array([0, 1.0, 0]), gown_off(np.array([[0, 0.17, 0]]), np.zeros((1, 3)))[0, 1] + 0.005, 0.015, 64, 0.0)
gr_body.append(part(*tube(smooth_loop(hem[:-1], 2, 2), 0.012, 10, cap=False)[:3], m_gown_dark))
# đường khoá kéo giữa
ys = np.linspace(0.93, 0.14, 40)
zs = surf_z(gown_P, np.zeros(len(ys)), ys) + 0.003
ok = ~np.isnan(zs)
gr_body.append(part(*tube(np.stack([np.zeros(ok.sum()), ys[ok], zs[ok]], 1), 0.005, 6)[:3], m_zip))
# hai dải băng
def stole_strip(sign, m):
    rows, cols = 48, 7
    s = np.linspace(0, 1, rows)
    cy = 0.98 - 0.66 * s
    cx = sign * (0.09 + 0.06 * s)
    X = np.empty((rows, cols)); Y = np.empty((rows, cols)); Z = np.empty((rows, cols))
    for c, w in enumerate(np.linspace(-0.05, 0.05, cols)):
        X[:, c] = cx + w * (1 if sign > 0 else -1) * -1
        Y[:, c] = cy
        Z[:, c] = surf_z(gown_P, X[:, c], cy) + 0.009
    # nhấc hàng thiếu dữ liệu (dưới cằm) bằng hàng kế bên
    for c in range(cols):
        col = Z[:, c]; bad = np.isnan(col)
        if bad.any(): col[bad] = np.interp(np.where(bad)[0], np.where(~bad)[0], col[~bad])
    # mép dưới vát nhọn như dải băng thật
    Y[-1, :] = Y[-1, :] - np.abs(np.linspace(-1, 1, cols)) * -0.03
    P, N, I, UV = grid_mesh(X, Y, Z)
    UV[:, 0] = 1 - UV[:, 0]
    return part(P, N, I, m, UV), X, Y, Z
st_a, Xa, Ya, Za = stole_strip(-1, m_st1)   # bên phải của Starly (trái màn hình): chữ STARLY
st_b, Xb, Yb, Zb = stole_strip(1, m_st2)
gr_body += [st_a, st_b]
# dây vàng chạy dọc mép ngoài dải băng (như ảnh mẫu)
for X, Y, Z in ((Xa, Ya, Za), (Xb, Yb, Zb)):
    edge = np.stack([X[:30, -1 if X[0, -1] * X[0, 0] > 0 and abs(X[0, -1]) > abs(X[0, 0]) else 0], Y[:30, 0], Z[:30, 0] + 0.004], 1)
    outer = np.argmax(np.abs(X[0]))
    edge = np.stack([X[:30, outer] + np.sign(X[0, outer]) * 0.012, Y[:30, outer], Z[:30, outer]], 1)
    edge[:, 2] = surf_z(gown_P, edge[:, 0], edge[:, 1]) + 0.012
    edge = edge[~np.isnan(edge[:, 2])]
    gr_body.append(part(*tube(edge, 0.011, 8)[:3], m_gold))
m_black = mat('dress shoe', (18, 18, 22), 0.25); m_sole = mat('shoe sole', (60, 60, 66), 0.6)
gr_body += reuse('Wear.shoes.plain', {MATS['Wardrobe navy']: m_black, MATS['Wardrobe cream']: m_sole})
gr_head = reuse('Wear.hat.grad')

def bell(origin, hand):
    ax = (hand - origin) / np.linalg.norm(hand - origin)
    return lambda P: np.clip((P - origin) @ ax - 0.05, 0, None) * 0.18
grL = sleeves(armL, gloveL_PN, m_gown, 0.018, m_gown_dark, origin=SH_L, cuff_r=0.014)
grR = sleeves(armR, gloveR_PN, m_gown, 0.018, m_gown_dark, origin=SH_R, cuff_r=0.014)
# cuộn bằng tốt nghiệp, 1 tay (tay trái của Starly)
m_paper = mat('diploma paper', (250, 246, 236), 0.7); m_ribbon = mat('diploma ribbon', (196, 24, 40), 0.45)
ax = np.array([0.42, 0.86, 0.30]); ax /= np.linalg.norm(ax)
c0 = HAND_L + np.array([0.015, 0.02, 0.10])
path = np.array([c0 + ax * t for t in np.linspace(-0.2, 0.2, 12)])
grL.append(part(*tube(path, 0.04, 20)[:3], m_paper))
for end in (-0.2, 0.2):  # mép giấy cuộn: vòng xoắn nhỏ ở hai đầu
    grL.append(part(*torus(c0 + ax * end, ax, 0.022, 0.005, 24, 8)[:3], mat('diploma edge', (226, 218, 200), 0.7) if end < 0 else g.j['materials'].__len__() - 1))
grL.append(part(*torus(c0 + ax * 0.0, ax, 0.038, 0.009, 32, 10)[:3], m_ribbon))
side = np.cross(ax, [0, 0, 1.0]); side /= np.linalg.norm(side); front = np.cross(side, ax)
knot = c0 + front * 0.042
for sgn in (-1, 1):  # nơ: 2 quai + 2 đuôi
    loop_c = knot + side * 0.03 * sgn
    grL.append(part(*torus(loop_c, front * 0.3 + ax * 0.95, 0.026, 0.007, 24, 8)[:3], m_ribbon))
    tail = np.array([knot + (side * 0.012 * sgn + ax * -0.02 * sgn - ax * 0.0) * k for k in range(4)]) + np.array([[0, 0, 0]]) - np.outer(np.arange(4), ax * 0.018)
    grL.append(part(*tube(tail, 0.0065, 6)[:3], m_ribbon))
grL.append(part(*ellipsoid(knot, [0.014, 0.014, 0.012], 12, 8)[:3], m_ribbon))
add_outfit('grad', gr_body, gr_head, grL, grR)

# ====================================================================
# 3) ÁO DÀI ĐỎ + NÓN LÁ
# ====================================================================
m_silk = mat('aodai silk red', (200, 22, 40), 0.38)
m_silk_trim = mat('aodai gold', (236, 180, 52), 0.32, metal=0.25)
m_pants_w = mat('aodai white pants', (250, 248, 244), 0.55)
def top_off(P, N): return P + N * 0.024
def pants_off(P, N):
    flare = np.clip(0.40 - P[:, 1], 0, None) * 0.22
    rad = P.copy(); rad[:, 1] = 0; l = np.linalg.norm(rad, axis=1, keepdims=True); l[l == 0] = 1
    return P + N * 0.016 + rad / l * flare[:, None]
def aodai_off(P, N):  # một lớp vị trí cho cả áo (trên) và quần (dưới)
    w = np.clip((P[:, 1] - 0.40) / 0.04, 0, 1)[:, None]
    return top_off(P, N) * w + pants_off(P, N) * (1 - w)
ad_body = [part(*body_layer(aodai_off, 'aodai', ymin=0.40), m_silk)]
ad_body.append(part(*body_layer(aodai_off, 'aodai', ymin=0.10, ymax=0.44), m_pants_w))
TOP_P = top_off(BP, BN)
# hai vạt dài trước / sau, rủ thẳng từ chỗ bụng tròn nhất xuống gần mắt cá
def panel(front=True):
    rows, cols = 36, 15
    ys = np.linspace(0.50, 0.02, rows)
    X = np.empty((rows, cols)); Y = np.repeat(ys[:, None], cols, 1); Z = np.empty((rows, cols))
    for r, y in enumerate(ys):
        w = 0.25 - 0.03 * (0.50 - y)  # vạt hơi thon dần
        X[r] = np.linspace(-w, w, cols)
    Zs = np.empty((rows, cols))
    for c in range(cols):
        z = surf_z(TOP_P if True else BP, X[:, c], Y[:, c], front)
        # dưới vùng có thân: dùng z của hàng trên (vạt rủ thẳng)
        for r in range(rows):
            if np.isnan(z[r]): z[r] = z[r - 1] if r else (0.3 if front else -0.3)
        z = np.maximum.accumulate(z) if front else np.minimum.accumulate(z)
        Zs[:, c] = z + (0.012 if front else -0.012)
    # mép dưới hơi cong ra như vải bay
    Zs[-6:] += (np.linspace(0, 0.03, 6)[:, None]) * (1 if front else -1)
    return grid_mesh(X, Y, Zs), (X, Y, Zs)
for front in (True, False):
    (P, N, I, UV), (X, Y, Z) = panel(front)
    ad_body.append(part(P, N, I, m_silk))
    border = np.vstack([np.stack([X[:, 0], Y[:, 0], Z[:, 0]], 1), np.stack([X[-1], Y[-1], Z[-1]], 1), np.stack([X[::-1, -1], Y[::-1, -1], Z[::-1, -1]], 1)])
    ad_body.append(part(*tube(border, 0.008, 8)[:3], m_silk_trim))
# hàng cúc vàng chéo từ cổ sang nách phải (bên -x của Starly)
for k, (x, y) in enumerate([(-0.04, 0.90), (-0.12, 0.86), (-0.20, 0.82), (-0.27, 0.77)]):
    z = surf_z(TOP_P, [x], [y])[0]
    if not np.isnan(z):
        ad_body.append(part(*ellipsoid([x, y, z + 0.004], [0.016, 0.016, 0.009], 12, 8)[:3], m_silk_trim))
# hoa văn vàng nhỏ trên vạt trước
for (x, y) in [(0.0, 0.27)] + [(0.055 * np.sin(a), 0.27 + 0.055 * np.cos(a)) for a in np.linspace(0, 2 * np.pi, 7)[:-1]]:
    z = np.nanmax(surf_z(TOP_P, [x], [0.5])) + 0.016
    ad_body.append(part(*ellipsoid([x, y, z + 0.004], [0.022, 0.022, 0.006], 14, 8, 0.8)[:3], m_silk_trim))
m_guoc = mat('aodai shoe', (176, 18, 36), 0.4)
ad_body += reuse('Wear.shoes.plain', {MATS['Wardrobe navy']: m_guoc, MATS['Wardrobe cream']: m_silk_trim})

adL = sleeves(armL, gloveL_PN, m_silk, 0.015, m_silk_trim, origin=SH_L, cuff_r=0.009)
adR = sleeves(armR, gloveR_PN, m_silk, 0.015, m_silk_trim, origin=SH_R, cuff_r=0.009)

# nón lá: hình nón quay, vòng nan + quai đeo
m_straw = mat('non la straw', (255, 255, 255), 0.85, tex(tx.straw()))
m_straw_rim = mat('non la rim', (205, 170, 108), 0.8)
APEX, RIM_R, RIM_Y = 2.33, 0.80, 1.79
prof = [(0.001, APEX)] + [(r, APEX - (APEX - RIM_Y) * (r / RIM_R) ** 1.08) for r in np.linspace(0.03, RIM_R, 18)]
P, N, I, UV = lathe(prof, 64)
P = P + np.array([0, 0, 0.0])
tilt = rot([1, 0, 0], -6)  # hơi ngả ra sau cho thấy mặt
P, N = transform(P - [0, 1.6, 0], N, tilt, [0, 1.6, 0.0])
ad_head = [part(P, N, I, m_straw, UV * np.array([6.0, 1.0]))]
rim = np.array([[RIM_R * np.sin(a), RIM_Y, RIM_R * np.cos(a)] for a in np.linspace(0, 2 * np.pi, 97)])
rim = (rim - [0, 1.6, 0]) @ tilt.T + [0, 1.6, 0]
ad_head.append(part(*tube(rim, 0.014, 10, cap=False)[:3], m_straw_rim))
m_strap = mat('non la strap', (226, 60, 90), 0.5)
def spline(pts, n=40):
    pts = np.asarray(pts, float); out = []
    P = np.vstack([pts[0], pts, pts[-1]])
    for i in range(1, len(P) - 2):
        for t in np.linspace(0, 1, n // (len(pts) - 1), endpoint=False):
            p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(pts[-1]); return np.array(out)
strap = spline([[-0.63, 1.78, 0.08], [-0.63, 1.42, 0.16], [-0.47, 1.02, 0.24], [-0.22, 0.89, 0.30], [0, 0.87, 0.31],
                [0.22, 0.89, 0.30], [0.47, 1.02, 0.24], [0.63, 1.42, 0.16], [0.63, 1.78, 0.08]], 64)
strap = (strap - [0, 1.6, 0]) @ tilt.T + [0, 1.6, 0]
ad_head.append(part(*tube(strap, 0.009, 8)[:3], m_strap))
add_outfit('aodai', ad_body, ad_head, adL, adR)

g.save(OUT)
print('saved', OUT, len(g.bin) / 1e6, 'MB')
