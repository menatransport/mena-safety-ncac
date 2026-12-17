/**
 * Contract ของ /api/analytics/incidents/monthly — สถานะเคสรายเดือน + heatmap ศูนย์ × เดือน
 * (รวมยอดใน route ของ Next จาก /cases ทีละเดือน ดูเหตุผลใน route.ts)
 */
import type { AnalyticsQuery } from './incidentAnalytics';

export const STATUS_KEYS = ['completed', 'pending', 'voided'] as const;
export type StatusKey = (typeof STATUS_KEYS)[number];

/**
 * casestatus ในฐานข้อมูล → 3 กลุ่มบนกราฟ (Bew 15 ธ.ค. 2569: Pending / Completed / Voided พอ)
 * "Completed Investigate" ยังไม่ปิดเคส จึงนับเป็น Pending — ตรงกับ OPEN_STATUSES ฝั่ง API
 */
export const statusKey = (raw: string): StatusKey => {
  const s = (raw ?? '').trim().toLowerCase();
  if (s === 'completed') return 'completed';
  if (s === 'voided') return 'voided';
  return 'pending';
};

/** มูลค่าของเคส: Actual ก่อน ไม่มีค่อยใช้ Estimate */
export const caseValue = (c: { actual_cost: number; estimated_cost: number }) => {
  const actual = Number(c.actual_cost) || 0;
  if (actual > 0) return { value: actual, from: 'actual' as const };
  const est = Number(c.estimated_cost) || 0;
  return { value: est, from: est > 0 ? ('estimate' as const) : null };
};

/** ค่า casestatus จริงที่ใช้กรอง drill-down ของแต่ละกลุ่ม */
export const STATUS_RAW: Record<StatusKey, string[]> = {
  completed: ['Completed'],
  pending: ['Pending', 'Completed Investigate', 'In Progress', 'Open'],
  voided: ['Voided'],
};

export const STATUS_META: Record<StatusKey, { label: string; color: string; colorDark: string }> = {
  completed: { label: 'Completed', color: '#a8a29e', colorDark: '#78716c' },
  pending: { label: 'Pending', color: '#fb923c', colorDark: '#f97316' },
  voided: { label: 'Voided', color: '#e7e5e4', colorDark: '#44403c' },
};

export type MonthStatusRow = { key: string; total: number; closed_pct: number } & Record<StatusKey, number>;

export interface SiteMonthRow {
  site: string;
  total: number;
  open: number;
  months: Record<string, { total: number; open: number }>;
  /**
   * มูลค่าเคส Pending ของศูนย์ (Bew 17 ธ.ค. 2569) — ใช้ Actual ก่อน ถ้าไม่มี (0) ค่อยใช้ Estimate
   * `*_n` = จำนวนเคสที่ได้มูลค่าจากแหล่งนั้น ส่วนที่เหลือของ `open` = ไม่มีมูลค่าทั้งสองช่อง
   */
  open_actual: number;
  open_estimate: number;
  open_actual_n: number;
  open_estimate_n: number;
}

export interface IncidentMonthly {
  months: MonthStatusRow[];
  sites: SiteMonthRow[];
  /** เดือนที่เคสเกิน 500 — ตัวเลขเดือนนั้นนับไม่ครบ */
  truncated_months: string[];
}

export async function fetchIncidentMonthly(q: AnalyticsQuery, signal?: AbortSignal): Promise<IncidentMonthly> {
  const params = new URLSearchParams({ start_date: q.startDate, end_date: q.endDate, case_type: q.caseType });
  q.siteIds.forEach((id) => params.append('site_id', String(id)));
  q.priorities.forEach((p) => params.append('priority', p));
  const res = await fetch(`/api/analytics/incidents/monthly?${params}`, { signal });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `โหลดข้อมูลรายเดือนไม่สำเร็จ (HTTP ${res.status})`);
  }
  return res.json();
}

/** ช่วงวันที่ของเดือน `YYYY-MM` ตัดให้อยู่ในช่วงที่เลือก — ใช้กับ drill-down รายเดือน */
export const monthRange = (key: string, q: AnalyticsQuery) => {
  const [y, m] = key.split('-').map(Number);
  const first = `${key}-01`;
  const last = `${key}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
  return { startDate: first < q.startDate ? q.startDate : first, endDate: last > q.endDate ? q.endDate : last };
};
