export default function BarChart({ data, unit = '' }: { data: Array<{ label: string; value: number }>; unit?: string }) {
  if (!data.length) return <p className="text-sm text-slate-500">No data yet.</p>;
  const max = Math.max(...data.map(d => d.value), 1);
  const w = 28, gap = 6, h = 110;
  return (
    <svg viewBox={`0 0 ${data.length * (w + gap)} ${h + 22}`} className="w-full max-w-xl" role="img" aria-label="Bar chart">
      {data.map((d, i) => {
        const bh = Math.max(2, (d.value / max) * h);
        return (
          <g key={d.label} transform={`translate(${i * (w + gap)},0)`}>
            <rect y={h - bh} width={w} height={bh} rx={3} fill="#0f172a"><title>{`${d.label}: ${d.value}${unit}`}</title></rect>
            <text x={w / 2} y={h + 14} textAnchor="middle" fontSize="9" fill="#64748b">{d.label.slice(0, 2)}</text>
          </g>
        );
      })}
    </svg>
  );
}

