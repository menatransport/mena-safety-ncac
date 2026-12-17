import { NextResponse } from 'next/server';
import type { CaseListItem } from '@/lib/incidentAnalytics';
import type { IncidentMonthly, MonthStatusRow, SiteMonthRow } from '@/lib/incidentMonthly';
import { STATUS_KEYS, caseValue, statusKey } from '@/lib/incidentMonthly';

/**
 * สถานะเคสรายเดือน + ตาราง heatmap ศูนย์ × เดือน
 *
 * read-model /overview ไม่มีสถานะแยกรายเดือน และไม่มีศูนย์แยกรายเดือน — แทนที่จะแก้
 * FastAPI (deploy prod ทันทีที่ push) ที่นี่ดึงเคสดิบจาก /cases ทีละเดือน (เดือนละ
 * ไม่เกิน 500 เคส ข้อมูลจริงสูงสุด ~160) แล้วรวมยอดฝั่ง server ตัวกรองชุดเดียวกับ /overview
 * ทุกประการ ตัวเลขรวมจึงตรงกับ KPI บนจอ — ถ้าเดือนไหนเกิน 500 จะติดธง truncated
 */
const MONTH_LIMIT = 500;

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

function monthChunks(start: string, end: string) {
  const [sy, sm] = start.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);
  const out: { key: string; start: string; end: string }[] = [];
  for (let y = sy, m = sm; y < ey || (y === ey && m <= em); m === 12 ? ((m = 1), y++) : m++) {
    const key = `${y}-${pad(m)}`;
    const first = isoDay(y, m, 1);
    const last = isoDay(y, m, new Date(y, m, 0).getDate());
    out.push({ key, start: first < start ? start : first, end: last > end ? end : last });
    if (out.length > 36) break; // กันช่วงยาวผิดปกติ — หน้านี้ออกแบบมาไม่เกิน 3 ปี
  }
  return out;
}

export async function GET(request: Request) {
  const base = process.env.api_url;
  if (!base) {
    return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่า api_url ใน environment' }, { status: 500 });
  }

  const { searchParams } = new URL(request.url);
  const start = searchParams.get('start_date');
  const end = searchParams.get('end_date');
  if (!start || !end || end < start) {
    return NextResponse.json({ error: 'ต้องระบุ start_date / end_date ให้ถูกต้อง' }, { status: 400 });
  }

  try {
    const chunks = monthChunks(start, end);
    const results = await Promise.all(
      chunks.map(async (c) => {
        const qs = new URLSearchParams({
          start_date: c.start,
          end_date: c.end,
          case_type: searchParams.get('case_type') ?? 'all',
          limit: String(MONTH_LIMIT),
        });
        searchParams.getAll('site_id').forEach((v) => qs.append('site_id', v));
        searchParams.getAll('priority').forEach((v) => qs.append('priority', v));
        const res = await fetch(`${base}/analytics/incidents/cases?${qs}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`/cases ${c.key} → HTTP ${res.status}`);
        const body = (await res.json()) as { total: number; truncated: boolean; rows: CaseListItem[] };
        return { key: c.key, ...body };
      })
    );

    const months: MonthStatusRow[] = [];
    const sites = new Map<string, SiteMonthRow>();
    const truncated: string[] = [];

    for (const r of results) {
      if (r.truncated) truncated.push(r.key);
      const row: MonthStatusRow = {
        key: r.key,
        total: r.total,
        closed_pct: 0,
        ...Object.fromEntries(STATUS_KEYS.map((k) => [k, 0])),
      } as MonthStatusRow;
      for (const c of r.rows) {
        const k = statusKey(c.casestatus);
        row[k] += 1;
        const site =
          sites.get(c.site_name) ??
          ({
            site: c.site_name,
            total: 0,
            open: 0,
            months: {},
            open_actual: 0,
            open_estimate: 0,
            open_actual_n: 0,
            open_estimate_n: 0,
          } as SiteMonthRow);
        const cell = site.months[r.key] ?? { total: 0, open: 0 };
        cell.total += 1;
        site.total += 1;
        if (k === 'pending') {
          cell.open += 1;
          site.open += 1;
          const v = caseValue(c);
          if (v.from === 'actual') {
            site.open_actual += v.value;
            site.open_actual_n += 1;
          } else if (v.from === 'estimate') {
            site.open_estimate += v.value;
            site.open_estimate_n += 1;
          }
        }
        site.months[r.key] = cell;
        sites.set(c.site_name, site);
      }
      const active = row.total - row.voided;
      row.closed_pct = active ? Math.round((row.completed / active) * 1000) / 10 : 0;
      months.push(row);
    }

    const payload: IncidentMonthly = {
      months,
      sites: [...sites.values()].sort((a, b) => b.total - a.total),
      truncated_months: truncated,
    };
    return NextResponse.json(payload);
  } catch (error) {
    console.error('GET /api/analytics/incidents/monthly error:', error);
    const message = error instanceof Error ? error.message : 'Internal server error';
    return NextResponse.json({ error: `ดึงข้อมูลรายเดือนไม่สำเร็จ: ${message}` }, { status: 502 });
  }
}
