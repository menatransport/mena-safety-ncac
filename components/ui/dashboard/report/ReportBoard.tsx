'use client';

import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { BarChart3, Maximize2, Table2, X } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CaseDrilldownFilter,
  IncidentAnalytics,
  fmtInt,
  fmtMoney,
  fmtMoneyShort,
  fmtTrendLabel,
} from '@/lib/incidentAnalytics';
import { IncidentMonthly, STATUS_KEYS, STATUS_META, STATUS_RAW, StatusKey } from '@/lib/incidentMonthly';
import { InfoTooltip, useChartTheme, useSurface } from '../analytics/ui';

/**
 * แดชบอร์ดหน้าเดียว NC / AC — โครงเดียวกับ TurnOver ของ hr-service (Bew 15 ธ.ค. 2569)
 *
 * · แถบ KPI กลุ่มสี + ช่องกราฟใน grid 4 คอลัมน์ 2 แถว (จอ 1080p แทบไม่ต้องเลื่อน)
 * · ทุกช่องสลับ กราฟ | ตาราง ได้เอง หรือสลับทั้งหน้าจากแถบหัว — ช่องที่เปิดเป็นตารางขยายเต็มแถว
 * · ปุ่ม ⤢ / กดชื่อช่อง = เปิดกล่องขยาย (กราฟสูงขึ้น) · กดแท่ง/ช่อง heatmap = รายการเคส
 */

export type View = 'chart' | 'table';
export const ViewCtx = createContext<{ view: View; stamp: number }>({ view: 'chart', stamp: 0 });
/** true = วาดในกล่องขยาย (กราฟสูงกว่า) */
const BigCtx = createContext(false);

/** หัวช่องเป็นเทาทั้งหมด (Bew 15 ธ.ค. 2569) */
export const TONE = {
  volume: '#44403c',
  severity: '#44403c',
  closing: '#44403c',
  cost: '#44403c',
  heat: '#44403c',
  aging: '#44403c',
  neutral: '#44403c',
} as const;

/**
 * ชุดสีในกราฟแบบ minimal (Bew 15 ธ.ค. 2569) — เทาอุ่นเป็นพื้น ส้มอ่อนเฉพาะสิ่งที่ต้องจับตา
 * (Pending / ความรุนแรงสูง / ค้างนาน) · light | dark
 */
const INK = {
  muted: ['#d6d3d1', '#57534e'],
  base: ['#a8a29e', '#78716c'],
  soft: ['#fdba74', '#c2410c'],
  accent: ['#fb923c', '#f97316'],
  strong: ['#c2410c', '#fb923c'],
  line: ['#44403c', '#e7e5e4'],
} as const;
const ink = (k: keyof typeof INK, isDark: boolean) => INK[k][isDark ? 1 : 0];

type LabelProps = { x?: number | string; y?: number | string; width?: number | string; height?: number | string; value?: unknown };

/**
 * ตัวเลขในแท่ง (Bew 15 ธ.ค. 2569: แสดงตัวเลขบนกราฟ) — วาดเฉพาะเมื่อช่องกว้าง/สูงพอ ไม่งั้นตัวเลขซ้อนกันอ่านไม่ออก
 * `vertical` = แท่งแนวนอน (layout="vertical") วัดจากความกว้างแทนความสูง
 */
const inside = (color: string, vertical = false) =>
  function InsideLabel({ x, y, width, height, value }: LabelProps) {
    const [nx, ny, w, h, v] = [Number(x), Number(y), Number(width), Number(height), Number(value)];
    if (!v || (vertical ? w < 18 : h < 13 || w < 14)) return null;
    return (
      <text x={nx + w / 2} y={ny + h / 2} fill={color} fontSize={10} fontWeight={600} textAnchor="middle" dominantBaseline="central">
        {fmtInt(v)}
      </text>
    );
  };
export type Tone = keyof typeof TONE;

export type Drill = (title: string, filter: CaseDrilldownFilter, month?: string, subtitle?: string) => void;

// ============================================================
// ชิ้นส่วนพื้นฐาน
// ============================================================
export function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
  iconOnly,
}: {
  value: T;
  options: readonly { value: T; label: string; icon?: typeof BarChart3 }[];
  onChange: (v: T) => void;
  label: string;
  iconOnly?: boolean;
}) {
  return (
    <span role="radiogroup" aria-label={label} className="inline-flex rounded-md bg-white/10 p-0.5 ring-1 ring-white/20 ring-inset">
      {options.map((o) => {
        const Icon = o.icon;
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.label}
            onClick={() => onChange(o.value)}
            className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-semibold transition-colors ${
              on ? 'bg-white text-stone-900 shadow-sm' : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden /> : null}
            {iconOnly && Icon ? <span className="sr-only">{o.label}</span> : o.label}
          </button>
        );
      })}
    </span>
  );
}

export const VIEW_OPTS = [
  { value: 'chart', label: 'กราฟ', icon: BarChart3 },
  { value: 'table', label: 'ตาราง', icon: Table2 },
] as const;

export function KpiGroup({
  tone,
  title,
  items,
}: {
  tone: Tone;
  title: string;
  items: { label: string; value: string; unit?: string; hint?: string; alert?: boolean; onClick?: () => void }[];
}) {
  const s = useSurface();
  return (
    <div className="flex min-w-0 flex-col">
      <p className="px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-white/90" style={{ background: TONE[tone] }}>
        {title}
      </p>
      <div className={`grid flex-1 gap-px ${s.isDark ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((x) => {
          const Tag = x.onClick ? 'button' : 'div';
          return (
            <Tag
              key={x.label}
              type={x.onClick ? 'button' : undefined}
              onClick={x.onClick}
              title={x.hint ?? (x.onClick ? 'กดเพื่อดูรายการเคส' : undefined)}
              className={`flex min-w-0 flex-col justify-between gap-1 px-2.5 py-1.5 text-left ${s.isDark ? 'bg-slate-900' : 'bg-white'} ${
                x.onClick ? (s.isDark ? 'cursor-pointer hover:bg-slate-800' : 'cursor-pointer hover:bg-slate-50') : ''
              }`}
            >
              <span className={`truncate text-[11px] font-medium leading-tight ${s.muted}`}>{x.label}</span>
              <span className="flex items-baseline gap-1">
                <span
                  className={`text-xl font-bold leading-none tabular-nums ${
                    x.alert ? (s.isDark ? 'text-rose-400' : 'text-rose-600') : s.heading
                  }`}
                >
                  {x.value}
                </span>
                {x.unit ? <span className={`text-[10.5px] ${s.faint}`}>{x.unit}</span> : null}
              </span>
            </Tag>
          );
        })}
      </div>
    </div>
  );
}

/** กรอบช่องกราฟ — หัวสี + สลับ กราฟ | ตาราง + ปุ่มขยาย */
export function Tile({
  title,
  tone,
  help,
  wide,
  full,
  extra,
  chart,
  table,
  foot,
}: {
  title: string;
  tone: Tone;
  help?: string;
  /** กว้าง 2 คอลัมน์ในมุมมองกราฟ */
  wide?: boolean;
  /** เต็มแถวเสมอ */
  full?: boolean;
  extra?: ReactNode;
  chart: ReactNode;
  table: ReactNode;
  foot?: ReactNode;
}) {
  const s = useSurface();
  const page = useContext(ViewCtx);
  const [own, setOwn] = useState<{ view: View; stamp: number } | null>(null);
  const [focus, setFocus] = useState<View | null>(null);
  const view = own && own.stamp === page.stamp ? own.view : page.view;
  const span = view === 'table' || full ? 'md:col-span-2 xl:col-span-4' : wide ? 'md:col-span-2' : '';

  useEffect(() => {
    if (!focus) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFocus(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focus]);

  const head = (inModal: boolean) => (
    <div className="flex items-center gap-2 px-2.5 py-1.5 text-white" style={{ background: TONE[tone] }}>
      <h3 className="min-w-0 truncate text-[12.5px] font-bold">
        {inModal ? (
          title
        ) : (
          <button type="button" onClick={() => setFocus(view)} title={`${title} — กดเพื่อดูแบบขยาย`} className="truncate text-left hover:underline hover:underline-offset-2">
            {title}
          </button>
        )}
      </h3>
      {help ? (
        <span className="text-white/80 [&_button]:!text-white/80">
          <InfoTooltip text={help} />
        </span>
      ) : null}
      <span className="flex-1" />
      {extra}
      <Seg
        label="มุมมอง"
        value={inModal ? (focus ?? view) : view}
        options={VIEW_OPTS}
        onChange={(v) => (inModal ? setFocus(v) : setOwn({ view: v, stamp: page.stamp }))}
        iconOnly={!inModal}
      />
      {inModal ? (
        <button type="button" onClick={() => setFocus(null)} aria-label="ปิด" className="grid size-7 place-items-center rounded-md text-white/80 ring-1 ring-white/20 ring-inset hover:bg-white/15 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      ) : (
        <button type="button" onClick={() => setFocus(view)} aria-label={`ขยาย ${title}`} title="ขยายดู" className="grid size-7 flex-none place-items-center rounded-md text-white/80 ring-1 ring-white/20 ring-inset hover:bg-white/15 hover:text-white">
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );

  return (
    <section aria-label={title} className={`${span} flex min-w-0 flex-col overflow-hidden rounded-xl border shadow-sm ${s.panel}`}>
      {head(false)}
      <div className="flex-1">{view === 'chart' ? <div className="px-2.5 pb-1.5 pt-2">{chart}</div> : table}</div>
      {foot ? <p className={`border-t px-2.5 py-1 text-[11px] ${s.divider} ${s.faint}`}>{foot}</p> : null}

      {focus ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setFocus(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[90vh] w-full max-w-[1400px] flex-col overflow-hidden rounded-xl border shadow-2xl ${s.panel}`}
          >
            {head(true)}
            <div className="overflow-auto">
              <BigCtx.Provider value>{focus === 'chart' ? <div className="p-4">{chart}</div> : table}</BigCtx.Provider>
            </div>
            {help ? <p className={`border-t px-4 py-2 text-xs ${s.divider} ${s.muted}`}>{help}</p> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

const useH = (base = 180) => (useContext(BigCtx) ? Math.max(380, base * 2) : base);

/** ตาราง — หัวเทา คอลัมน์แรกติดซ้าย */
function Table({ head, rows, foot }: { head: ReactNode[]; rows: ReactNode[][]; foot?: ReactNode[] }) {
  const s = useSurface();
  const cell = `border px-2 py-1 ${s.divider}`;
  return (
    <div className="overflow-x-auto">
      <table className={`w-full border-collapse text-[12px] tabular-nums ${s.body}`}>
        <thead>
          <tr className={s.isDark ? 'bg-stone-800 text-stone-200' : 'bg-stone-100 text-stone-700'}>
            {head.map((h, i) => (
              <th key={i} className={`${cell} whitespace-nowrap font-semibold ${i === 0 ? 'sticky left-0 text-left ' + (s.isDark ? 'bg-stone-800' : 'bg-stone-100') : 'text-right'}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri} className={s.rowHover}>
              {r.map((c, ci) => (
                <td key={ci} className={`${cell} whitespace-nowrap ${ci === 0 ? `sticky left-0 text-left font-medium ${s.isDark ? 'bg-slate-900' : 'bg-white'}` : 'text-right'}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {foot ? (
          <tfoot>
            <tr className={`font-bold ${s.isDark ? 'bg-orange-950/50 text-stone-100' : 'bg-orange-50 text-stone-900'}`}>
              {foot.map((c, ci) => (
                <td key={ci} className={`${cell} whitespace-nowrap ${ci === 0 ? `sticky left-0 text-left ${s.isDark ? 'bg-orange-950' : 'bg-orange-50'}` : 'text-right'}`}>
                  {c}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

const monthLabel = (key: string) => fmtTrendLabel(key, 'month');
const pctText = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(0)}%` : '—');

function Legend({ items }: { items: { label: string; color: string }[] }) {
  const s = useSurface();
  return (
    <div className={`flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] ${s.muted}`}>
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

// ============================================================
// 1) สถานะเคสรายเดือน
// ============================================================
export function StatusMonthlyTile({ monthly, onDrill }: { monthly: IncidentMonthly; onDrill: Drill }) {
  const c = useChartTheme();
  const color = (k: StatusKey) => (c.isDark ? STATUS_META[k].colorDark : STATUS_META[k].color);
  const rows = monthly.months.map((m) => ({ ...m, label: monthLabel(m.key) }));
  const sum = (k: StatusKey | 'total') => monthly.months.reduce((a, m) => a + m[k], 0);
  const active = sum('total') - sum('voided');

  return (
    <Tile
      title="สถานะเคสรายเดือน"
      tone="closing"
      wide
      help="แท่ง = จำนวนเคสที่บันทึกในเดือนนั้น แยกตามสถานะปัจจุบัน (Pending รวม Completed Investigate ที่ยังไม่ปิดเคส) · เส้น = % Completed (Completed ÷ เคสที่ไม่ Voided) · กดแท่งเพื่อดูรายการเคสของเดือน/สถานะนั้น"
      foot={monthly.truncated_months.length ? `เดือน ${monthly.truncated_months.map(monthLabel).join(', ')} มีเคสเกิน 500 — ตัวเลขนับไม่ครบ` : undefined}
      chart={
        <>
          <Legend items={[...STATUS_KEYS.map((k) => ({ label: STATUS_META[k].label, color: color(k) })), { label: '% Completed (เส้น · ตัวเลขใต้เดือน)', color: ink('line', c.isDark) }]} />
          <div style={{ height: useH(190) }}>
            <ResponsiveContainer>
              <ComposedChart data={rows} barCategoryGap="28%" margin={{ top: 16, right: 4, left: -18, bottom: 0 }}>
                <CartesianGrid stroke={c.grid} strokeDasharray="2 4" vertical={false} />
                <XAxis
                  dataKey="label"
                  axisLine={{ stroke: c.axis }}
                  tickLine={false}
                  height={34}
                  interval={0}
                  tick={({ x, y, index }: { x: number | string; y: number | string; index: number }) => (
                    <g transform={`translate(${x},${y})`}>
                      <text dy={10} textAnchor="middle" fill={c.tick} fontSize={10.5}>
                        {rows[index]?.label}
                      </text>
                      <text dy={24} textAnchor="middle" fill={ink('line', c.isDark)} fontSize={10.5} fontWeight={700}>
                        {rows[index] ? `${rows[index].closed_pct.toFixed(0)}%` : ''}
                      </text>
                    </g>
                  )}
                />
                <YAxis yAxisId="n" tick={{ fill: c.tick, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <YAxis yAxisId="p" orientation="right" domain={[0, 100]} tick={{ fill: c.tick, fontSize: 11 }} axisLine={false} tickLine={false} unit="%" width={36} />
                <Tooltip
                  contentStyle={c.tooltip}
                  cursor={{ fill: c.isDark ? 'rgba(148,163,184,.08)' : 'rgba(15,23,42,.04)' }}
                  formatter={(v, name) => (name === '% Completed' ? [`${v}%`, name] : [fmtInt(Number(v)), name])}
                />
                {STATUS_KEYS.map((k, i) => (
                  <Bar
                    key={k}
                    yAxisId="n"
                    dataKey={k}
                    name={STATUS_META[k].label}
                    stackId="s"
                    fill={color(k)}
                    radius={i === STATUS_KEYS.length - 1 ? [3, 3, 0, 0] : 0}
                    cursor="pointer"
                    onClick={(d: { payload?: { key: string; label: string } }) =>
                      d.payload && onDrill(`${STATUS_META[k].label} · ${d.payload.label}`, { casestatus: STATUS_RAW[k] }, d.payload.key)
                    }
                  >
                    {k !== 'voided' ? <LabelList dataKey={k} content={inside(k === 'pending' && !c.isDark ? '#7c2d12' : '#ffffff')} /> : null}
                    {i === STATUS_KEYS.length - 1 ? (
                      <LabelList dataKey="total" position="top" fill={c.tick} fontSize={10.5} fontWeight={600} formatter={(v: unknown) => fmtInt(Number(v))} />
                    ) : null}
                  </Bar>
                ))}
                <Line yAxisId="p" dataKey="closed_pct" name="% Completed" stroke={ink('line', c.isDark)} strokeWidth={1.5} dot={{ r: 2, strokeWidth: 0, fill: ink('line', c.isDark) }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      }
      table={
        <Table
          head={['สถานะ', ...rows.map((r) => r.label), 'รวม', '%']}
          rows={[
            ...STATUS_KEYS.map((k) => [
              <span key={k} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm" style={{ background: color(k) }} />
                {STATUS_META[k].label}
              </span>,
              ...rows.map((r) => fmtInt(r[k])),
              fmtInt(sum(k)),
              pctText(sum(k), sum('total')),
            ]),
            ['% Completed', ...rows.map((r) => `${r.closed_pct.toFixed(0)}%`), pctText(sum('completed'), active), ''],
          ]}
          foot={['รวมเคส', ...rows.map((r) => fmtInt(r.total)), fmtInt(sum('total')), '100%']}
        />
      }
    />
  );
}

// ============================================================
// 2) Heatmap ศูนย์ × เดือน
// ============================================================
type HeatMetric = 'total' | 'open';

/**
 * 3 ระดับ (Bew 15 ธ.ค. 2569): ดี = เขียว · ปานกลาง = เหลือง · ไม่ดี = แดง
 * เทียบกับช่องที่มากที่สุดในตาราง — ≤ 1/3 ดี, ≤ 2/3 ปานกลาง, เกินนั้นไม่ดี
 * โหมด “ค้างปิด” ช่องที่มีเคสแต่ไม่ค้างเลย = เขียว (0)
 */
const HEAT_LEVELS = [
  { label: 'ดี', bg: '#bbf7d0', ink: '#166534' },
  { label: 'ปานกลาง', bg: '#fef08a', ink: '#854d0e' },
  { label: 'ไม่ดี', bg: '#fecaca', ink: '#991b1b' },
] as const;
const heatLevel = (v: number, max: number) => HEAT_LEVELS[v / max <= 1 / 3 ? 0 : v / max <= 2 / 3 ? 1 : 2];

export function SiteHeatmapTile({ monthly, onDrill }: { monthly: IncidentMonthly; onDrill: Drill }) {
  const s = useSurface();
  const [metric, setMetric] = useState<HeatMetric>('total');
  const months = monthly.months.map((m) => m.key);
  const max = Math.max(1, ...monthly.sites.flatMap((r) => months.map((k) => r.months[k]?.[metric] ?? 0)));
  const colTotal = (k: string) => monthly.sites.reduce((a, r) => a + (r.months[k]?.[metric] ?? 0), 0);
  const big = useContext(BigCtx);

  const grid = (
    <div className="overflow-x-auto">
      <div className={`flex flex-wrap items-center gap-x-3 px-1 pb-1 text-[11px] ${s.muted}`}>
        {HEAT_LEVELS.map((l, i) => (
          <span key={l.label} className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: l.bg }} />
            {l.label} {i === 0 ? `≤ ${Math.floor(max / 3)}` : i === 1 ? `≤ ${Math.floor((max * 2) / 3)}` : `> ${Math.floor((max * 2) / 3)}`}
          </span>
        ))}
        <span>· เทียบช่องสูงสุด {fmtInt(max)} {metric === 'open' ? 'เคสค้าง' : 'เคส'}</span>
      </div>
      <table className="w-full border-separate border-spacing-[3px] text-[11.5px] tabular-nums">
        <thead>
          <tr>
            <th className={`sticky left-0 z-[1] text-left font-semibold ${s.muted} ${s.isDark ? 'bg-slate-900' : 'bg-white'}`}>ศูนย์</th>
            {months.map((k) => (
              <th key={k} className={`px-0.5 text-center font-medium ${s.muted}`}>
                {monthLabel(k).split(' ')[0]}
              </th>
            ))}
            <th className={`text-right font-semibold ${s.muted}`}>รวม</th>
          </tr>
        </thead>
        <tbody>
          {monthly.sites.map((r) => (
            <tr key={r.site}>
              <td className={`sticky left-0 z-[1] whitespace-nowrap pr-1 font-medium ${s.body} ${s.isDark ? 'bg-slate-900' : 'bg-white'}`}>{r.site}</td>
              {months.map((k) => {
                const v = r.months[k]?.[metric] ?? 0;
                const has = (r.months[k]?.total ?? 0) > 0;
                const lv = has ? heatLevel(v, max) : null;
                return (
                  <td key={k} className="p-0">
                    <button
                      type="button"
                      disabled={!has}
                      onClick={() =>
                        onDrill(
                          `${r.site} · ${monthLabel(k)}`,
                          { siteName: r.site },
                          k,
                          metric === 'open' ? `ค้างปิด ${v} เคส — รายการแสดงทุกสถานะของเดือนนี้` : undefined
                        )
                      }
                      title={`${r.site} · ${monthLabel(k)} · ${metric === 'open' ? 'ค้างปิด' : 'เคส'} ${v}`}
                      className={`grid w-full place-items-center rounded font-semibold ${big ? 'h-9' : 'h-[26px]'} ${has ? 'cursor-pointer hover:ring-2 hover:ring-stone-400' : ''}`}
                      style={{
                        background: lv ? lv.bg : s.isDark ? 'rgba(168,162,158,.08)' : 'rgba(41,37,36,.04)',
                        color: lv?.ink,
                      }}
                    >
                      {has ? v : ''}
                    </button>
                  </td>
                );
              })}
              <td className={`whitespace-nowrap pl-1 text-right font-bold ${s.heading}`}>{fmtInt(r[metric])}</td>
            </tr>
          ))}
          <tr>
            <td className={`sticky left-0 z-[1] pr-1 font-semibold ${s.muted} ${s.isDark ? 'bg-slate-900' : 'bg-white'}`}>รวม</td>
            {months.map((k) => (
              <td key={k} className={`text-center font-semibold ${s.muted}`}>
                {fmtInt(colTotal(k))}
              </td>
            ))}
            <td className={`pl-1 text-right font-bold ${s.heading}`}>{fmtInt(monthly.sites.reduce((a, r) => a + r[metric], 0))}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );

  return (
    <Tile
      title="Heatmap ศูนย์ × เดือน"
      tone="heat"
      wide
      help="แต่ละช่อง = จำนวนเคสของศูนย์นั้นที่บันทึกในเดือนนั้น (สลับเป็น “ค้างปิด” = สถานะ Pending ณ วันนี้) · สี: เขียว ≤ 1/3 ของช่องสูงสุด · เหลือง ≤ 2/3 · แดง เกิน 2/3 · กดช่องเพื่อดูรายการเคส"
      extra={
        <Seg
          label="ตัวเลขในช่อง"
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'total', label: 'เคสทั้งหมด' },
            { value: 'open', label: 'ค้างปิด' },
          ]}
        />
      }
      chart={grid}
      table={
        <Table
          head={['ศูนย์', ...months.map(monthLabel), 'รวมเคส', 'ค้างปิด', '% ปิด/ยกเลิก']}
          rows={monthly.sites.map((r) => [
            r.site,
            ...months.map((k) => fmtInt(r.months[k]?.[metric] ?? 0)),
            fmtInt(r.total),
            fmtInt(r.open),
            pctText(r.total - r.open, r.total),
          ])}
        />
      }
    />
  );
}

// ============================================================
// 3) ความรุนแรงรายเดือน
// ============================================================
const SEV = ['Crisis', 'Major', 'Minor'] as const;
const sevColor = (p: string, isDark: boolean) => ink(p === 'Crisis' ? 'strong' : p === 'Major' ? 'soft' : 'muted', isDark);

export function SeverityMonthlyTile({ data, onDrill }: { data: IncidentAnalytics; onDrill: Drill }) {
  const c = useChartTheme();
  const rows = data.trend.map((t) => ({ ...t, label: monthLabel(t.key) }));
  const total = (k: (typeof SEV)[number]) => rows.reduce((a, r) => a + r[k], 0);
  return (
    <Tile
      title="ความรุนแรงรายเดือน"
      tone="severity"
      help="ระดับคำนวณอัตโนมัติตอนบันทึกเอกสาร (มูลค่าความเสียหาย ผลตรวจแอลกอฮอล์/สารเสพติด การบาดเจ็บ) · กดแท่งเพื่อดูรายการเคส"
      chart={
        <>
          <Legend items={SEV.map((p) => ({ label: p, color: sevColor(p, c.isDark) }))} />
          <div style={{ height: useH(170) }}>
            <ResponsiveContainer>
              <BarChart data={rows} barCategoryGap="28%" margin={{ top: 16, right: 4, left: -22, bottom: 0 }}>
                <CartesianGrid stroke={c.grid} strokeDasharray="2 4" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: c.tick, fontSize: 10.5 }} axisLine={{ stroke: c.axis }} tickLine={false} interval="preserveStartEnd" />
                <YAxis tick={{ fill: c.tick, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={c.tooltip} cursor={{ fill: c.isDark ? 'rgba(148,163,184,.08)' : 'rgba(15,23,42,.04)' }} />
                {[...SEV].reverse().map((p, i) => (
                  <Bar
                    key={p}
                    dataKey={p}
                    stackId="s"
                    fill={sevColor(p, c.isDark)}
                    radius={i === SEV.length - 1 ? [3, 3, 0, 0] : 0}
                    cursor="pointer"
                    onClick={(d: { payload?: { key: string; label: string } }) => d.payload && onDrill(`${p} · ${d.payload.label}`, { priority: p }, d.payload.key)}
                  >
                    {p === 'Minor' ? <LabelList dataKey={p} content={inside(c.isDark ? '#e7e5e4' : '#57534e')} /> : null}
                    {i === SEV.length - 1 ? (
                      <LabelList dataKey="total" position="top" fill={c.tick} fontSize={10} fontWeight={600} formatter={(v: unknown) => fmtInt(Number(v))} />
                    ) : null}
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      }
      table={
        <Table
          head={['ระดับ', ...rows.map((r) => r.label), 'รวม']}
          rows={SEV.map((p) => [p, ...rows.map((r) => fmtInt(r[p])), fmtInt(total(p))])}
          foot={['รวม', ...rows.map((r) => fmtInt(r.total)), fmtInt(rows.reduce((a, r) => a + r.total, 0))]}
        />
      }
    />
  );
}

// ============================================================
// 4) อายุเคสค้าง
// ============================================================
/** ไล่จากเทาอ่อน → ส้มเข้ม ตามอายุที่ค้าง */
const AGING_COLORS = ['#e7e5e4', '#d6d3d1', '#fed7aa', '#fb923c', '#ea580c'];
const AGING_COLORS_DARK = ['#44403c', '#57534e', '#9a3412', '#ea580c', '#fb923c'];

export function AgingTile({ data, onDrill }: { data: IncidentAnalytics; onDrill: Drill }) {
  const c = useChartTheme();
  const rows = data.status.aging;
  const total = rows.reduce((a, r) => a + r.count, 0);
  return (
    <Tile
      title="อายุเคสที่ยังไม่ปิด"
      tone="aging"
      help="นับเฉพาะเคสที่ยังเป็น Pending อายุ = วันนี้ − วันที่บันทึกเอกสาร · กดแท่งเพื่อดูรายการเคส"
      foot={`ค้างเกิน 30 วัน ${fmtInt(data.status.overdue_cases)} เคส · อายุเฉลี่ย ${data.status.avg_open_age_days.toFixed(0)} วัน`}
      chart={
        <div style={{ height: useH(186) }}>
          <ResponsiveContainer>
            <BarChart data={rows} barCategoryGap="30%" margin={{ top: 14, right: 4, left: -22, bottom: 0 }}>
              <CartesianGrid stroke={c.grid} strokeDasharray="2 4" vertical={false} />
              <XAxis dataKey="bucket" tick={{ fill: c.tick, fontSize: 10.5 }} axisLine={{ stroke: c.axis }} tickLine={false} />
              <YAxis tick={{ fill: c.tick, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip contentStyle={c.tooltip} cursor={{ fill: c.isDark ? 'rgba(148,163,184,.08)' : 'rgba(15,23,42,.04)' }} formatter={(v) => [fmtInt(Number(v)), 'เคส']} />
              <Bar
                dataKey="count"
                radius={[3, 3, 0, 0]}
                cursor="pointer"
                label={{ position: 'top', fill: c.tick, fontSize: 11 }}
                onClick={(d: { payload?: { bucket: string } }) => d.payload && onDrill(`เคสค้าง ${d.payload.bucket}`, { agingBucket: d.payload.bucket })}
              >
                {rows.map((r, i) => (
                  <Cell key={r.bucket} fill={(c.isDark ? AGING_COLORS_DARK : AGING_COLORS)[i] ?? AGING_COLORS[4]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      }
      table={<Table head={['อายุเคส', 'จำนวน', '%']} rows={rows.map((r) => [r.bucket, fmtInt(r.count), pctText(r.count, total)])} foot={['รวมเคสค้าง', fmtInt(total), '100%']} />}
    />
  );
}

// ============================================================
// 5) รายศูนย์
// ============================================================
export function SitesTile({ data, monthly, onDrill }: { data: IncidentAnalytics; monthly: IncidentMonthly; onDrill: Drill }) {
  const c = useChartTheme();
  const openBy = new Map(monthly.sites.map((r) => [r.site, r.open]));
  const rows = data.sites.map((r) => {
    const open = openBy.get(r.name) ?? 0;
    return { ...r, open, done: Math.max(0, r.total - open) };
  });
  const sum = (k: 'total' | 'nc' | 'ac' | 'Crisis' | 'Major' | 'open' | 'actual_cost') => rows.reduce((a, r) => a + r[k], 0);
  return (
    <Tile
      title="เคสรายศูนย์"
      tone="volume"
      help="จำนวนเคสของแต่ละศูนย์ แยก Completed/Voided กับ Pending · กดแท่งเพื่อดูรายการเคสของศูนย์"
      chart={
        <>
          <Legend
            items={[
              { label: 'Completed/Voided', color: ink('base', c.isDark) },
              { label: 'Pending', color: ink('accent', c.isDark) },
            ]}
          />
          <div style={{ height: useH(170) }}>
            <ResponsiveContainer>
              <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 30, left: 4, bottom: 0 }} barCategoryGap="22%">
                <CartesianGrid stroke={c.grid} strokeDasharray="2 4" horizontal={false} />
                <XAxis type="number" tick={{ fill: c.tick, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <YAxis type="category" dataKey="name" width={52} tick={{ fill: c.tick, fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={c.tooltip} cursor={{ fill: c.isDark ? 'rgba(148,163,184,.08)' : 'rgba(15,23,42,.04)' }} />
                {(['done', 'open'] as const).map((k, i) => (
                  <Bar
                    key={k}
                    dataKey={k}
                    name={k === 'done' ? 'Completed/Voided' : 'Pending'}
                    stackId="s"
                    fill={k === 'done' ? ink('base', c.isDark) : ink('accent', c.isDark)}
                    radius={i === 1 ? [0, 3, 3, 0] : 0}
                    cursor="pointer"
                    onClick={(d: { payload?: { name: string } }) => d.payload && onDrill(`ศูนย์ ${d.payload.name}`, { siteName: d.payload.name })}
                  >
                    <LabelList dataKey={k} content={inside(k === 'open' && !c.isDark ? '#7c2d12' : '#ffffff', true)} />
                    {i === 1 ? <LabelList dataKey="total" position="right" fill={c.tick} fontSize={10.5} fontWeight={600} formatter={(v: unknown) => fmtInt(Number(v))} /> : null}
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      }
      table={
        <Table
          head={['ศูนย์', 'เคส', 'NC', 'AC', 'Crisis', 'Major', 'ค้างปิด', '% ปิด/ยกเลิก', 'ค่าเสียหายจริง', 'สัดส่วน']}
          rows={rows.map((r) => [
            r.name,
            fmtInt(r.total),
            fmtInt(r.nc),
            fmtInt(r.ac),
            fmtInt(r.Crisis),
            fmtInt(r.Major),
            fmtInt(r.open),
            pctText(r.done, r.total),
            fmtMoneyShort(r.actual_cost),
            `${r.share_pct.toFixed(0)}%`,
          ])}
          foot={['รวม', fmtInt(sum('total')), fmtInt(sum('nc')), fmtInt(sum('ac')), fmtInt(sum('Crisis')), fmtInt(sum('Major')), fmtInt(sum('open')), pctText(sum('total') - sum('open'), sum('total')), fmtMoneyShort(sum('actual_cost')), '100%']}
        />
      }
    />
  );
}

// ============================================================
// 6) สาเหตุหลัก
// ============================================================
const AC_PENDING_CAUSE = 'อุบัติเหตุ (รอระบุสาเหตุ)';

export function CausesTile({ data, onDrill }: { data: IncidentAnalytics; onDrill: Drill }) {
  const c = useChartTheme();
  const s = useSurface();
  const pending = data.causes.find((r) => r.cause === AC_PENDING_CAUSE)?.count ?? 0;
  const rows = data.causes.filter((r) => r.cause !== AC_PENDING_CAUSE).slice(0, 7);
  const big = useContext(BigCtx);
  return (
    <Tile
      title="สาเหตุหลัก (Top 7)"
      tone="neutral"
      help="สาเหตุจากเอกสาร NC (AC ยังไม่มีช่องสาเหตุแบบเดียวกัน จึงไม่นำมาจัดอันดับ) · กดแท่งเพื่อดูรายการเคส"
      foot={pending ? `ไม่รวม AC ที่ยังไม่ระบุสาเหตุ ${fmtInt(pending)} เคส` : undefined}
      chart={
        <div style={{ height: useH(186) }}>
          <ResponsiveContainer>
            <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 26, left: 4, bottom: 0 }} barCategoryGap="18%">
              <XAxis type="number" hide />
              <YAxis
                type="category"
                dataKey="cause"
                width={big ? 300 : 118}
                tick={{ fill: c.tick, fontSize: 10.5 }}
                tickFormatter={(v: string) => (!big && v.length > 20 ? `${v.slice(0, 19)}…` : v)}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip contentStyle={c.tooltip} cursor={{ fill: c.isDark ? 'rgba(148,163,184,.08)' : 'rgba(15,23,42,.04)' }} formatter={(v) => [fmtInt(Number(v)), 'เคส']} />
              <Bar
                dataKey="count"
                fill={ink('base', s.isDark)}
                radius={[0, 3, 3, 0]}
                cursor="pointer"
                label={{ position: 'right', fill: c.tick, fontSize: 10.5 }}
                onClick={(d: { payload?: { cause: string } }) => d.payload && onDrill(d.payload.cause, { cause: d.payload.cause })}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      }
      table={
        <Table
          head={['สาเหตุ', 'เคส', 'NC', 'AC', 'Crisis', 'Major', '% ของทั้งหมด', 'ค่าเสียหายจริง']}
          rows={data.causes.map((r) => [r.cause, fmtInt(r.count), fmtInt(r.nc), fmtInt(r.ac), fmtInt(r.Crisis), fmtInt(r.Major), `${r.pct.toFixed(1)}%`, fmtMoneyShort(r.actual_cost)])}
        />
      }
    />
  );
}

// ============================================================
// 7) มูลค่าเคส Pending รายศูนย์ (Bew 17 ธ.ค. 2569)
// ============================================================
export function PendingValueTile({ monthly, onDrill }: { monthly: IncidentMonthly; onDrill: Drill }) {
  const c = useChartTheme();
  const s = useSurface();
  const h = useH(170);
  const rows = monthly.sites
    .filter((r) => r.open > 0)
    .map((r) => ({
      name: r.site,
      open: r.open,
      actual: r.open_actual,
      estimate: r.open_estimate,
      value: r.open_actual + r.open_estimate,
      actual_n: r.open_actual_n,
      estimate_n: r.open_estimate_n,
      none_n: r.open - r.open_actual_n - r.open_estimate_n,
    }))
    .sort((a, b) => b.value - a.value || b.open - a.open);
  type Row = (typeof rows)[number];
  const sum = (k: Exclude<keyof Row, 'name'>) => rows.reduce((a, r) => a + r[k], 0);
  const [total, open] = [sum('value'), sum('open')];
  const colors = { actual: ink('strong', c.isDark), estimate: ink('soft', c.isDark) };
  const drill = (site: string) =>
    onDrill(`Pending · ศูนย์ ${site}`, { siteName: site, casestatus: STATUS_RAW.pending, sort: 'cost_desc' }, undefined, 'เรียงตามค่าเสียหาย');

  const summary = (
    <div className={`flex flex-col gap-2 border-b pb-2 md:w-60 md:flex-none md:border-b-0 md:border-r md:pb-0 md:pr-3 ${s.divider}`}>
      <div>
        <p className={`text-[11px] font-medium ${s.muted}`}>มูลค่าเคส Pending รวม</p>
        <p className={`text-2xl font-bold leading-tight tabular-nums ${s.heading}`}>
          {fmtMoney(total)} <span className={`text-xs font-normal ${s.faint}`}>บาท</span>
        </p>
        <p className={`text-[11px] ${s.muted}`}>
          {fmtInt(open)} เคส · {fmtInt(rows.length)} ศูนย์ · เฉลี่ย {fmtMoneyShort(open ? total / open : 0)}/เคส
        </p>
      </div>
      <div className={`flex h-2 overflow-hidden rounded-full ${s.isDark ? 'bg-stone-800' : 'bg-stone-100'}`}>
        <span style={{ width: `${total ? (sum('actual') / total) * 100 : 0}%`, background: colors.actual }} />
        <span style={{ width: `${total ? (sum('estimate') / total) * 100 : 0}%`, background: colors.estimate }} />
      </div>
      <dl className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-2 gap-y-0.5 text-[11.5px] tabular-nums">
        {(
          [
            ['Actual', colors.actual, sum('actual'), sum('actual_n')],
            ['Estimate', colors.estimate, sum('estimate'), sum('estimate_n')],
          ] as const
        ).map(([label, color, v, n]) => (
          <div key={label} className="contents">
            <dt className={`inline-flex items-center gap-1.5 ${s.muted}`}>
              <span className="h-2 w-2 rounded-sm" style={{ background: color }} />
              {label}
            </dt>
            <dd className={`text-right font-semibold ${s.heading}`}>{fmtMoneyShort(v)}</dd>
            <dd className={`text-right ${s.faint}`}>{fmtInt(n)} เคส</dd>
          </div>
        ))}
        <dt className={`col-span-2 ${s.muted}`}>ยังไม่มีมูลค่า</dt>
        <dd className={`text-right ${sum('none_n') ? (s.isDark ? 'text-rose-400' : 'text-rose-600') : s.faint}`}>{fmtInt(sum('none_n'))} เคส</dd>
      </dl>
    </div>
  );

  return (
    <Tile
      title="มูลค่าเคส Pending รายศูนย์"
      tone="cost"
      full
      help="เฉพาะเคสที่ยังเป็น Pending (รวม Completed Investigate) ในช่วงวันที่ที่เลือก · มูลค่าต่อเคสใช้ค่าเสียหายจริง (Actual) ก่อน ถ้ายังไม่มีจึงใช้ค่าประเมิน (Estimate) · ตัวเลขใต้ชื่อศูนย์ = จำนวนเคส Pending · กดแท่งเพื่อดูรายการเคส"
      foot={rows.length ? undefined : 'ไม่มีเคส Pending ในช่วงนี้'}
      chart={
        <div className="flex flex-col gap-3 md:flex-row">
          {summary}
          <div className="min-w-0 flex-1">
            <Legend
              items={[
                { label: 'Actual (ค่าเสียหายจริง)', color: colors.actual },
                { label: 'Estimate (ใช้เมื่อยังไม่มี Actual)', color: colors.estimate },
              ]}
            />
            <div style={{ height: h }}>
              <ResponsiveContainer>
                <BarChart data={rows} barCategoryGap="30%" margin={{ top: 16, right: 4, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke={c.grid} strokeDasharray="2 4" vertical={false} />
                  <XAxis
                    dataKey="name"
                    axisLine={{ stroke: c.axis }}
                    tickLine={false}
                    height={34}
                    interval={0}
                    tick={({ x, y, index }: { x: number | string; y: number | string; index: number }) => (
                      <g transform={`translate(${x},${y})`}>
                        <text dy={10} textAnchor="middle" fill={c.tick} fontSize={10.5} fontWeight={600}>
                          {rows[index]?.name}
                        </text>
                        <text dy={24} textAnchor="middle" fill={c.tick} fontSize={10}>
                          {rows[index] ? `${fmtInt(rows[index].open)} เคส` : ''}
                        </text>
                      </g>
                    )}
                  />
                  <YAxis tick={{ fill: c.tick, fontSize: 11 }} axisLine={false} tickLine={false} width={48} tickFormatter={(v: number) => fmtMoneyShort(v)} />
                  <Tooltip
                    contentStyle={c.tooltip}
                    cursor={{ fill: c.isDark ? 'rgba(148,163,184,.08)' : 'rgba(15,23,42,.04)' }}
                    formatter={(v, name, item) => {
                      const r = (item as { payload?: Row }).payload;
                      const n = r ? (name === 'Actual' ? r.actual_n : r.estimate_n) : 0;
                      return [`${fmtMoney(Number(v))} บาท (${fmtInt(n)} เคส)`, name];
                    }}
                  />
                  {(['actual', 'estimate'] as const).map((k, i) => (
                    <Bar
                      key={k}
                      dataKey={k}
                      name={k === 'actual' ? 'Actual' : 'Estimate'}
                      stackId="v"
                      fill={colors[k]}
                      radius={i === 1 ? [3, 3, 0, 0] : 0}
                      maxBarSize={56}
                      cursor="pointer"
                      onClick={(d: { payload?: { name: string } }) => d.payload && drill(d.payload.name)}
                    >
                      {i === 1 ? (
                        <LabelList dataKey="value" position="top" fill={c.tick} fontSize={10.5} fontWeight={600} formatter={(v: unknown) => fmtMoneyShort(Number(v))} />
                      ) : null}
                    </Bar>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      }
      table={
        <Table
          head={['ศูนย์', 'เคส Pending', 'ใช้ Actual (เคส)', 'ใช้ Estimate (เคส)', 'ยังไม่มีมูลค่า (เคส)', 'มูลค่า Actual', 'มูลค่า Estimate', 'มูลค่ารวม (บาท)', 'เฉลี่ย/เคส', 'สัดส่วน']}
          rows={rows.map((r) => [
            r.name,
            fmtInt(r.open),
            fmtInt(r.actual_n),
            fmtInt(r.estimate_n),
            fmtInt(r.none_n),
            fmtMoney(r.actual),
            fmtMoney(r.estimate),
            fmtMoney(r.value),
            fmtMoney(r.open ? r.value / r.open : 0),
            pctText(r.value, total),
          ])}
          foot={['รวม', fmtInt(open), fmtInt(sum('actual_n')), fmtInt(sum('estimate_n')), fmtInt(sum('none_n')), fmtMoney(sum('actual')), fmtMoney(sum('estimate')), fmtMoney(total), fmtMoney(open ? total / open : 0), '100%']}
        />
      }
    />
  );
}
