'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CalendarDays, Download, RefreshCw } from 'lucide-react';
import { sendErrorLog } from '@/lib/logError';
import {
  AnalyticsQuery,
  CaseDrilldownFilter,
  IncidentAnalytics,
  fetchIncidentAnalytics,
  fmtDate,
  fmtInt,
  fmtMoneyShort,
  fmtPeriod,
  fmtTrendLabel,
  insightTone,
} from '@/lib/incidentAnalytics';
import { IncidentMonthly, STATUS_KEYS, STATUS_META, fetchIncidentMonthly, monthRange } from '@/lib/incidentMonthly';
import { PresetId, SiteOption, buildPreset, useSurface } from '@/components/ui/dashboard/analytics';
import { CaseListDialog } from '@/components/ui/dashboard/analytics/CaseListDialog';
import {
  AgingTile,
  CausesTile,
  PendingValueTile,
  Drill,
  KpiGroup,
  Seg,
  SeverityMonthlyTile,
  SiteHeatmapTile,
  SitesTile,
  StatusMonthlyTile,
  VIEW_OPTS,
  View,
  ViewCtx,
} from '@/components/ui/dashboard/report/ReportBoard';

/**
 * /overview — รายงาน NC / AC หน้าเดียว (Bew 15 ธ.ค. 2569 · โครงตาม TurnOver ของ hr-service)
 *
 * แถบหัว (ช่วงเวลา · ประเภท · ศูนย์ · กราฟ|ตาราง ทั้งหน้า · Excel) → KPI 4 กลุ่ม → ประเด็นสำคัญ 1 แถว
 * → grid 4 คอลัมน์: สถานะเคสรายเดือน + heatmap ศูนย์×เดือน (กว้าง 2) / ความรุนแรง · อายุเคสค้าง · รายศูนย์ · สาเหตุ
 * ข้อมูลรายเดือนแยกสถานะ/ศูนย์มาจาก /api/analytics/incidents/monthly (ดูเหตุผลใน route นั้น)
 */

const PRESETS: { value: PresetId; label: string }[] = [
  { value: 'mtd', label: 'เดือนนี้' },
  { value: 'qtd', label: 'ไตรมาสนี้' },
  { value: 'ytd', label: 'ปีนี้' },
  { value: 'lastyear', label: 'ปีที่แล้ว' },
];
const CASE_TYPES = [
  { value: 'all', label: 'ทั้งหมด' },
  { value: 'nc', label: 'NC' },
  { value: 'ac', label: 'AC' },
] as const;

const DEFAULT_PRESET: PresetId = 'ytd';

interface DrillState {
  title: string;
  subtitle?: string;
  filter: CaseDrilldownFilter;
  query: AnalyticsQuery;
}

export const DashboardComponent = () => {
  const s = useSurface();

  const [query, setQuery] = useState<AnalyticsQuery>(() => ({
    ...buildPreset(DEFAULT_PRESET)!,
    caseType: 'all',
    siteIds: [],
    priorities: [],
    granularity: 'month',
  }));
  const [preset, setPreset] = useState<PresetId>(DEFAULT_PRESET);
  const [view, setView] = useState<{ view: View; stamp: number }>({ view: 'chart', stamp: 0 });

  const [data, setData] = useState<IncidentAnalytics | null>(null);
  const [monthly, setMonthly] = useState<IncidentMonthly | null>(null);
  const [sites, setSites] = useState<SiteOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [drill, setDrill] = useState<DrillState | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/analytics/incidents/filters')
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => !cancelled && body?.sites && setSites(body.sites))
      .catch(() => {
        /* ตัวกรองศูนย์ใช้ไม่ได้ ยังดูภาพรวมทุกศูนย์ได้ */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ยกเลิก request เดิมทุกครั้งที่ตัวกรองเปลี่ยน — กดเปลี่ยนรัว ๆ แล้ว response มาสลับลำดับได้
  useEffect(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timer = setTimeout(() => {
      setLoading(true);
      setError(null);
      Promise.all([fetchIncidentAnalytics(query, controller.signal), fetchIncidentMonthly(query, controller.signal)])
        .then(([overview, byMonth]) => {
          setData(overview);
          setMonthly(byMonth);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setError(err instanceof Error ? err.message : 'โหลดข้อมูลไม่สำเร็จ');
          sendErrorLog('Dashboard/fetch', err instanceof Error ? err : String(err));
        })
        .finally(() => !controller.signal.aborted && setLoading(false));
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, reloadToken]);

  const patch = useCallback((p: Partial<AnalyticsQuery>) => {
    setQuery((prev) => ({ ...prev, ...p }));
    if (p.startDate || p.endDate) setPreset('custom');
  }, []);

  const applyPreset = useCallback((id: PresetId) => {
    const range = buildPreset(id);
    if (!range) return;
    setPreset(id);
    setQuery((prev) => ({ ...prev, ...range }));
  }, []);

  const onDrill: Drill = useCallback(
    (title, filter, month, subtitle) =>
      setDrill({ title, filter, subtitle, query: month ? { ...query, ...monthRange(month, query) } : query }),
    [query]
  );

  // Excel — ตัวเลขชุดเดียวกับบนจอ ไม่ยิง API ซ้ำ
  const handleExport = useCallback(async () => {
    if (!data || !monthly) return;
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      const months = monthly.months.map((m) => fmtTrendLabel(m.key, 'month'));
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([
          ['รายงาน NC / AC'],
          ['ช่วงข้อมูล', fmtPeriod(data.meta.start_date, data.meta.end_date)],
          ['สร้างเมื่อ', fmtDate(data.meta.generated_at)],
          [],
          ['ตัวชี้วัด', 'ค่า'],
          ...Object.entries(data.kpis).map(([k, m]) => [k, m.value]),
        ]),
        'สรุป'
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([
          ['สถานะ', ...months, 'รวม'],
          ...STATUS_KEYS.map((k) => [STATUS_META[k].label, ...monthly.months.map((m) => m[k]), monthly.months.reduce((a, m) => a + m[k], 0)]),
          ['รวมเคส', ...monthly.months.map((m) => m.total), monthly.months.reduce((a, m) => a + m.total, 0)],
          ['% ปิดเคสแล้ว', ...monthly.months.map((m) => m.closed_pct)],
        ]),
        'สถานะรายเดือน'
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([
          ['ศูนย์', ...months.flatMap((m) => [`${m} เคส`, `${m} ค้างปิด`]), 'รวมเคส', 'ค้างปิด'],
          ...monthly.sites.map((r) => [
            r.site,
            ...monthly.months.flatMap((m) => [r.months[m.key]?.total ?? 0, r.months[m.key]?.open ?? 0]),
            r.total,
            r.open,
          ]),
        ]),
        'Heatmap ศูนย์×เดือน'
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([
          ['ศูนย์', 'เคส Pending', 'ใช้ Actual (เคส)', 'ใช้ Estimate (เคส)', 'มูลค่า Actual', 'มูลค่า Estimate', 'มูลค่ารวม'],
          ...monthly.sites
            .filter((r) => r.open > 0)
            .map((r) => [r.site, r.open, r.open_actual_n, r.open_estimate_n, r.open_actual, r.open_estimate, r.open_actual + r.open_estimate]),
        ]),
        'มูลค่า Pending รายศูนย์'
      );
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.sites), 'รายศูนย์');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.causes), 'สาเหตุ');
      XLSX.writeFile(wb, `ncac-report_${data.meta.start_date}_${data.meta.end_date}.xlsx`);
    } catch (err) {
      sendErrorLog('Dashboard/handleExport', err instanceof Error ? err : String(err));
    }
  }, [data, monthly]);

  const kpi = useMemo(() => {
    if (!data) return null;
    const k = data.kpis;
    const funnel = Object.fromEntries(data.status.funnel.map((f) => [f.status.toLowerCase(), f.count]));
    const active = k.total_cases.value - (funnel['voided'] ?? 0);
    const closedPct = active ? ((funnel['completed'] ?? 0) / active) * 100 : 0;
    const days = data.highlights.days_since_last_crisis;
    return { k, closedPct, days, substance: data.safety.alcohol_positive + data.safety.drug_positive };
  }, [data]);

  const insights = (data?.insights ?? []).filter((i) => i.severity === 'critical' || i.severity === 'warning').slice(0, 4);
  const field = `h-7 rounded-md border px-1.5 text-[11.5px] ${s.isDark ? 'border-white/20 bg-white/10 text-white [color-scheme:dark]' : 'border-white/30 bg-white/15 text-white [color-scheme:dark]'}`;

  return (
    <div className={`min-h-screen ${s.isDark ? 'bg-slate-950' : 'bg-slate-100'} px-3 py-3 md:px-5`}>
      <div className="mx-auto flex max-w-[1800px] flex-col gap-3">
        {/* หัวรายงาน + KPI */}
        <section className={`overflow-hidden rounded-xl border shadow-sm ${s.panel}`}>
          <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-white bg-stone-800 border-b-2 border-orange-500`}>
            <div className="mr-1">
              <h1 className="text-[15px] font-bold tracking-wide">
                NC / AC <span className="text-orange-400">REPORT</span>
              </h1>
              <p className="text-[10.5px] text-white/60">
                {data ? `${fmtPeriod(data.meta.start_date, data.meta.end_date)} · ${fmtInt(data.meta.row_count)} เคส` : 'กำลังโหลด…'}
              </p>
            </div>
            <Seg label="ช่วงเวลา" value={preset} options={PRESETS} onChange={applyPreset} />
            <span className="flex items-center gap-1">
              <DateField label="วันที่เริ่ม" value={query.startDate} max={query.endDate} onChange={(v) => patch({ startDate: v })} className={field} />
              <span className="text-white/50">–</span>
              <DateField label="วันที่สิ้นสุด" value={query.endDate} min={query.startDate} onChange={(v) => patch({ endDate: v })} className={field} />
            </span>
            <Seg label="ประเภทเอกสาร" value={query.caseType} options={CASE_TYPES} onChange={(v) => patch({ caseType: v })} />
            <select
              aria-label="ศูนย์ปฏิบัติการ"
              value={query.siteIds[0] ?? ''}
              onChange={(e) => patch({ siteIds: e.target.value ? [Number(e.target.value)] : [] })}
              className={`${field} [&>option]:text-slate-900`}
            >
              <option value="">ทุกศูนย์</option>
              {sites.map((o) => (
                <option key={o.site_id} value={o.site_id}>
                  {o.label}
                </option>
              ))}
            </select>
            <span className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setReloadToken((n) => n + 1)}
                aria-label="โหลดใหม่"
                title="โหลดใหม่"
                className="grid size-7 place-items-center rounded-md text-white/80 ring-1 ring-white/20 ring-inset hover:bg-white/10"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <span className="text-[11px] text-white/60">ทั้งหน้า</span>
              <Seg label="มุมมองทั้งหน้า" value={view.view} options={VIEW_OPTS} onChange={(v) => setView((x) => ({ view: v, stamp: x.stamp + 1 }))} />
              <button
                type="button"
                onClick={handleExport}
                disabled={!data || !monthly}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-white px-2.5 text-[11.5px] font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                Excel
              </button>
            </span>
          </div>

          {kpi ? (
            <div className={`grid gap-px ${s.isDark ? 'bg-slate-800' : 'bg-slate-200'} md:grid-cols-2 xl:grid-cols-[4fr_5fr_5fr_2.2fr]`}>
              <KpiGroup
                tone="volume"
                title="ปริมาณเคส"
                items={[
                  { label: 'เคสทั้งหมด', value: fmtInt(kpi.k.total_cases.value) },
                  { label: 'NC', value: fmtInt(kpi.k.nc_cases.value) },
                  { label: 'AC', value: fmtInt(kpi.k.ac_cases.value) },
                  { label: 'เฉลี่ย/วัน', value: kpi.k.cases_per_day.value.toFixed(1) },
                ]}
              />
              <KpiGroup
                tone="severity"
                title="ความรุนแรง · ความปลอดภัย"
                items={[
                  { label: 'Crisis', value: fmtInt(kpi.k.crisis_cases.value), alert: kpi.k.crisis_cases.value > 0, onClick: () => onDrill('เคสระดับ Crisis', { priority: 'Crisis' }) },
                  { label: 'Major', value: fmtInt(kpi.k.major_cases.value), onClick: () => onDrill('เคสระดับ Major', { priority: 'Major' }) },
                  { label: 'ผู้บาดเจ็บ', value: fmtInt(kpi.k.injuries.value), unit: 'ราย', hint: 'จากเอกสาร AC · เสียชีวิต ' + kpi.k.fatalities.value + ' ราย' },
                  { label: 'ตรวจพบแอลกอฮอล์/ยา', hint: 'ผลตรวจเป็นบวกจากเอกสาร AC', value: fmtInt(kpi.substance), unit: 'เคส', alert: kpi.substance > 0 },
                  {
                    label: 'วันปลอด Crisis',
                    value: kpi.days === null ? '—' : fmtInt(kpi.days),
                    unit: 'วัน',
                    hint: data?.highlights.last_crisis_doc ? `ล่าสุด ${data.highlights.last_crisis_doc} · ${fmtDate(data.highlights.last_crisis_date)}` : undefined,
                  },
                ]}
              />
              <KpiGroup
                tone="closing"
                title="การปิดเคส"
                items={[
                  { label: 'ปิดเคสแล้ว', value: `${kpi.closedPct.toFixed(0)}%`, hint: 'ปิดแล้ว ÷ เคสที่ไม่ถูกยกเลิก' },
                  { label: 'ค้างปิด', value: fmtInt(kpi.k.open_cases.value), onClick: () => onDrill('เคสรอดำเนินการ', { casestatus: 'Pending' }) },
                  { label: 'ค้างเกิน 30 วัน', value: fmtInt(data!.status.overdue_cases), alert: data!.status.overdue_cases > 0, hint: 'ดูแยกช่วงอายุได้ที่ช่อง “อายุเคสที่ยังไม่ปิด”' },
                  { label: 'อายุค้างเฉลี่ย', value: data!.status.avg_open_age_days.toFixed(0), unit: 'วัน' },
                  { label: 'มีใบสอบสวน', value: `${kpi.k.investigation_coverage_pct.value.toFixed(0)}%` },
                ]}
              />
              <KpiGroup
                tone="cost"
                title="ค่าเสียหาย (บาท)"
                items={[
                  { label: 'จริงรวม', value: fmtMoneyShort(kpi.k.actual_cost.value), onClick: () => onDrill('เคสค่าเสียหายสูงสุด', { sort: 'cost_desc' }) },
                  { label: 'เฉลี่ย/เคส', value: fmtMoneyShort(kpi.k.cost_per_case.value) },
                ]}
              />
            </div>
          ) : null}

          {insights.length ? (
            <div className={`flex gap-2 overflow-x-auto border-t px-3 py-1.5 ${s.divider}`}>
              {insights.map((i) => {
                const t = insightTone(i.severity, s.isDark);
                return (
                  <span key={i.title} title={i.detail} className={`inline-flex max-w-[420px] shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11.5px] ${t.border} ${t.text}`}>
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${t.dot}`} />
                    <span className="truncate">{i.title}</span>
                  </span>
                );
              })}
            </div>
          ) : null}
        </section>

        {error && (
          <div className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 ${s.isDark ? 'border-rose-900/70 bg-rose-950/40' : 'border-rose-200 bg-rose-50'}`}>
            <AlertCircle className={`h-4 w-4 shrink-0 ${s.isDark ? 'text-rose-400' : 'text-rose-600'}`} />
            <p className={`flex-1 text-sm ${s.isDark ? 'text-rose-300' : 'text-rose-700'}`}>{error}</p>
            <button type="button" onClick={() => setReloadToken((n) => n + 1)} className={`rounded-md px-3 py-1 text-xs font-semibold ${s.chipActive}`}>
              ลองอีกครั้ง
            </button>
          </div>
        )}

        {loading && !data && (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className={`h-[250px] animate-pulse rounded-xl border ${s.panel} ${i < 2 ? 'md:col-span-2' : ''}`} />
            ))}
          </div>
        )}

        {data && monthly && (
          <ViewCtx.Provider value={view}>
            <div className={`grid grid-flow-row-dense gap-3 md:grid-cols-2 xl:grid-cols-4 ${loading ? 'pointer-events-none opacity-60' : ''}`}>
              <StatusMonthlyTile monthly={monthly} onDrill={onDrill} />
              <SiteHeatmapTile monthly={monthly} onDrill={onDrill} />
              <SeverityMonthlyTile data={data} onDrill={onDrill} />
              <AgingTile data={data} onDrill={onDrill} />
              <SitesTile data={data} monthly={monthly} onDrill={onDrill} />
              <CausesTile data={data} onDrill={onDrill} />
              <PendingValueTile monthly={monthly} onDrill={onDrill} />
            </div>
          </ViewCtx.Provider>
        )}
      </div>

      {drill ? (
        <CaseListDialog query={drill.query} title={drill.title} subtitle={drill.subtitle} filter={drill.filter} onClose={() => setDrill(null)} />
      ) : null}
    </div>
  );
};

/**
 * ช่องวันที่แสดงเป็น dd/mm/yyyy (ค.ศ.) ทุกเครื่อง — `<input type="date">` แสดงตาม locale ของเบราว์เซอร์
 * (บางเครื่องเป็น mm/dd/yyyy) จึงซ่อน input จริงไว้ใต้ปุ่ม แล้วเปิดปฏิทินด้วย showPicker()
 */
const DateField = ({
  label,
  value,
  min,
  max,
  onChange,
  className,
}: {
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (iso: string) => void;
  className: string;
}) => {
  const ref = useRef<HTMLInputElement>(null);
  const [y, m, d] = value.split('-');
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-label={`${label} ${d}/${m}/${y}`}
        onClick={() => {
          const el = ref.current;
          if (!el) return;
          try {
            el.showPicker();
          } catch {
            el.focus();
          }
        }}
        className={`${className} inline-flex items-center gap-1.5 tabular-nums hover:border-orange-400`}
      >
        {d}/{m}/{y}
        <CalendarDays className="h-3.5 w-3.5 opacity-70" aria-hidden />
      </button>
      <input
        ref={ref}
        type="date"
        tabIndex={-1}
        aria-hidden
        value={value}
        min={min}
        max={max}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        className="pointer-events-none absolute inset-0 opacity-0"
      />
    </span>
  );
};
