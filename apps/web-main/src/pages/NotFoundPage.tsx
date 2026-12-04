import { AuthCard, TextLink } from '@o4o-retail/web-shared/ui';

export function NotFoundPage() {
  return (
    <AuthCard title="페이지를 찾을 수 없습니다">
      <p className="text-sm text-gray-700">
        주소를 확인해 주세요. <TextLink to="/">처음으로</TextLink>
      </p>
    </AuthCard>
  );
}
