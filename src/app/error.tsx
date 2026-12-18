'use client';

import Link from 'next/link';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F8F7F4] p-6 text-[#111318]">
      <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-red-700">
          Application Recovery
        </p>
        <h1 className="mt-2 text-xl font-bold">Something went wrong</h1>
        <p className="mt-2 text-sm text-slate-600">
          An unexpected error occurred while rendering this view. No credentials or internal stack details are shown.
        </p>
        {error?.digest && (
          <p className="mt-2 font-mono text-[11px] text-slate-500">Reference: {error.digest}</p>
        )}
        <div className="mt-6 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="min-h-[44px] rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E222B]"
          >
            Try Again
          </button>
          <Link
            href="/"
            className="min-h-[44px] inline-flex items-center rounded-lg border border-[#D8D1C0] bg-white px-4 py-2 text-xs font-semibold text-[#111318] hover:border-[#C59B38]"
          >
            Dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
