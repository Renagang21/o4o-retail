import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HomePage } from './HomePage';

vi.mock('@/lib/api', () => ({
  fetchHealth: vi
    .fn()
    .mockResolvedValue({ status: 'alive', environment: 'test', version: '0.0.0' }),
}));

describe('HomePage', () => {
  it('O4O API 상태를 보여 준다', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <HomePage />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('alive · test · 0.0.0')).toBeInTheDocument();
  });
});
