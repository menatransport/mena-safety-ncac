"use client";
import React, { useEffect, useState } from "react";
import { Layers, Clock3, CheckCircle2, Ban } from "lucide-react";

/**
 * การ์ดสรุปจำนวนเคสตามสถานะ (Total / Pending / Completed / Voided) ของหน้า NC/AC Records
 *
 * นับตามตัวกรองปัจจุบันทั้งหมด ยกเว้นตัวกรองสถานะ — การ์ดจึงยังเห็นสัดส่วนครบ
 * แม้กำลังกรองอยู่สถานะเดียว และกดการ์ดเพื่อกรองตารางตามสถานะนั้นได้
 */

/** "Completed Investigate" = ค่าเก่าของเคสที่ปิดแล้ว นับรวมเป็น Completed */
export const COMPLETED_STATUSES = ["Completed", "Completed Investigate"];
export const isCompletedStatus = (status?: string | null) =>
  !!status && COMPLETED_STATUSES.includes(status);

/** แปลงค่าตัวกรองสถานะเป็นค่าที่ส่ง API (Completed → รวมค่าเก่าด้วย) */
export const expandStatusFilter = (values: string[]) =>
  values.flatMap((v) => (v === "Completed" ? COMPLETED_STATUSES : [v]));

type StatKey = "total" | "Pending" | "Completed" | "Voided";

const CARDS: {
  key: StatKey;
  label: string;
  hint: string;
  icon: React.ElementType;
  accent: string;
  iconBg: string;
  bar: string;
  ring: string;
}[] = [
  { key: "total", label: "เคสทั้งหมด", hint: "Total", icon: Layers, accent: "text-slate-800", iconBg: "bg-slate-100 text-slate-700", bar: "bg-slate-500", ring: "ring-slate-500" },
  { key: "Pending", label: "รอดำเนินการ", hint: "Pending", icon: Clock3, accent: "text-amber-600", iconBg: "bg-amber-50 text-amber-600", bar: "bg-amber-400", ring: "ring-amber-400" },
  { key: "Completed", label: "ปิดเคสแล้ว", hint: "Completed", icon: CheckCircle2, accent: "text-emerald-600", iconBg: "bg-emerald-50 text-emerald-600", bar: "bg-emerald-500", ring: "ring-emerald-500" },
  { key: "Voided", label: "ยกเลิก", hint: "Voided", icon: Ban, accent: "text-rose-600", iconBg: "bg-rose-50 text-rose-600", bar: "bg-rose-400", ring: "ring-rose-400" },
];

interface CaseStatCardsProps {
  /** endpoint ของรายการ เช่น "/api/record/nc" */
  endpoint: string;
  /** query ปัจจุบันของตาราง (ตัวกรองสถานะ/หน้า จะถูกแทนที่) */
  baseParams: URLSearchParams;
  /** ตัวกรองสถานะที่เลือกอยู่ */
  activeStatuses: string[];
  onSelect: (statuses: string[]) => void;
  /** เปลี่ยนค่านี้เพื่อให้นับใหม่ (เช่นหลังยกเลิกเอกสาร) */
  refreshKey?: number;
  dark?: boolean;
}

export function CaseStatCards({
  endpoint,
  baseParams,
  activeStatuses,
  onSelect,
  refreshKey = 0,
  dark = false,
}: CaseStatCardsProps) {
  const [counts, setCounts] = useState<Record<StatKey, number> | null>(null);
  // ตัดส่วนที่ไม่กระทบจำนวนออก — เปลี่ยนหน้า/เรียงลำดับ/สถานะ แล้วไม่ต้องนับใหม่
  const query = (() => {
    const params = new URLSearchParams(baseParams);
    ["casestatus", "page", "page_size", "sort_by", "sort_order"].forEach((k) => params.delete(k));
    return params.toString();
  })();

  useEffect(() => {
    const controller = new AbortController();
    const countOf = async (statuses: string[]) => {
      const params = new URLSearchParams(query);
      statuses.forEach((s) => params.append("casestatus", s));
      params.set("page", "1");
      params.set("page_size", "1");
      const res = await fetch(`${endpoint}?${params.toString()}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Number((await res.json()).total ?? 0);
    };
    Promise.all([countOf([]), countOf(["Pending"]), countOf(COMPLETED_STATUSES), countOf(["Voided"])])
      .then(([total, pending, completed, voided]) =>
        setCounts({ total, Pending: pending, Completed: completed, Voided: voided })
      )
      .catch((err) => {
        if (err?.name !== "AbortError") console.error("CaseStatCards count failed:", err);
      });
    return () => controller.abort();
  }, [endpoint, query, refreshKey]);

  const activeKey: StatKey =
    activeStatuses.length === 1 && ["Pending", "Completed", "Voided"].includes(activeStatuses[0])
      ? (activeStatuses[0] as StatKey)
      : activeStatuses.length === 0
        ? "total"
        : ("" as StatKey);

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
      {CARDS.map((card) => {
        const value = counts?.[card.key];
        const pct = counts && counts.total > 0 && card.key !== "total" ? (value! / counts.total) * 100 : null;
        const active = activeKey === card.key;
        const Icon = card.icon;
        return (
          <button
            key={card.key}
            type="button"
            onClick={() => onSelect(card.key === "total" || active ? [] : [card.key])}
            aria-pressed={active}
            title={card.key === "total" ? "แสดงทุกสถานะ" : active ? "ล้างตัวกรองสถานะ" : `กรองเฉพาะ ${card.hint}`}
            className={`group relative text-left rounded-2xl border p-4 sm:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg focus:outline-none focus-visible:ring-2 ${card.ring} ${
              dark ? "bg-slate-800/70 border-white/10" : "bg-white border-white/60 shadow-sm"
            } ${active ? `ring-2 ${card.ring} shadow-md` : ""}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={`text-xs font-medium ${dark ? "text-slate-300" : "text-slate-500"}`}>
                  {card.label}
                  <span className="ml-1.5 text-[10px] uppercase tracking-wider opacity-70">{card.hint}</span>
                </p>
                <p className={`mt-1.5 text-2xl sm:text-3xl font-semibold tabular-nums ${dark ? "text-white" : card.accent}`}>
                  {value === undefined ? (
                    <span className={`inline-block h-7 w-16 rounded-md animate-pulse ${dark ? "bg-white/10" : "bg-slate-100"}`} />
                  ) : (
                    value.toLocaleString()
                  )}
                </p>
              </div>
              <span className={`shrink-0 grid place-items-center w-10 h-10 rounded-xl ${card.iconBg}`}>
                <Icon size={20} strokeWidth={2} />
              </span>
            </div>
            <div className="mt-4">
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${dark ? "bg-white/10" : "bg-slate-100"}`}>
                <div
                  className={`h-full rounded-full ${card.bar} transition-[width] duration-500`}
                  style={{ width: `${card.key === "total" ? (counts ? 100 : 0) : pct ?? 0}%` }}
                />
              </div>
              <p className={`mt-1.5 text-[11px] tabular-nums ${dark ? "text-slate-400" : "text-slate-500"}`}>
                {card.key === "total" ? "ตามตัวกรองที่เลือก" : pct === null ? "—" : `${pct.toFixed(1)}% ของทั้งหมด`}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
