import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { CONTENT_ERROR_MESSAGES, addPlaylistVideo, listPlaylists } from '@/lib/content';

/** 공급자 영상을 내 매장 재생 목록에 넣는다. */
export function AddToPlaylist({
  offerId,
  mediaId,
  videoName,
}: {
  offerId: string;
  mediaId: string;
  videoName: string;
}) {
  const client = useQueryClient();
  const playlists = useQuery({
    queryKey: ['store', 'playlists'],
    queryFn: listPlaylists,
    retry: false,
  });
  const [target, setTarget] = useState('');
  const add = useMutation({
    mutationFn: (playlistId: string) => addPlaylistVideo(playlistId, { offerId, mediaId }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['store', 'playlists'] }),
  });

  if (!playlists.data) return null;
  if (playlists.data.length === 0) {
    return (
      <p className="text-sm text-gray-700">
        <Link to="/playlists" className="font-medium text-brand-700 underline">
          재생 목록
        </Link>
        을 만들면 여러 상품 영상을 묶어 매장 화면에 틀 수 있습니다.
      </p>
    );
  }
  const selected = target || playlists.data[0].id;
  const selectId = `playlist-${mediaId}`;
  return (
    <div className="space-y-1">
      <label htmlFor={selectId} className="sr-only">
        {videoName} 넣을 재생 목록
      </label>
      <div className="flex flex-wrap gap-2">
        <select
          id={selectId}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3 text-sm"
          value={selected}
          onChange={(e) => setTarget(e.target.value)}
        >
          {playlists.data.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-800 hover:border-brand-500 disabled:opacity-50"
          disabled={add.isPending}
          aria-label={`${videoName} 재생 목록에 넣기`}
          onClick={() => add.mutate(selected)}
        >
          재생 목록에 넣기
        </button>
      </div>
      {add.isSuccess && <p className="text-sm text-green-700">넣었습니다.</p>}
      {add.isError && (
        <p className="text-sm text-red-700">
          {authErrorOf(add.error, CONTENT_ERROR_MESSAGES).message}
        </p>
      )}
    </div>
  );
}
