import { useState } from 'react';
import { api } from '../api';
import { Badge, DataTable, ListWorkspace, listState, useListQuery, useLoad } from '../ui';
import { PublicLayout } from './PublicSite';

/** 매장 찾기 결과 한 줄(서버 StoreHit 과 같은 모양: 홈페이지에 공개한 값만) */
interface StoreHit {
  service: string;
  name: string;
  title: string;
  intro: string;
  address: string;
  products: string[];
  homeUrl: string;
  inquiryUrl: string;
}

/**
 * 공동 매장 찾기(O4O Retail·retailtok): 두 서비스의 공개 매장을 매장명·홈페이지 소개·공개 주소·공개 상품명으로 찾는다.
 * 로그인 없이 찾고, 홈페이지·문의는 그 매장이 속한 서비스의 주소로 간다(문의는 그 서비스의 로그인·가입을 그대로 쓴다).
 */
export function FindStoresPage({ signedIn }: { signedIn: boolean }) {
  const [query, setQuery] = useListQuery('find', { q: '' });
  const [text, setText] = useState(query.q);
  const q = query.q.trim();
  const ready = q.length >= 2;
  const list = useLoad(() => (ready ? api<{ stores: StoreHit[]; peerFailed: boolean }>(`/api/public/find?q=${encodeURIComponent(q)}`) : Promise.resolve(null)), [q]);
  const rows = list.data?.stores ?? [];
  return (
    <PublicLayout signedIn={signedIn}>
      <section className="pub-section">
        <ListWorkspace
          title="매장 찾기"
          level={1}
          {...listState(list)}
          loading={ready && list.loading && !list.data && !list.error}
          isEmpty={!rows.length}
          filterActive={ready}
          emptyMessage="매장 이름, 상품, 지역(동네 이름)으로 찾아 보세요. O4O Retail 과 retailtok 의 공개 매장을 함께 찾습니다."
          noResultsMessage="검색 결과가 없습니다. 매장에서 취급하는 모든 상품이 등록되어 있지는 않습니다. 지역이나 다른 상품명으로 매장을 찾아 문의해 보세요."
          aside={ready && list.data ? `${rows.length}곳` : undefined}
          filters={
            <form
              className="form-inline"
              onSubmit={(e) => {
                e.preventDefault();
                setQuery({ q: text.trim() });
              }}
            >
              <input type="search" value={text} minLength={2} maxLength={50} placeholder="예: 보리차, 유기농, 해운대" aria-label="찾을 말(2~50자)" onChange={(e) => setText(e.target.value)} />
              <button type="submit" className="btn btn-primary" disabled={text.trim().length < 2}>
                찾기
              </button>
            </form>
          }
        >
          {list.data?.peerFailed && <p className="note note-warn">일부 서비스의 매장을 불러오지 못했습니다. 잠시 뒤 다시 찾아 주세요.</p>}
          {rows.length > 0 && <p className="muted small">상품 이름은 매장 홈페이지에 공개한 상품입니다. 재고·가격은 매장에 문의해 주세요.</p>}
          <DataTable
            caption="찾은 매장"
            rows={rows}
            rowKey={(r) => r.homeUrl}
            columns={[
              {
                key: 'name',
                header: '매장',
                cell: (r) => (
                  <div className="find-store">
                    <a href={r.homeUrl}>
                      <strong>{r.name}</strong>
                    </a>
                    {r.title !== r.name && <span className="muted small"> {r.title}</span>}
                    {r.intro && <p className="find-intro small">{r.intro}</p>}
                  </div>
                ),
              },
              { key: 'address', header: '지역', cell: (r) => r.address || <span className="muted">-</span> },
              { key: 'service', header: '서비스', cell: (r) => <Badge>{r.service}</Badge> },
              { key: 'products', header: '관련 공개 상품', cell: (r) => (r.products.length ? r.products.join(', ') : <span className="muted">-</span>) },
            ]}
            menu={(r) => ({
              name: r.name,
              inline: { label: '문의하기', onClick: () => window.location.assign(r.inquiryUrl) },
              actions: [{ label: '홈페이지 열기', onClick: () => window.location.assign(r.homeUrl) }],
            })}
          />
        </ListWorkspace>
      </section>
    </PublicLayout>
  );
}
