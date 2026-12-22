import type { ReactNode } from 'react';

export default function EntryLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-8">
      <div className="rounded-xl border border-line bg-card p-5 sm:p-7">{children}</div>
    </main>
  );
}
