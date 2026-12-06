import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { authErrorOf } from '@o4o-retail/web-shared/auth';
import { useSession } from '@o4o-retail/web-shared/session';
import { siteUrl } from '@o4o-retail/web-shared/site';
import type { LegalProfile } from '@o4o-retail/web-shared/siteInfo';
import { AuthCard, Notice } from '@o4o-retail/web-shared/ui';
import { canManageOperators } from '@/lib/staff';
import {
  FIELD_GROUPS,
  formProblems,
  SITE_SETTINGS_ERROR_MESSAGES,
  getLegalProfile,
  saveLegalProfile,
  toForm,
  type LegalProfileForm,
} from '@/lib/siteSettings';

const errorText = (error: unknown) => authErrorOf(error, SITE_SETTINGS_ERROR_MESSAGES).message;
const input = 'block min-h-11 w-full min-w-0 rounded-lg border border-gray-300 px-3';

function SettingsForm({ initial, editable }: { initial: LegalProfile | null; editable: boolean }) {
  const client = useQueryClient();
  const [form, setForm] = useState<LegalProfileForm>(() => toForm(initial));
  const save = useMutation({
    mutationFn: (value: LegalProfileForm) => saveLegalProfile(value),
    onSuccess: (saved) => client.setQueryData(['admin', 'legal-profile'], saved),
  });
  const problems = formProblems(form);

  return (
    <form
      className="space-y-6"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (problems.length === 0) save.mutate(form);
      }}
    >
      {FIELD_GROUPS.map((group) => (
        <fieldset
          key={group.title}
          className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5"
        >
          <legend className="px-1 font-semibold text-gray-900">{group.title}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {group.fields.map((field) => (
              <div key={field.key} className={`space-y-1 ${field.long ? 'sm:col-span-2' : ''}`}>
                <label htmlFor={`f-${field.key}`} className="block text-sm font-medium">
                  {field.label}
                </label>
                {field.long ? (
                  <textarea
                    id={`f-${field.key}`}
                    className={`${input} py-2`}
                    rows={3}
                    maxLength={field.max}
                    disabled={!editable}
                    value={form[field.key]}
                    onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}
                  />
                ) : (
                  <input
                    id={`f-${field.key}`}
                    className={input}
                    maxLength={field.max}
                    disabled={!editable}
                    value={form[field.key]}
                    onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}
                  />
                )}
                {field.hint && <p className="text-xs text-gray-600">{field.hint}</p>}
              </div>
            ))}
          </div>
        </fieldset>
      ))}
      {problems.map((p) => (
        <Notice key={p} tone="error">
          {p}
        </Notice>
      ))}
      {save.isError && <Notice tone="error">{errorText(save.error)}</Notice>}
      {save.isSuccess && (
        <Notice tone="success">
          저장했습니다. 바닥글 · 이용 안내에 바로 보입니다.{' '}
          <a
            className="font-medium underline"
            href={`${siteUrl()}/guide`}
            target="_blank"
            rel="noreferrer"
          >
            이용 안내 열기
          </a>
        </Notice>
      )}
      {editable && (
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          disabled={save.isPending || problems.length > 0}
        >
          저장
        </button>
      )}
    </form>
  );
}

/** 사이트 정보 — 바닥글에 보이는 사업자 정보 · 고객센터. 화장품 Admin 만 고친다(운영자는 보기만). */
export function SiteSettingsPage() {
  const { user } = useSession();
  const editable = canManageOperators(user);
  const profile = useQuery({
    queryKey: ['admin', 'legal-profile'],
    queryFn: getLegalProfile,
    retry: false,
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">사이트 정보</h1>
        <p className="mt-1 text-sm text-gray-700">
          K-Cosmetics 화면(대표 · 매장 · 공급자) 바닥글과 이용 안내에 보이는 사업자 정보 ·
          고객센터입니다. 비운 칸은 화면에 나오지 않습니다. 화장품 서비스 몫으로 따로 저장되며
          o4o-약국 정보와 섞이지 않습니다.
        </p>
      </div>
      {!editable && <Notice>화장품 Admin 만 바꿀 수 있습니다. 지금은 보기만 합니다.</Notice>}
      {profile.isPending && <p className="text-sm text-gray-700">불러오는 중…</p>}
      {profile.isError && (
        <AuthCard title="사이트 정보">
          <Notice tone="error">{errorText(profile.error)}</Notice>
        </AuthCard>
      )}
      {profile.isSuccess && <SettingsForm initial={profile.data} editable={editable} />}
    </div>
  );
}
