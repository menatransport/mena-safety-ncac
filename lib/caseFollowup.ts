/**
 * ติดตามเคสค้าง (Pending) — ใช้ทำ 2 คอลัมน์ท้ายของ Export Excel หน้า NC/AC Records
 *
 *  - owner : ฝ่ายที่ต้องดำเนินการต่อ (Reason Code) = เจ้าของขั้นตอนแรกที่ยังไม่ครบ
 *  - todo  : หัวข้อที่ยังต้องทำให้ครบตามลำดับขั้นตอน จนปิดเคสได้
 *
 * เจ้าของขั้นตอน
 *  - ข้อมูลที่อยู่นอกหน้าสอบสวน (ฟอร์มแจ้งเหตุ / เอกสารแนบ / ปุ่มปิดเคส) → ฝ่ายผู้เปิดแจ้ง (department_name ของเอกสาร)
 *  - หน้าสอบสวน ส่วนข้อมูลการเคลมและค่าใช้จ่าย → Compliance
 *  - หน้าสอบสวน ส่วนที่เหลือ → Safety
 *
 * เงื่อนไขปิดเคสต้องตรงกับหน้าจอเสมอ — ถ้าแก้กฎที่ไหน ให้แก้ที่นี่ด้วย
 *  - NC : getInspectionRules() ใน components/NCForm.tsx และ ncacdb services/nc_case_closing.py
 *  - AC : AccidentCaseInvestigate.is_complete (ncacdb) หรือแนบเอกสารสอบสวน (lib/attachment CASE_CLOSING_DOC)
 */
import { CASE_CLOSING_DOC, DOC_STATUS, getCaseClosingDocLabel } from "./attachment";

export const OWNER_SAFETY = "Safety";
export const OWNER_COMPLIANCE = "Compliance";

/** หัวคอลัมน์ท้ายตาราง Excel */
export const FOLLOWUP_OWNER_HEADER = "ฝ่ายที่ต้องดำเนินการต่อ (Reason Code)";
export const FOLLOWUP_TODO_HEADER = "หัวข้อที่ต้องดำเนินการเพื่อปิดเคส (ตามลำดับขั้นตอน)";

/** สีพื้นเซลล์ Reason Code แยกตามฝ่าย (ARGB) — ฝ่ายผู้แจ้งใช้สีเดียวกันทุกแผนก */
export const followupOwnerFill = (owner: unknown): string | undefined => {
  if (!owner) return undefined;
  if (owner === OWNER_SAFETY) return "FFDBEAFE";
  if (owner === OWNER_COMPLIANCE) return "FFEDE9FE";
  return "FFFEF3C7";
};

export interface CaseFollowup {
  owner: string;
  todo: string;
}

const EMPTY: CaseFollowup = { owner: "", todo: "" };

interface Step {
  title: string;
  owner: string;
  items: string[];
}

const filled = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";

/** ต่อขั้นตอนที่ยังค้างเป็นข้อความหลายบรรทัด และเลือกเจ้าของขั้นแรกเป็น Reason Code */
const summarize = (steps: Step[], extraNote?: string): CaseFollowup | null => {
  const pending = steps.filter((s) => s.items.length > 0);
  if (pending.length === 0) return null;
  const lines = pending.map(
    (s, i) => `${i + 1}) ${s.title} [${s.owner}]\n${s.items.map((x) => `   • ${x}`).join("\n")}`
  );
  if (extraNote) lines.push(extraNote);
  return { owner: pending[0].owner, todo: lines.join("\n") };
};

const openerOf = (departmentName?: string | null) =>
  String(departmentName ?? "").trim() || "ฝ่ายผู้แจ้ง";

// ---------- NC ----------

/** raw item จาก /api/record/nc (ก่อน transform) */
export function ncFollowup(record: any): CaseFollowup {
  if (record?.casestatus !== "Pending") return EMPTY;

  const opener = openerOf(record.department_name);
  const inv = record.investigation ?? null;

  const initial: string[] = [];
  if (!record.actual_price || Number(record.actual_price) === 0) {
    initial.push("กรอกมูลค่าความเสียหายจริง (Actual Cost)");
  }

  const safety: string[] = [];
  const compliance: string[] = [];

  if (!inv) {
    safety.push(
      "ยังไม่เริ่มสอบสวน — กรอกสาเหตุหลัก (Root Cause)",
      "กรอกการวิเคราะห์สาเหตุ (Cause Analysis)",
      "กรอกแผนมาตรการป้องกัน พร้อมวันที่วางแผนและวันที่ดำเนินการเสร็จ"
    );
    compliance.push("ระบุประเภทการเคลม", "กรอกมูลค่าหัวข้อเคลมและค่าใช้จ่าย (อย่างน้อย 1 รายการ)");
  } else {
    if (!filled(inv.root_cause)) safety.push("กรอกสาเหตุหลัก (Root Cause)");
    if (!filled(inv.root_cause_analysis)) safety.push("กรอกการวิเคราะห์สาเหตุ (Cause Analysis)");

    const actions: any[] = inv.corrective_actions ?? [];
    const noPlan = actions.filter((a) => !a.plan_date).length;
    const notDone = actions.filter((a) => !a.action_completed_date).length;
    if (noPlan > 0) safety.push(`ระบุวันที่วางแผนมาตรการป้องกัน (ขาด ${noPlan}/${actions.length} มาตรการ)`);
    if (notDone > 0) safety.push(`ระบุวันที่ดำเนินการมาตรการเสร็จ (ขาด ${notDone}/${actions.length} มาตรการ)`);

    if (!filled(inv.claim_type)) compliance.push("ระบุประเภทการเคลม");
    const claimValues = [
      inv.insurance_claim,
      inv.product_resellable,
      inv.remaining_damage_cost,
      inv.driver_cost,
      inv.company_cost,
    ].map((v) => Number(v) || 0);
    if (!claimValues.some((v) => v > 0)) {
      compliance.push("กรอกมูลค่าหัวข้อเคลมและค่าใช้จ่าย (อย่างน้อย 1 รายการ)");
    }
  }

  return (
    summarize([
      { title: "ข้อมูลแจ้งเหตุ", owner: opener, items: initial },
      { title: "หน้าสอบสวน — สาเหตุและมาตรการป้องกัน", owner: OWNER_SAFETY, items: safety },
      { title: "หน้าสอบสวน — ข้อมูลการเคลมและค่าใช้จ่าย", owner: OWNER_COMPLIANCE, items: compliance },
    ]) ?? {
      // backend ปิดเคสให้เองหลังบันทึก (ncacdb services/nc_case_closing.py) — ถ้ายังเจอแปลว่าข้อมูลถูกแก้นอกฟอร์ม
      owner: OWNER_SAFETY,
      todo: "ข้อมูลครบทุกขั้นแล้ว — บันทึกเอกสารอีกครั้ง ระบบจะปิดเคสเป็น Completed ให้อัตโนมัติ",
    }
  );
}

// ---------- AC ----------

/**
 * @param record raw item จาก /api/record/ac (ก่อน transform)
 * @param investigation ใบสอบสวนฉบับเต็มจาก /api/investigate/ac/root-causes (undefined = ยังไม่เริ่ม)
 * @param investigationKnown false เมื่อดึงใบสอบสวนไม่สำเร็จ — ตอบแบบตรวจสอบไม่ได้แทนการเดา
 */
export function acFollowup(record: any, investigation: any, investigationKnown: boolean): CaseFollowup {
  if (record?.casestatus !== "Pending") return EMPTY;

  const opener = openerOf(record.department_name);
  const docLabel = getCaseClosingDocLabel();
  const hasClosingDoc = record.docs?.[0]?.[CASE_CLOSING_DOC] === DOC_STATUS.attached;

  if (hasClosingDoc || investigation?.is_complete) {
    return {
      owner: opener,
      todo: hasClosingDoc
        ? `แนบ${docLabel}แล้ว — กดปุ่ม 'ปิดเคส' ในเอกสารเพื่อเปลี่ยนสถานะเป็น Completed`
        : "ฟอร์มสอบสวนครบแล้ว — กดปุ่ม 'ปิดเคส' ในเอกสารเพื่อเปลี่ยนสถานะเป็น Completed",
    };
  }

  if (!investigationKnown) {
    return { owner: OWNER_SAFETY, todo: "ดึงข้อมูลใบสอบสวนไม่สำเร็จ — ตรวจสอบในเอกสารโดยตรง" };
  }

  const safety: string[] = [];
  const inv = investigation;
  if (!inv) {
    safety.push(
      "ยังไม่เริ่มสอบสวน — เลือกชนิดอุบัติเหตุ / ระดับความรุนแรง / รายละเอียด / ข้อสรุปหลีกเลี่ยงได้หรือไม่",
      "ระบุสาเหตุที่แท้จริงอย่างน้อย 1 ข้อ พร้อมประเภท 5M1E",
      "ระบุมาตรการของทุกสาเหตุ พร้อมผู้รับผิดชอบและวันที่วางแผน",
      "ระบุผู้เข้าร่วมสอบสวนอย่างน้อย 1 คน"
    );
  } else {
    if (!(inv.accident_types?.length > 0)) safety.push("เลือกชนิดอุบัติเหตุ");
    if (!filled(inv.severity_level)) safety.push("เลือกระดับความรุนแรง");
    if (!filled(inv.accident_description)) safety.push("กรอกรายละเอียดอุบัติเหตุ");
    if (!filled(inv.avoidability)) safety.push("สรุปว่าหลีกเลี่ยงได้หรือไม่");

    const rootCauses: any[] = inv.root_causes ?? [];
    const measures: any[] = inv.measures ?? [];
    if (rootCauses.length === 0) {
      safety.push("ระบุสาเหตุที่แท้จริงอย่างน้อย 1 ข้อ พร้อมประเภท 5M1E");
      safety.push("ระบุมาตรการของทุกสาเหตุ พร้อมผู้รับผิดชอบและวันที่วางแผน");
    } else {
      const rcIncomplete = rootCauses.filter((rc) => !filled(rc.root_cause) || !filled(rc.category)).length;
      if (rcIncomplete > 0) {
        safety.push(`กรอกสาเหตุที่แท้จริงและประเภท 5M1E ให้ครบ (ขาด ${rcIncomplete}/${rootCauses.length} สาเหตุ)`);
      }
      const rcNoMeasure = rootCauses.filter((rc) => !measures.some((m) => m.root_cause_id === rc.id)).length;
      if (rcNoMeasure > 0) {
        safety.push(`เพิ่มมาตรการให้ทุกสาเหตุ (ยังไม่มีมาตรการ ${rcNoMeasure}/${rootCauses.length} สาเหตุ)`);
      }
      const rcIds = new Set(rootCauses.map((rc) => rc.id));
      const linked = measures.filter((m) => rcIds.has(m.root_cause_id));
      const mIncomplete = linked.filter((m) => !filled(m.measure) || !filled(m.pic_contract) || !m.plan_date).length;
      if (mIncomplete > 0) {
        safety.push(`กรอกมาตรการ / ผู้รับผิดชอบ / วันที่วางแผน ให้ครบ (ขาด ${mIncomplete}/${linked.length} มาตรการ)`);
      }
    }
    if (!(inv.investigators ?? []).some((p: any) => filled(p.name))) {
      safety.push("ระบุผู้เข้าร่วมสอบสวนอย่างน้อย 1 คน");
    }
  }

  return (
    summarize(
      [{ title: "หน้าสอบสวน (ส่วนที่ 2)", owner: OWNER_SAFETY, items: safety }],
      `→ ครบแล้วกดปุ่ม 'ปิดเคส' [${opener}] — หรือแนบ${docLabel}ในหัวข้อเอกสารแนบแทนการกรอกฟอร์มสอบสวน`
    ) ?? {
      // backend ยังไม่ตอบ is_complete ทั้งที่ข้อมูลครบ — ให้บันทึกฟอร์มสอบสวนอีกครั้ง
      owner: OWNER_SAFETY,
      todo: "ฟอร์มสอบสวนดูครบแล้ว — กดบันทึกหน้าสอบสวนอีกครั้ง แล้วกดปุ่ม 'ปิดเคส'",
    }
  );
}
