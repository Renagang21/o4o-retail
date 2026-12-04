import { createContext, useContext } from 'react';
import type { SupplierProfile } from '@/lib/supplier';

export const SUPPLIER_STATE_KEY = ['supplier', 'state'] as const;

export const SupplierContext = createContext<SupplierProfile | null>(null);

/** 게이트 안쪽 화면의 공급자. 게이트 밖에서 부르면 오류. */
export function useSupplier(): SupplierProfile {
  const supplier = useContext(SupplierContext);
  if (!supplier) throw new Error('useSupplier must be used inside SupplierGate');
  return supplier;
}
