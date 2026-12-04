import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { AuthCard, Notice, PrimaryButton, TextField, TextLink } from '@o4o-retail/web-shared/ui';
import { dateText } from '@/lib/format';
import {
  DESCRIPTION_STATUS_LABEL,
  EDITABLE_DESCRIPTION_STATUSES,
  MATERIAL_ERROR_MESSAGES,
  SIGNAGE_STATUS_LABEL,
  changeSignageStatus,
  createSignageMedia,
  deleteSignageMedia,
  htmlToText,
  isVideoUrl,
  listSignageMedia,
  listStoreDescriptions,
  saveStoreDescription,
  signageActionsOf,
  textToHtml,
  withdrawStoreDescription,
  type SignageAction,
  type SignageMedia,
} from '@/lib/materials';

const textAreaClass =
  'block w-full rounded-lg border border-gray-300 px-3 py-2 text-base focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200';
const secondaryButton =
  'inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:border-brand-500 disabled:opacity-50';

function errorText(error: unknown) {
  return authErrorOf(error, MATERIAL_ERROR_MESSAGES).message;
}

function StoreDescriptionSection({ offerId, masterId }: { offerId: string; masterId: string }) {
  const client = useQueryClient();
  const key = ['supplier', 'store-descriptions', masterId];
  const list = useQuery({ queryKey: key, queryFn: () => listStoreDescriptions(masterId) });
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [touched, setTouched] = useState(false);

  const korean = (list.data ?? []).filter((d) => (d.language ?? 'ko') === 'ko');
  const work = korean.find((d) => EDITABLE_DESCRIPTION_STATUSES.includes(d.status)) ?? null;
  const live = korean.find((d) => d.status === 'canonical') ?? null;

  // 처음 불러왔을 때: 작업 중인 설명이 있으면 그것, 없으면 매장에 보이는 설명으로 채운다.
  useEffect(() => {
    if (!list.data || loaded) return;
    const source = work ?? live;
    if (source) {
      setSummary(source.summary ?? '');
      setBody(htmlToText(source.content));
    }
    setLoaded(true);
  }, [list.data, loaded, work, live]);

  const refresh = () => client.invalidateQueries({ queryKey: key });
  const save = useMutation({
    mutationFn: (submit: boolean) =>
      saveStoreDescription({ offerId, content: textToHtml(body), summary: summary.trim(), submit }),
    onSuccess: refresh,
  });
  const withdraw = useMutation({
    mutationFn: withdrawStoreDescription,
    onSuccess: () => {
      setLoaded(false);
      void refresh();
    },
  });

  function submitWith(submit: boolean) {
    setTouched(true);
    if (body.trim()) save.mutate(submit);
  }

  return (
    <section
      aria-labelledby="store-description"
      className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6"
    >
      <div>
        <h2 id="store-description" className="text-lg font-semibold text-gray-900">
          매장용 설명
        </h2>
        <p className="mt-1 text-sm text-gray-700">
          매장 직원이 손님에게 설명할 때 보는 글입니다. 검수 요청을 보내면 운영자가 확인한 뒤 이
          상품을 파는 매장에 보입니다.
        </p>
      </div>
      {list.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {list.isError && <Notice tone="error">{errorText(list.error)}</Notice>}
      {list.isSuccess && (
        <>
          {live && (
            <p className="text-sm text-gray-700">
              매장에 보이는 설명이 있습니다({dateText(live.updatedAt)}). 고쳐서 검수 요청을 보내면
              검수가 끝날 때까지는 지금 설명이 그대로 보입니다.
            </p>
          )}
          {work && (
            <Notice tone={work.status === 'revision_requested' ? 'error' : 'info'}>
              <span className="font-medium">{DESCRIPTION_STATUS_LABEL[work.status]}</span> ·{' '}
              {dateText(work.updatedAt)}
              {work.status === 'revision_requested' && work.reviewNote && (
                <span className="mt-1 block">수정 요청: {work.reviewNote}</span>
              )}
              {work.status === 'revision_requested' && work.revisionDueAt && (
                <span className="mt-1 block">
                  {dateText(work.revisionDueAt)}까지 고쳐서 다시 요청하지 않으면 지워집니다.
                </span>
              )}{' '}
              <button
                type="button"
                className="min-h-11 font-medium underline"
                disabled={withdraw.isPending}
                onClick={() => {
                  if (window.confirm('작업 중인 설명을 철회할까요?')) withdraw.mutate(work.id);
                }}
              >
                철회
              </button>
            </Notice>
          )}
          {withdraw.isError && <Notice tone="error">{errorText(withdraw.error)}</Notice>}
          <TextField
            label="한 줄 요약"
            maxLength={500}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
          <div className="space-y-1">
            <label
              htmlFor="store-description-body"
              className="block text-sm font-medium text-gray-800"
            >
              설명 본문
            </label>
            <textarea
              id="store-description-body"
              rows={10}
              className={textAreaClass}
              value={body}
              aria-invalid={touched && !body.trim() ? true : undefined}
              aria-describedby="store-description-help"
              onChange={(e) => setBody(e.target.value)}
            />
            <p id="store-description-help" className="text-sm text-gray-600">
              빈 줄로 문단을 나눕니다.
            </p>
            {touched && !body.trim() && (
              <p className="text-sm text-red-700">설명 본문을 입력해 주세요.</p>
            )}
          </div>
          {save.isError && <Notice tone="error">{errorText(save.error)}</Notice>}
          {save.isSuccess && (
            <Notice tone="success">
              {save.variables ? '검수 요청을 보냈습니다.' : '임시저장했습니다.'}
            </Notice>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={secondaryButton}
              disabled={save.isPending}
              onClick={() => submitWith(false)}
            >
              임시저장
            </button>
            <div className="min-w-40">
              <PrimaryButton type="button" busy={save.isPending} onClick={() => submitWith(true)}>
                검수 요청
              </PrimaryButton>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function SignageRow({ media, onChanged }: { media: SignageMedia; onChanged: () => void }) {
  const status = useMutation({
    mutationFn: (action: SignageAction) => changeSignageStatus(media.id, action),
    onSuccess: onChanged,
  });
  const remove = useMutation({
    mutationFn: () => deleteSignageMedia(media.id),
    onSuccess: onChanged,
  });
  const error = status.error ?? remove.error;

  return (
    <li className="flex flex-wrap items-start gap-4 py-4">
      {media.thumbnailUrl ? (
        <img
          src={media.thumbnailUrl}
          alt=""
          className="h-16 w-28 shrink-0 rounded-lg bg-gray-100 object-cover"
        />
      ) : (
        <div aria-hidden="true" className="h-16 w-28 shrink-0 rounded-lg bg-gray-100" />
      )}
      <div className="min-w-0 flex-1">
        <p className="font-medium text-gray-900">{media.name}</p>
        <p className="mt-1 text-sm text-gray-700">
          {SIGNAGE_STATUS_LABEL[media.status] ?? media.status} · {dateText(media.updatedAt)} ·{' '}
          <a
            href={media.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="text-brand-700 underline"
          >
            영상 보기
          </a>
        </p>
        {media.description && <p className="mt-1 text-sm text-gray-600">{media.description}</p>}
        {error && (
          <div className="mt-2">
            <Notice tone="error">{errorText(error)}</Notice>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {signageActionsOf(media.status).map(({ action, label }) => (
          <button
            key={action}
            type="button"
            className={secondaryButton}
            disabled={status.isPending}
            onClick={() => status.mutate(action)}
          >
            {label}
          </button>
        ))}
        {media.status !== 'active' && (
          <button
            type="button"
            className={secondaryButton}
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm(`'${media.name}' 영상을 삭제할까요?`)) remove.mutate();
            }}
          >
            삭제
          </button>
        )}
      </div>
    </li>
  );
}

function SignageSection({ masterId }: { masterId: string }) {
  const client = useQueryClient();
  const key = ['supplier', 'signage'];
  const list = useQuery({ queryKey: key, queryFn: listSignageMedia });
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [touched, setTouched] = useState(false);
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const create = useMutation({
    mutationFn: () =>
      createSignageMedia({
        name: name.trim(),
        sourceUrl: url.trim(),
        description: description.trim(),
        productMasterId: masterId,
      }),
    onSuccess: () => {
      setName('');
      setUrl('');
      setDescription('');
      setTouched(false);
      void refresh();
    },
  });

  const nameError = touched && !name.trim() ? '제목을 입력해 주세요.' : null;
  const urlError =
    touched && !isVideoUrl(url) ? 'YouTube 또는 Vimeo 영상 주소를 넣어 주세요.' : null;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (name.trim() && isVideoUrl(url)) create.mutate();
  }

  const mine = (list.data ?? []).filter((m) => m.productMasterId === masterId);

  return (
    <section
      aria-labelledby="signage"
      className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6"
    >
      <div>
        <h2 id="signage" className="text-lg font-semibold text-gray-900">
          사이니지 영상
        </h2>
        <p className="mt-1 text-sm text-gray-700">
          매장 화면에 띄울 수 있는 제품 영상입니다. 게시한 영상만 이 상품을 파는 매장의 자료에
          보입니다. 화장품 매장 공급이 승인된 상품에만 붙일 수 있습니다.
        </p>
      </div>
      {list.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {list.isError && <Notice tone="error">{errorText(list.error)}</Notice>}
      {list.isSuccess &&
        (mine.length === 0 ? (
          <p className="text-sm text-gray-600">아직 붙인 영상이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {mine.map((m) => (
              <SignageRow key={m.id} media={m} onChanged={refresh} />
            ))}
          </ul>
        ))}

      <form className="space-y-3 border-t border-gray-100 pt-4" onSubmit={onSubmit} noValidate>
        <h3 className="font-medium text-gray-900">영상 추가</h3>
        <TextField
          label="제목"
          maxLength={200}
          value={name}
          error={nameError}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label="영상 주소"
          type="url"
          inputMode="url"
          placeholder="https://www.youtube.com/watch?v=…"
          value={url}
          error={urlError}
          onChange={(e) => setUrl(e.target.value)}
        />
        <TextField
          label="설명(선택)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        {create.isError && <Notice tone="error">{errorText(create.error)}</Notice>}
        {create.isSuccess && (
          <Notice tone="success">영상을 추가했습니다. 게시하면 매장에 보입니다.</Notice>
        )}
        <PrimaryButton type="submit" busy={create.isPending}>
          영상 추가
        </PrimaryButton>
      </form>
    </section>
  );
}

/** 상품에 붙이는 매장 자료(D5) — 매장용 설명 · 사이니지 영상. */
export function ProductMaterialsPage() {
  const { offerId = '' } = useParams();
  const [params] = useSearchParams();
  const masterId = params.get('masterId');
  const productName = params.get('name');

  if (!masterId) {
    return (
      <AuthCard title="매장 자료">
        <Notice tone="error">표준 제품에 연결된 상품에만 매장 자료를 붙일 수 있습니다.</Notice>
        <p className="mt-4 text-sm">
          <TextLink to="/products">상품 목록</TextLink>
        </p>
      </AuthCard>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <p className="text-sm">
        <TextLink to="/products">← 상품 목록</TextLink>
      </p>
      <div>
        <h1 className="text-2xl font-bold text-gray-900">매장 자료</h1>
        {productName && <p className="mt-1 text-gray-800">{productName}</p>}
        <p className="mt-2 text-sm text-gray-700">
          이 상품을 파는 매장이 상품 화면에서 보는 자료입니다. 매장 홍보용 콘텐츠는 상품에 붙인
          자료로만 전달됩니다.
        </p>
      </div>
      <StoreDescriptionSection offerId={offerId} masterId={masterId} />
      <SignageSection masterId={masterId} />
    </div>
  );
}
