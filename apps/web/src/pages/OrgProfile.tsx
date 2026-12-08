import { useEffect, useState } from "react";
import { api, type MembershipView } from "../api";
import { ErrorNote, Section, useAction, useLoad } from "../ui";

interface Profile {
  name: string;
  kind: string;
  bizNo: string | null;
  ceoName: string | null;
  phone: string | null;
  address: string | null;
  businessHours: string | null;
}

const fields: {
  key: keyof Omit<Profile, "kind">;
  label: string;
  hint: string;
  max: number;
  inputMode?: "numeric" | "tel";
}[] = [
  {
    key: "name",
    label: "상호(사업체 이름)",
    hint: "화면·발주·공개 홈페이지에 보이는 이름",
    max: 120,
  },
  {
    key: "bizNo",
    label: "사업자등록번호",
    hint: "숫자 10자리. 운영자가 참여 승인 때 확인합니다",
    max: 12,
    inputMode: "numeric",
  },
  { key: "ceoName", label: "대표자", hint: "", max: 50 },
  {
    key: "phone",
    label: "전화",
    hint: "매장: 공급자 배송 연락용, 매장 홈페이지(공개)에도 보입니다",
    max: 30,
    inputMode: "tel",
  },
  {
    key: "address",
    label: "주소",
    hint: "매장: 발주 배송지(보낼 때의 주소가 발주에 남음), 매장 홈페이지(공개)에도 보입니다",
    max: 200,
  },
  {
    key: "businessHours",
    label: "영업시간",
    hint: "예: 평일 10:00~20:00, 일요일 휴무 — 매장 홈페이지(공개)에 보입니다",
    max: 200,
  },
];

/** 사업체 정보: 경영자·관리자가 고친다 */
export function OrgProfile({ m }: { m: MembershipView }) {
  const data = useLoad(
    () => api<Profile>("/api/org/profile", { org: m.orgId }),
    [m.orgId],
  );
  const [form, setForm] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const save = useAction();
  useEffect(() => {
    if (data.data)
      setForm(
        Object.fromEntries(fields.map((f) => [f.key, data.data![f.key] ?? ""])),
      );
  }, [data.data]);
  return (
    <div className="stack">
      <Section title="사업체 정보">
        <ErrorNote error={data.error} loads={[data]} />
        {m.kind === "store" ? (
          <p className="note small" role="note">
            주소·전화·영업시간은 매장 홈페이지를 켜 두면 누구나 볼 수 있는
            ‘찾아오는 길’에 나옵니다. 보이지 않게 하려면 그 칸을 비워 두세요.
            사업자등록번호·대표자는 공개하지 않고 운영자만 봅니다.
          </p>
        ) : (
          <p className="note small" role="note">
            이 정보는 공개 화면에 나오지 않습니다. 운영자가 참여 승인 때
            확인합니다.
          </p>
        )}
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            setSaved(false);
            void save
              .run(() =>
                api("/api/org/profile", {
                  method: "POST",
                  org: m.orgId,
                  body: form,
                }),
              )
              .then(async (ok) => {
                if (ok) {
                  setSaved(true);
                  await data.reload();
                }
              });
          }}
        >
          {/* 저장된 값을 불러오기 전에는 입력을 막는다(늦게 온 값이 입력을 덮지 않게) */}
          <fieldset className="plain" disabled={!data.data}>
            {fields.map((f) => (
              <label key={f.key}>
                {f.label}
                <input
                  value={form[f.key] ?? ""}
                  maxLength={f.max}
                  inputMode={f.inputMode}
                  required={f.key === "name"}
                  onChange={(e) =>
                    setForm({ ...form, [f.key]: e.target.value })
                  }
                />
                {f.hint && <small className="muted">{f.hint}</small>}
              </label>
            ))}
          </fieldset>
          <ErrorNote error={save.error} />
          <div className="row-actions">
            <button
              className="btn btn-primary"
              disabled={save.busy || !data.data}
            >
              저장
            </button>
            {saved && (
              <span className="small muted" role="status">
                저장했습니다.
              </span>
            )}
          </div>
        </form>
        {m.kind === "store" && !data.data?.address && data.data && (
          <p className="note note-warn">
            주소가 비어 있으면 공급자가 발주를 받아도 배송지를 알 수 없습니다.
            발주 전에 주소와 전화를 적어 주세요.
          </p>
        )}
      </Section>
    </div>
  );
}
