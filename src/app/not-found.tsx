import Link from 'next/link';
import BrandMark from '@/components/BrandMark';

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F8F7F4] p-6 text-[#111318]">
      <div className="w-full max-w-md rounded-2xl border border-[#E5DFD1] bg-white p-8 text-center shadow-sm">
        <div className="flex justify-center">
          <BrandMark size="md" />
        </div>
        <p className="mt-5 text-xs font-semibold uppercase tracking-[0.2em] text-[#8E6A1E]">
          404 · Route Not Found
        </p>
        <h1 className="mt-2 text-xl font-bold">This page could not be found</h1>
        <p className="mt-2 text-sm text-slate-600">
          The campaign, portal link, or workspace route you requested does not exist or has been removed.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            href="/"
            className="min-h-[44px] inline-flex items-center rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E222B]"
          >
            Return to Dashboard
          </Link>
          <Link
            href="/login"
            className="min-h-[44px] inline-flex items-center rounded-lg border border-[#D8D1C0] bg-white px-4 py-2 text-xs font-semibold text-[#111318] hover:border-[#C59B38]"
          >
            Sign In
          </Link>
        </div>
      </div>
    </main>
  );
}
