'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { Block, Product, Theme } from '@/lib/marketing/types';

export interface Asset { id: string; name: string; url: string; alt: string | null; mime: string; width: number | null; height: number | null; folder: string }
export interface Resources {
  lists: { id: string; name: string }[]; segments: { id: string; name: string }[]; tags: string[]; fields: { key: string; label: string; type: string; options: string[] }[]; products: Product[]; assets: Asset[]; savedBlocks: { id: string; name: string; block: Block }[];
  forms: { id: string; name: string; kind: string; status: string; slug: string }[]; voices: { id: string; name: string; is_default: boolean }[]; campaigns: { id: string; name: string; status: string }[]; journeys: { id: string; name: string; status: string }[];
  brand: Partial<Theme> & { logo_url?: string }; currency: string; company: string; timezone: string; workspaceSlug: string; connected: string[]; aiImages: boolean; canEdit: boolean;
}
const Context = createContext<Resources | null>(null);
export const ResourcesProvider = ({ value, children }: { value: Resources; children: ReactNode }) => <Context.Provider value={value}>{children}</Context.Provider>;
export function useResources(): Resources {
  const value = useContext(Context);
  if (!value) throw new Error('ResourcesProvider is missing');
  return value;
}
