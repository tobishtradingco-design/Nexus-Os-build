"use client";
export default function PrintButton() {
  return <button onClick={() => window.print()} className="rounded bg-slate-900 px-3 py-1 text-sm text-white print:hidden">Print labels</button>;
}

