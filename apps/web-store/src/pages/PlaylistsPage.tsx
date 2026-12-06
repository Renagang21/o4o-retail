import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { playlistPlayerUrl } from '@o4o-retail/web-shared/site';
import { Notice } from '@o4o-retail/web-shared/ui';
import {
  CONTENT_ERROR_MESSAGES,
  createPlaylist,
  deletePlaylist,
  listPlaylistItems,
  listPlaylists,
  moveItem,
  removePlaylistItem,
  reorderPlaylist,
  updatePlaylist,
  type Playlist,
} from '@/lib/content';

const errorText = (error: unknown) => authErrorOf(error, CONTENT_ERROR_MESSAGES).message;
const button =
  'inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-800 hover:border-brand-500 disabled:opacity-50';
const input = 'block min-h-11 w-full min-w-0 rounded-lg border border-gray-300 px-3';

function PlaylistEditor({ playlist }: { playlist: Playlist }) {
  const client = useQueryClient();
  const [name, setName] = useState(playlist.name);
  const items = useQuery({
    queryKey: ['store', 'playlists', playlist.id, 'items'],
    queryFn: () => listPlaylistItems(playlist.id),
    retry: false,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['store', 'playlists'] });
  const update = useMutation({
    mutationFn: (changes: Parameters<typeof updatePlaylist>[1]) =>
      updatePlaylist(playlist.id, changes),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: () => deletePlaylist(playlist.id), onSuccess: refresh });
  const reorder = useMutation({
    mutationFn: (order: string[]) => reorderPlaylist(playlist.id, order),
    onSuccess: refresh,
  });
  const removeItem = useMutation({
    mutationFn: (itemId: string) => removePlaylistItem(playlist.id, itemId),
    onSuccess: refresh,
  });
  const failure = [update, remove, reorder, removeItem].find((m) => m.isError)?.error;
  const published = playlist.publishStatus === 'published';
  const ids = items.data?.map((i) => i.id) ?? [];
  const busy = reorder.isPending || removeItem.isPending;

  return (
    <li className="space-y-4 px-5 py-4">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (name.trim() && name.trim() !== playlist.name) update.mutate({ name: name.trim() });
        }}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor={`name-${playlist.id}`} className="block text-sm font-medium">
            이름
          </label>
          <input
            id={`name-${playlist.id}`}
            className={input}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button type="submit" className={button} disabled={update.isPending}>
          이름 저장
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span
          className={`rounded-full px-3 py-1 font-medium ${
            published ? 'bg-green-50 text-green-800' : 'bg-gray-100 text-gray-700'
          }`}
        >
          {published ? '게시 중' : '준비 중'}
        </span>
        <button
          type="button"
          className={button}
          disabled={update.isPending}
          onClick={() => update.mutate({ publishStatus: published ? 'draft' : 'published' })}
        >
          {published ? '게시 멈추기' : '게시하기'}
        </button>
        {published && (
          <a
            href={playlistPlayerUrl(playlist.id)}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-brand-700 underline"
          >
            매장 화면으로 열기
          </a>
        )}
        <button
          type="button"
          className={`${button} border-red-300 text-red-700`}
          disabled={remove.isPending}
          aria-label={`${playlist.name} 재생 목록 지우기`}
          onClick={() => {
            if (window.confirm(`「${playlist.name}」 재생 목록을 지울까요?`)) remove.mutate();
          }}
        >
          지우기
        </button>
      </div>
      {published && (
        <p className="break-all text-xs text-gray-600">
          매장 모니터 · 태블릿 브라우저에서 이 주소를 열어 두세요(로그인 필요 없음):{' '}
          {playlistPlayerUrl(playlist.id)}
        </p>
      )}
      {failure != null && <Notice tone="error">{errorText(failure)}</Notice>}

      {items.isError && <Notice tone="error">{errorText(items.error)}</Notice>}
      {items.data && items.data.length === 0 && (
        <p className="text-sm text-gray-700">
          아직 영상이 없습니다. 공급 상품 화면의 「재생 목록에 넣기」로 영상을 넣으세요.
        </p>
      )}
      {items.data && items.data.length > 0 && (
        <ol className="space-y-2">
          {items.data.map((item, index) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 p-2"
            >
              <span className="w-6 text-center text-sm text-gray-600">{index + 1}</span>
              <span className="min-w-0 flex-1 text-sm text-gray-900">{item.title}</span>
              <button
                type="button"
                className={button}
                disabled={busy || index === 0}
                aria-label={`${item.title} 위로`}
                onClick={() => reorder.mutate(moveItem(ids, index, -1))}
              >
                ↑
              </button>
              <button
                type="button"
                className={button}
                disabled={busy || index === ids.length - 1}
                aria-label={`${item.title} 아래로`}
                onClick={() => reorder.mutate(moveItem(ids, index, 1))}
              >
                ↓
              </button>
              <button
                type="button"
                className={button}
                disabled={busy}
                aria-label={`${item.title} 빼기`}
                onClick={() => removeItem.mutate(item.id)}
              >
                빼기
              </button>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

/** 매장 재생 목록 — 여러 상품의 공급자 영상을 묶어 매장 모니터에서 차례로 튼다. */
export function PlaylistsPage() {
  const client = useQueryClient();
  const [name, setName] = useState('');
  const playlists = useQuery({
    queryKey: ['store', 'playlists'],
    queryFn: listPlaylists,
    retry: false,
  });
  const create = useMutation({
    mutationFn: (value: string) => createPlaylist(value),
    onSuccess: () => {
      setName('');
      void client.invalidateQueries({ queryKey: ['store', 'playlists'] });
    },
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">재생 목록</h1>
        <p className="mt-1 text-sm text-gray-700">
          여러 상품의 공급자 영상을 묶어 매장 화면에서 차례로 틉니다. 게시한 목록만 매장 화면
          주소에서 재생됩니다. 공급자가 영상을 내리면 그 영상은 재생하지 않습니다.
        </p>
      </div>
      <form
        className="flex flex-wrap items-end gap-2 rounded-2xl border border-gray-200 bg-white p-5"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (name.trim()) create.mutate(name.trim());
        }}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor="new-playlist" className="block text-sm font-medium">
            새 재생 목록 이름
          </label>
          <input
            id="new-playlist"
            className={input}
            maxLength={100}
            placeholder="예: 입구 모니터"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          disabled={create.isPending || !name.trim()}
        >
          만들기
        </button>
      </form>
      {create.isError && <Notice tone="error">{errorText(create.error)}</Notice>}

      {playlists.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {playlists.isError && <Notice tone="error">{errorText(playlists.error)}</Notice>}
      {playlists.data && playlists.data.length === 0 && (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
          아직 재생 목록이 없습니다.
        </p>
      )}
      {playlists.data && playlists.data.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {playlists.data.map((p) => (
            <PlaylistEditor key={`${p.id}:${p.name}`} playlist={p} />
          ))}
        </ul>
      )}
    </div>
  );
}
