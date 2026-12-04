import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { Notice, PrimaryButton, TextField, TextLink } from '@o4o-retail/web-shared/ui';
import {
  DIRECT_PRODUCT_ERROR_MESSAGES,
  DIRECT_PRODUCT_MAX_IMAGES,
  IMAGE_TYPES,
  PRODUCT_KINDS,
  createDirectProduct,
  imageFileProblem,
  uploadProductImage,
} from '@/lib/directProduct';
import { parseCount, parseWon } from '@/lib/format';
import { textToHtml } from '@/lib/materials';

const textAreaClass =
  'block w-full rounded-lg border border-gray-300 px-3 py-2 text-base focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200';

function errorText(error: unknown) {
  return authErrorOf(error, DIRECT_PRODUCT_ERROR_MESSAGES).message;
}

/** 사진 올리기 — 고르면 바로 올리고, 첫 사진이 대표 사진이다. */
function ImagePicker({ urls, onChange }: { urls: string[]; onChange: (next: string[]) => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const upload = useMutation({ mutationFn: uploadProductImage });

  async function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    setProblem(null);
    const room = DIRECT_PRODUCT_MAX_IMAGES - urls.length;
    if (files.length > room) {
      setProblem(`사진은 ${DIRECT_PRODUCT_MAX_IMAGES}장까지 올릴 수 있습니다.`);
      return;
    }
    const bad = files.map(imageFileProblem).find(Boolean);
    if (bad) {
      setProblem(bad);
      return;
    }
    let next = urls;
    for (const file of files) {
      try {
        next = [...next, await upload.mutateAsync(file)];
        onChange(next);
      } catch {
        return; // 오류는 upload.error 로 보인다
      }
    }
  }

  const move = (from: number) => {
    const next = [...urls];
    const [picked] = next.splice(from, 1);
    onChange([picked, ...next]);
  };

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-gray-800">
        사진(선택 · {DIRECT_PRODUCT_MAX_IMAGES}장까지, 첫 사진이 대표)
      </legend>
      {urls.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {urls.map((url, index) => (
            <li key={url} className="w-28 space-y-1 text-center text-xs">
              <img
                src={url}
                alt={`상품 사진 ${index + 1}`}
                className="h-28 w-28 rounded-lg border border-gray-200 object-cover"
              />
              {index === 0 ? (
                <span className="block font-medium text-brand-700">대표 사진</span>
              ) : (
                <button
                  type="button"
                  className="min-h-11 underline"
                  onClick={() => move(index)}
                  aria-label={`사진 ${index + 1} 대표로`}
                >
                  대표로
                </button>
              )}
              <button
                type="button"
                className="min-h-11 text-gray-700 underline"
                onClick={() => onChange(urls.filter((u) => u !== url))}
                aria-label={`사진 ${index + 1} 빼기`}
              >
                빼기
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        id="product-images"
        type="file"
        accept={IMAGE_TYPES.join(',')}
        multiple
        className="sr-only"
        onChange={(e) => void onFiles(e)}
      />
      <label
        htmlFor="product-images"
        aria-disabled={upload.isPending || urls.length >= DIRECT_PRODUCT_MAX_IMAGES}
        className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:border-brand-500 aria-disabled:pointer-events-none aria-disabled:opacity-50"
      >
        {upload.isPending ? '올리는 중…' : '사진 올리기'}
      </label>
      {problem && <Notice tone="error">{problem}</Notice>}
      {upload.isError && <Notice tone="error">{errorText(upload.error)}</Notice>}
    </fieldset>
  );
}

/** 공용 상품 DB 에 없는 제품 직접 등록 — 운영자 승인 뒤 공급 신청할 수 있다. */
export function DirectProductPage() {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<string>(PRODUCT_KINDS[0][0]);
  const [specification, setSpecification] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [short, setShort] = useState('');
  const [detail, setDetail] = useState('');
  const [price, setPrice] = useState('');
  const [consumerPrice, setConsumerPrice] = useState('');
  const [stock, setStock] = useState('');
  const [touched, setTouched] = useState(false);

  const create = useMutation({
    mutationFn: createDirectProduct,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['supplier', 'products'] });
      navigate('/products', { replace: true });
    },
  });

  const priceValue = parseWon(price);
  const consumerValue = consumerPrice.trim() ? parseCount(consumerPrice) : undefined;
  const stockValue = stock.trim() ? parseCount(stock) : undefined;
  const errors = {
    name: !name.trim() ? '상품명을 입력해 주세요.' : null,
    price: priceValue == null ? '공급가를 1원 이상 숫자로 입력해 주세요.' : null,
    consumer: consumerValue === null ? '0 이상 숫자로 입력해 주세요.' : null,
    stock: stockValue === null ? '0 이상 숫자로 입력해 주세요.' : null,
  };

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (Object.values(errors).some(Boolean) || priceValue == null) return;
    create.mutate({
      productName: name.trim(),
      specification: specification.trim() || null,
      manufacturerName: manufacturer.trim() || null,
      regulatoryType: kind,
      imageUrls: images,
      consumerShortDescription: short.trim() || null,
      consumerDetailDescription: detail.trim() ? textToHtml(detail) : null,
      priceGeneral: priceValue,
      consumerReferencePrice: consumerValue ?? null,
      stockQuantity: stockValue ?? null,
    });
  }

  const show = (message: string | null) => (touched ? message : null);

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-8">
      <div>
        <p className="text-sm">
          <TextLink to="/products/new">← 표준 제품에서 고르기</TextLink>
        </p>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">제품 직접 등록</h1>
        <p className="mt-2 text-sm text-gray-700">
          공용 상품 DB 에 없는 제품을 직접 입력합니다. 운영자가 확인해 승인하면 화장품 매장에 공급
          신청할 수 있습니다. 직접 등록한 제품은 표준 제품에 연결될 때까지 화장품 상품 정보 · 매장
          자료를 붙일 수 없습니다.
        </p>
      </div>

      <form className="space-y-6" onSubmit={onSubmit} noValidate>
        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5">
          <h2 className="font-semibold text-gray-900">1. 제품 정보</h2>
          <TextField
            label="상품명"
            required
            maxLength={255}
            value={name}
            error={show(errors.name)}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="space-y-1">
            <label htmlFor="product-kind" className="block text-sm font-medium text-gray-800">
              제품 구분
            </label>
            <select
              id="product-kind"
              className="block min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              {PRODUCT_KINDS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <TextField
            label="규격(선택)"
            placeholder="예: 50ml"
            maxLength={1000}
            value={specification}
            onChange={(e) => setSpecification(e.target.value)}
          />
          <TextField
            label="제조사(선택)"
            maxLength={255}
            value={manufacturer}
            onChange={(e) => setManufacturer(e.target.value)}
          />
          <ImagePicker urls={images} onChange={setImages} />
          <TextField
            label="간단 설명(선택)"
            maxLength={500}
            value={short}
            onChange={(e) => setShort(e.target.value)}
          />
          <div className="space-y-1">
            <label htmlFor="product-detail" className="block text-sm font-medium text-gray-800">
              상세 설명(선택)
            </label>
            <textarea
              id="product-detail"
              rows={8}
              className={textAreaClass}
              value={detail}
              aria-describedby="product-detail-help"
              onChange={(e) => setDetail(e.target.value)}
            />
            <p id="product-detail-help" className="text-sm text-gray-600">
              빈 줄로 문단을 나눕니다.
            </p>
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5">
          <h2 className="font-semibold text-gray-900">2. 가격 · 재고</h2>
          <TextField
            label="공급가(원)"
            inputMode="numeric"
            required
            value={price}
            error={show(errors.price)}
            onChange={(e) => setPrice(e.target.value)}
          />
          <TextField
            label="소비자 참고가(원, 선택)"
            inputMode="numeric"
            value={consumerPrice}
            error={show(errors.consumer)}
            onChange={(e) => setConsumerPrice(e.target.value)}
          />
          <TextField
            label="재고 수량(선택)"
            inputMode="numeric"
            value={stock}
            error={show(errors.stock)}
            onChange={(e) => setStock(e.target.value)}
          />
          <p className="text-sm text-gray-600">
            재고 수량을 넣으면 주문 때 재고를 확인하고, 비우면 재고를 따로 세지 않습니다.
          </p>
          {create.isError && <Notice tone="error">{errorText(create.error)}</Notice>}
          <PrimaryButton type="submit" busy={create.isPending}>
            등록 신청
          </PrimaryButton>
          <p className="text-center text-sm">
            <TextLink to="/products">취소</TextLink>
          </p>
        </section>
      </form>
    </div>
  );
}
