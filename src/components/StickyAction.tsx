"use client";
import Link from 'next/link';

/** Bottom action bar on phones only. The page needs a <div className="h-24 md:hidden" /> spacer at the end. */
export default function StickyAction({ href, label, hint }: { href: string; label: string; hint?: string }) {
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E5DFD1] bg-[#F8F7F4]/95 px-4 pt-3 backdrop-blur print:hidden md:hidden"
      style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
    >
      {hint && <p className="mb-2 text-center text-xs text-slate-500">{hint}</p>}
      <Link
        href={href as any}
        className="block rounded-xl bg-[#111318] p-4 text-center text-base font-medium text-white active:bg-[#C59B38]"
      >
        {label}
      </Link>
    </div>
  );
}
