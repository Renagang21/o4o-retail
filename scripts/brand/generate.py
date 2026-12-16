"""서비스별 브랜드 자산 만들기 (WO-O4O-RETAIL-BRAND-ASSET-APPLICATION-V1, retailtok 분리).

서비스마다 로고 원본 하나(apps/web/brand-source/<서비스>-logo.png)에서
파비콘·홈 화면 아이콘·공유 이미지·화면 로고·웹 앱 정보(site.webmanifest)를 만든다.
로고 자체는 바꾸지 않고 여백 자르기·크기 조절·흰 바탕 배치만 한다.

    python3 scripts/brand/generate.py

- O4O Retail: apps/web/public/brand/v1/ (대표자가 준 공식 로고)
- retailtok: apps/web/public/brand/retailtok/v1/ (대표자 확정 v4, brand-source/retailtok/: 가로형 로고와
  업무 공간별 아이콘 9종. 공간 아이콘은 space/<공간>.ico·-32.png·-180.png 로 내고, 서버(주소)와 화면(열린 업무)이 고른다)

로고를 바꾸면 원본을 교체하고 VERSION 을 올린 뒤 다시 실행한다
(apps/web/src/brand.tsx·apps/api/src/http/static.ts 의 판 번호, index.html 경로도 같이 올린다).
주소에 판 번호가 들어가 브라우저에 남은 옛 아이콘이 쓰이지 않는다.
"""
import json
from pathlib import Path
from PIL import Image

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


RT_SPACES = ['retailtok', 'store', 'supplier', 'coop', 'community', 'funding', 'campaign', 'pub', 'admin']


def on_teal(icon: Image.Image, size: int, scale: float, fill) -> Image.Image:
    """둥근 모서리(투명)를 채운 정사각형: 홈 화면 아이콘은 투명을 검게 칠하는 기기가 있어 바탕을 채운다"""
    canvas = Image.new('RGB', (size, size), fill)
    inner = round(size * scale)
    small = icon.resize((inner, inner), Image.LANCZOS)
    canvas.paste(small, ((size - inner) // 2, (size - inner) // 2), small)
    return canvas


def build_retailtok(conf: dict):
    """대표자 확정 디자인(v4)은 그대로 쓰고 크기 조절·바탕 채움만 한다"""
    src = WEB / 'brand-source/retailtok'
    out = WEB / 'public' / conf['dir']
    (out / 'space').mkdir(parents=True, exist_ok=True)
    icons = {k: Image.open(src / f'favicon-{k}.png').convert('RGBA') for k in RT_SPACES}
    rep = icons['retailtok']
    teal = rep.getpixel((128, 10))[:3]
    # 업무 공간별 탭 아이콘
    for k, im in icons.items():
        im.save(out / 'space' / f'{k}.ico', sizes=[(16, 16), (32, 32), (48, 48)])
        im.resize((32, 32), Image.LANCZOS).save(out / 'space' / f'{k}-32.png', optimize=True)
        on_teal(im, 180, 1.0, teal).save(out / 'space' / f'{k}-180.png', optimize=True)
    # 대표 아이콘: 파비콘·홈 화면·PWA·화면 로고(정사각형)
    rep.save(out / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])
    for px in (16, 32, 48):
        rep.resize((px, px), Image.LANCZOS).save(out / f'favicon-{px}.png', optimize=True)
    on_teal(rep, 180, 1.0, teal).save(out / 'apple-touch-icon.png', optimize=True)
    for px in (96, 192, 384):
        rep.resize((px, px), Image.LANCZOS).save(out / f'logo-{px}.png', optimize=True)
    for px in (192, 512):
        on_teal(rep, px, 1.0, teal).save(out / f'icon-{px}.png', optimize=True)
    on_teal(rep, 512, 0.8, teal).save(out / 'icon-maskable-512.png', optimize=True)
    # 가로형 로고(상단 바·공개 홈 머리글): 높이 기준 1x·2x·4x
    word = Image.open(src / 'logo.png').convert('RGBA')
    word = word.crop(word.getbbox())
    for h in (40, 80, 160):
        word.resize((round(word.width * h / word.height), h), Image.LANCZOS).save(out / f'wordmark-h{h}.png', optimize=True)
    # 웹 공유 이미지(1200×630): 흰 바탕 가운데 가로형 로고
    og = Image.new('RGB', (1200, 630), WHITE)
    w = 900
    mark = word.resize((w, round(word.height * w / word.width)), Image.LANCZOS)
    og.paste(mark, ((1200 - mark.width) // 2, (630 - mark.height) // 2), mark)
    og.save(out / 'og-image.png', optimize=True)
    # PlayMCP 대표 이미지(512, 대표 아이콘)
    play = ROOT / 'integrations/playmcp/assets'
    play.mkdir(parents=True, exist_ok=True)
    on_teal(rep, 512, 1.0, teal).save(play / 'icon.png', optimize=True)
    write_manifest(out, conf)


def write_manifest(out: Path, conf: dict):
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
    (out / 'site.webmanifest').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')


def main():
    # O4O Retail 공식 로고 자산(brand/v1)은 이미 만들어져 있고 바꾸지 않는다. 다시 만들려면 build('o4o-retail', ...)
    build_retailtok(SERVICES['retailtok'])


if __name__ == '__main__':
    main()
