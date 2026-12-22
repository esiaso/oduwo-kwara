import type { ReactNode } from 'react';
import { MeProvider } from '@/components/me';
import { Shell } from '@/components/shell';

export default function MainLayout({ children }: { children: ReactNode }) {
  return (
    <MeProvider>
      <Shell>{children}</Shell>
    </MeProvider>
  );
}
