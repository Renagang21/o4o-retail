"""서비스별 브랜드 자산 만들기 (WO-O4O-RETAIL-BRAND-ASSET-APPLICATION-V1, retailtok 분리).

서비스마다 로고 원본 하나(apps/web/brand-source/<서비스>-logo.png)에서
파비콘·홈 화면 아이콘·공유 이미지·화면 로고·웹 앱 정보(site.webmanifest)를 만든다.
로고 자체는 바꾸지 않고 여백 자르기·크기 조절·흰 바탕 배치만 한다.

    python3 scripts/brand/generate.py

- O4O Retail: apps/web/public/brand/v1/ (대표자가 준 공식 로고)
- retailtok: apps/web/public/brand/retailtok/v1/ (원본이 없으면 임시 표식을 만든다. 공식 로고를 받으면
  brand-source/retailtok-logo.png 를 바꾸고 VERSION 을 올린 뒤 다시 실행한다)

로고를 바꾸면 원본을 교체하고 VERSION 을 올린 뒤 다시 실행한다
(apps/web/src/brand.tsx·apps/api/src/http/static.ts 의 판 번호, index.html 경로도 같이 올린다).
주소에 판 번호가 들어가 브라우저에 남은 옛 아이콘이 쓰이지 않는다.
"""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / 'apps/web'
WHITE = (255, 255, 255)
# 로고 청록(tokens.css --accent)
ACCENT = (0x12, 0x75, 0x66)
SERVICES = {
    'o4o-retail': {'name': 'O4O Retail', 'version': 'v1', 'dir': 'brand/v1', 'root_favicon': True, 'manifest': False},
    'retailtok': {'name': 'retailtok', 'version': 'v1', 'dir': 'brand/retailtok/v1', 'root_favicon': False, 'manifest': True},
}


def trimmed(img: Image.Image) -> Image.Image:
    """흰 여백을 잘라 로고만 남긴다"""
    gray = img.convert('L').point(lambda v: 255 if v < 240 else 0)
    return img.crop(gray.getbbox())


def on_square(logo: Image.Image, size: int, margin: float) -> Image.Image:
    """흰 정사각형 가운데에 로고를 둔다. margin 은 한쪽 여백 비율"""
    inner = round(size * (1 - 2 * margin))
    w, h = logo.size
    scale = inner / max(w, h)
    small = logo.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
    canvas = Image.new('RGB', (size, size), WHITE)
    canvas.paste(small, ((size - small.width) // 2, (size - small.height) // 2))
    return canvas


def provisional_mark(path: Path):
    """공식 로고를 받기 전 임시 표식: 청록 둥근 정사각형에 흰 'rt'"""
    size = 1024
    img = Image.new('RGB', (size, size), WHITE)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=220, fill=ACCENT)
    font = ImageFont.truetype('/usr/share/fonts/opentype/inter/Inter-Bold.otf', 560)
    box = d.textbbox((0, 0), 'rt', font=font)
    w, h = box[2] - box[0], box[3] - box[1]
    d.text(((size - w) / 2 - box[0], (size - h) / 2 - box[1]), 'rt', font=font, fill=WHITE)
    img.save(path, optimize=True)


def build(service: str, conf: dict):
    src = WEB / 'brand-source' / f'{service}-logo.png'
    if not src.exists():
        provisional_mark(src)
    OUT = WEB / 'public' / conf['dir']
    OUT.mkdir(parents=True, exist_ok=True)
    logo = trimmed(Image.open(src).convert('RGB'))

    # 화면 로고(정사각형, 여백 조금): 상단 바·로그인 화면
    for px in (96, 192, 384):
        on_square(logo, px, 0.04).save(OUT / f'logo-{px}.png', optimize=True)
    # 파비콘: 작은 크기에서 잘 보이도록 여백을 최소로
    for px in (16, 32, 48):
        on_square(logo, px, 0.0).save(OUT / f'favicon-{px}.png', optimize=True)
    on_square(logo, 256, 0.0).save(OUT / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])
    # 홈 화면 아이콘
    on_square(logo, 180, 0.08).save(OUT / 'apple-touch-icon.png', optimize=True)
    for px in (192, 512):
        on_square(logo, px, 0.06).save(OUT / f'icon-{px}.png', optimize=True)
    # 안드로이드 모양 맞춤 아이콘: 가운데 원(지름 80%) 안에 들어오게
    on_square(logo, 512, 0.2).save(OUT / 'icon-maskable-512.png', optimize=True)
    # 웹 공유 이미지(1200×630): 흰 바탕 가운데 로고
    og = Image.new('RGB', (1200, 630), WHITE)
    mark = on_square(logo, 520, 0.0)
    og.paste(mark, ((1200 - 520) // 2, (630 - 520) // 2))
    og.save(OUT / 'og-image.png', optimize=True)
    # 브라우저가 주소 없이 찾는 /favicon.ico (다른 서비스는 서버가 그 서비스의 favicon.ico 로 낸다)
    if conf['root_favicon']:
        on_square(logo, 256, 0.0).save(WEB / 'public/favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])
    if conf['manifest']:
        base = '/' + conf['dir']
        manifest = {
            'name': conf['name'], 'short_name': conf['name'], 'start_url': '/', 'display': 'browser',
            'background_color': '#ffffff', 'theme_color': '#14302b',
            'icons': [
                {'src': f'{base}/icon-192.png', 'sizes': '192x192', 'type': 'image/png'},
                {'src': f'{base}/icon-512.png', 'sizes': '512x512', 'type': 'image/png'},
                {'src': f'{base}/icon-maskable-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'},
            ],
        }
        (OUT / 'site.webmanifest').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')


def main():
    for service, conf in SERVICES.items():
        if service == 'o4o-retail':
            continue  # 공식 로고 자산은 이미 만들어져 있다(다시 만들려면 이 줄을 지운다)
        build(service, conf)


if __name__ == '__main__':
    main()
