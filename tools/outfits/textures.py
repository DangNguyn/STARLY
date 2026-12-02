from PIL import Image, ImageDraw, ImageFont, ImageFilter
import io, math, random

def png(im):
    b = io.BytesIO(); im.save(b, 'PNG', optimize=True); return b.getvalue()

def banana(draw, cx, cy, size, angle):
    """Quả chuối cong: dải trăng lưỡi liềm vàng + cuống nâu + đầu nâu."""
    pts_outer, pts_inner = [], []
    for k in range(21):
        t = -1 + 2 * k / 20
        a = math.radians(angle)
        # cung tròn lớn (lưng chuối) và cung nhỏ hơn lệch (bụng chuối)
        x1, y1 = t * size, -0.55 * size * (1 - t * t) - 0.05 * size
        thick = 0.42 * size * (1 - t * t) ** 0.8
        x2, y2 = t * size * 0.96, y1 + thick
        for (x, y, lst) in ((x1, y1, pts_outer), (x2, y2, pts_inner)):
            lst.append((cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)))
    poly = pts_outer + pts_inner[::-1]
    draw.polygon(poly, fill=(255, 214, 64), outline=(214, 150, 30))
    # đường gân sáng
    mid = [((o[0] + i[0]) / 2 - 1, (o[1] + i[1]) / 2 - 1) for o, i in zip(pts_outer[3:-3], pts_inner[3:-3])]
    draw.line(mid, fill=(255, 238, 140), width=max(1, int(size * 0.06)))
    # cuống và đầu
    for end, w in ((pts_outer[-1], 0.16), (pts_outer[0], 0.10)):
        r = size * w
        draw.ellipse((end[0] - r, end[1] - r, end[0] + r, end[1] + r), fill=(120, 80, 40))

def banana_fabric(bg=(178, 236, 240), size=512, count=14, seed=7, scale=1.15):
    random.seed(seed)
    S = size * 2  # vẽ to rồi thu nhỏ cho mịn
    im = Image.new('RGB', (S, S), bg)
    d = ImageDraw.Draw(im)
    # chấm nhỏ trắng xen kẽ cho vải
    for _ in range(90):
        x, y = random.uniform(0, S), random.uniform(0, S)
        for dx in (-S, 0, S):
            for dy in (-S, 0, S):
                d.ellipse((x + dx - 5, y + dy - 5, x + dx + 5, y + dy + 5), fill=(236, 252, 252))
    # lưới lệch đều để chuối không dính nhau, lặp liền mạch ở mép
    n = int(math.sqrt(count)) + 1
    for gy in range(n):
        for gx in range(n):
            x = (gx + 0.5 + (0.5 if gy % 2 else 0) + random.uniform(-0.15, 0.15)) * S / n
            y = (gy + 0.5 + random.uniform(-0.15, 0.15)) * S / n
            sz = S / n * 0.36 * scale * random.uniform(0.85, 1.1)
            ang = random.uniform(-50, 50) + (180 if random.random() < 0.3 else 0)
            for dx in (-S, 0, S):
                for dy in (-S, 0, S):
                    banana(d, x + dx, y + dy, sz, ang)
    return im.resize((size, size), Image.LANCZOS)

def font(px):
    for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf']:
        try: return ImageFont.truetype(f, px)
        except OSError: pass
    return ImageFont.load_default()

def stole(text=None, w=128, h=1024, color=(70, 120, 210)):
    """Dải băng: u ngang, v dọc. Chữ xoay đọc từ trên xuống như ảnh mẫu."""
    im = Image.new('RGB', (w, h), color)
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 6, h), fill=(52, 95, 180)); d.rectangle((w - 7, 0, w, h), fill=(52, 95, 180))
    if text:
        f = font(int(w * 0.48))
        tw = d.textlength(text, font=f)
        layer = Image.new('RGBA', (int(tw) + 20, int(w * 0.9)), (0, 0, 0, 0))
        ImageDraw.Draw(layer).text((10, 0), text, font=f, fill=(255, 255, 255, 255))
        layer = layer.rotate(-90, expand=True)
        im.paste(layer, ((w - layer.width) // 2, int(h * 0.17)), layer)
    else:
        # hoạ tiết sọc chéo trắng + logo ngôi sao như dải bên phải ảnh mẫu
        for k in range(10):
            y = h * 0.55 + k * 26
            d.polygon([(10, y), (w - 10, y - 40), (w - 10, y - 30), (10, y + 10)], fill=(235, 242, 255))
        cx, cy, r = w / 2, 150, w * 0.28
        pts = []
        for i in range(10):
            a = -math.pi / 2 + i * math.pi / 5
            rr = r if i % 2 == 0 else r * 0.45
            pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
        d.polygon(pts, fill=(255, 255, 255))
    return im

def straw(size=512):
    """Nón lá: u = góc, v = bán kính. Vòng nan đồng tâm + gân lá xuôi."""
    im = Image.new('RGB', (size, size), (236, 214, 160))
    d = ImageDraw.Draw(im)
    for k in range(0, size, 6):
        d.line([(k, 0), (k, size)], fill=(226, 200, 142), width=2)
    for k in range(0, size, 32):
        d.rectangle((0, k, size, k + 3), fill=(196, 160, 98))
    return im.filter(ImageFilter.GaussianBlur(0.6))

if __name__ == '__main__':
    banana_fabric().save('tex_banana.png')
    stole('STARLY').save('tex_stole_text.png')
    stole(None).save('tex_stole_pat.png')
    straw().save('tex_straw.png')
