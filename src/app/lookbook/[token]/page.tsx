import { notFound } from 'next/navigation';
import BrandMark from '@/components/BrandMark';
import { lookbookView, resolveLookbook } from '@/modules/lookbook/service';
import HeartButton from './heart-button';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

export default async function PublicLookbook({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const lb = await resolveLookbook(token);
  if (!lb) notFound();
  const people = await lookbookView(lb.id);
  return (
    <main className="mx-auto max-w-5xl space-y-5 p-5">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5DFD1] pb-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-[#9C7324]">{lb.campaign}</p>
          <h1 className="mt-1 text-2xl font-bold text-[#111318]">{lb.title}</h1>
          <p className="text-sm text-slate-500">Tap the heart on the people you would like us to book.</p>
        </div>
        <BrandMark size="sm" />
      </header>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {people.map(p => (
          <div key={p.id} className="overflow-hidden rounded-xl border bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.photo ? <img src={p.photo} alt={p.name} className="aspect-[3/4] w-full object-cover" /> : <div className="aspect-[3/4] bg-slate-100" />}
            <div className="space-y-1 p-3 text-sm"><div className="flex items-center justify-between"><b>{p.name}</b><HeartButton token={token} talentId={p.id} initial={p.picked} /></div>
              <div className="text-slate-500">{p.height ? `${p.height} cm` : ''} {p.languages.join(', ')}</div>{p.brands.length > 0 && <div className="text-xs text-slate-500">{p.brands.join(', ')}</div>}</div>
          </div>))}
      </div>
    </main>
  );
}

