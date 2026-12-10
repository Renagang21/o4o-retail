"""O4O Retail 브랜드 자산 만들기 (WO-O4O-RETAIL-BRAND-ASSET-APPLICATION-V1).

대표자가 준 공식 로고 원본(apps/web/brand-source/o4o-retail-logo.png) 하나에서
파비콘·홈 화면 아이콘·공유 이미지·화면 로고를 만든다. 로고 자체는 바꾸지 않고
여백 자르기·크기 조절·흰 바탕 배치만 한다.

    python3 scripts/brand/generate.py

로고를 바꾸면 원본을 교체하고 VERSION 을 올린 뒤 다시 실행한다
(apps/web/src/brand.ts 의 BRAND_VERSION·index.html 경로도 같이 올린다).
주소에 판 번호가 들어가 브라우저에 남은 옛 아이콘이 쓰이지 않는다.
"""
from pathlib import Path
from PIL import Image

VERSION = 'v1'
ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'apps/web/brand-source/o4o-retail-logo.png'
OUT = ROOT / 'apps/web/public/brand' / VERSION
WHITE = (255, 255, 255)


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


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    logo = trimmed(Image.open(SRC).convert('RGB'))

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
    # 브라우저가 주소 없이 찾는 /favicon.ico
    on_square(logo, 256, 0.0).save(ROOT / 'apps/web/public/favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])


if __name__ == '__main__':
    main()
