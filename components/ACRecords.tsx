"use client";
import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";

import { LordIcon } from "./LordIcon";
import {
  FileSpreadsheet,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  FilterX,
} from "lucide-react";
import { RecordFilter, RecordFilterResult, RecordFilterRef } from "./ui/record-filter";
import { ColumnFilterDropdown, ColumnFilterOption } from "./ui/column-filter-dropdown";
import { CaseStatCards, expandStatusFilter, isCompletedStatus } from "./ui/case-stat-cards";
import Swal from "sweetalert2";
import { sendErrorLog } from '@/lib/logError';
import { documentRole } from "@/lib/documentRole";
import {
  RECORD_FILTER_DEPARTMENT_IDS,
  findDepartmentId,
  findSiteId,
} from "@/lib/departments";
import { useUiTheme } from "@/lib/useUiTheme";
import { AC_CAUSE_CATEGORY_LABELS } from "@/lib/printDocument";
import type { acRootCauseItem } from "@/lib/caseReport";
import {
  FOLLOWUP_OWNER_HEADER,
  FOLLOWUP_TODO_HEADER,
  acFollowup,
  followupOwnerFill,
} from "@/lib/caseFollowup";
import { downloadStyledWorkbook, exportedAtText } from "@/lib/excelExport";

interface ACRecord {
  id: string;
  date: string;
  customer: string;
  origin_name: string;
  reporter: string;
  site: string;
  department: string;
  fault_party: string;
  plateNumber: string;
  driver: string;
  status: string;
  description: string;
  location: string;
  priority: string;
  estimated_cost?: number;
  actual_price?: number;
  date_event: string;
  driver_role_name: string;
  vehicle_head_plate: string;
  vehicle_tail_plate: string;
  drug_test: string;
  drug_test_result: string;
  alcohol_test: string;
  alcohol_test_result: string;
  province_name: string;
  district_name: string;
  sub_district_name: string;
  product_damage: string;
  product_damage_details: string;
  estimated_goods_damage_value: number;
  actual_goods_damage_value: number;
  truck_damage: string;
  truck_damage_details: string;
  estimated_vehicle_damage_value: number;
  actual_vehicle_damage_value: number;
  breakdown_status: string;
}

interface FilterCriteria {
  start_date?: string;
  end_date?: string;
  document_no?: string;
  vehicle_plate?: string;
}

interface ColumnFilters {
  casestatus: string[];
  priority: string[];
  site_id: string[];
  department_id: string[];
  driver_id: string[];
  client_id: string[];
  breakdown_status: string[];
  reporter_id: string[];
  origin_id: string[];
}

const EMPTY_COLUMN_FILTERS: ColumnFilters = {
  casestatus: [],
  priority: [],
  site_id: [],
  department_id: [],
  driver_id: [],
  client_id: [],
  breakdown_status: [],
  reporter_id: [],
  origin_id: [],
};

const STATUS_OPTIONS: ColumnFilterOption[] = [
  { value: "Pending", label: "🟡 Pending" },
  { value: "Completed", label: "🟢 Completed" },
  { value: "Voided", label: "🔴 Voided" },
];

const PRIORITY_OPTIONS: ColumnFilterOption[] = [
  { value: "Minor", label: "🟡 Minor" },
  { value: "Major", label: "🟠 Major" },
  { value: "Crisis", label: "🔴 Crisis" },
];

const BREAKDOWN_OPTIONS: ColumnFilterOption[] = [
  { value: "วิ่งต่อได้", label: "ได้" },
  { value: "ไม่สามารถวิ่งต่อได้", label: "ไม่ได้" },
];

/** ชนิดคอลัมน์ใน Excel (ไม่ระบุ = ข้อความสั้น) */
const AC_COLUMN_KINDS = {
  'ปีที่บันทึกเหตุ': 'center',
  'เดือนที่บันทึกเหตุ': 'center',
  'วันที่บันทึกเหตุ': 'center',
  'เวลาที่บันทึกเหตุ': 'center',
  'วันและเวลา เกิดเหตุ': 'center',
  'ระดับความรุนแรง': 'center',
  'สถานะ': 'center',
  'รถวิ่งงานต่อ': 'center',
  'การตรวจสารเสพติด': 'center',
  'การตรวจแอลกอฮอล์': 'center',
  'ความเสียหายของสินค้า': 'center',
  'ความเสียหายของรถ': 'center',
  'รายละเอียด': 'long',
  'สถานที่เกิดเหตุ': 'long',
  'รายละเอียดความเสียหายของสินค้า': 'long',
  'รายละเอียดความเสียหายของรถ': 'long',
  'สาเหตุที่แท้จริง (Root Cause)': 'long',
  'มูลค่าความเสียหายประมาณการ': 'money',
  'มูลค่าความเสียหายจริง': 'money',
} as const;

export const ACRecordsComponent = () => {
  const [records, setRecords] = useState<ACRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const filterRef = useRef<RecordFilterRef>(null);
  const { theme } = useUiTheme();

  // Pagination / sorting state (server-side now)
  const [page, setPage] = useState(1);
  const [statsRefreshKey, setStatsRefreshKey] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [totalRecords, setTotalRecords] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [sortBy, setSortBy] = useState("record_datetime");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  // Filter states
  const [filterCriteria, setFilterCriteria] = useState<FilterCriteria>({});
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>(EMPTY_COLUMN_FILTERS);
  const prevFilterKeyRef = useRef<string>("");
  // RecordFilter applies its default date range on mount; skip the very first
  // fetch until that lands, so we don't briefly fetch/show an unfiltered page.
  const [filterReady, setFilterReady] = useState(false);

  const [dropdownData, setDropdownData] = useState<{
    sites: any[];
    drivers: any[];
    departments: any[];
    clients: any[];
    reporters: any[];
    locations: any[];
  }>({
    sites: [],
    drivers: [],
    departments: [],
    clients: [],
    reporters: [],
    locations: [],
  });

  const loadDrivers = useCallback(async () => {
    if (dropdownData.drivers.length > 0) return;
    try {
      const res = await fetch("/api/list", { headers: { "X-Api-Path": "/masterdrivers" } });
      const data = await res.json();
      const sorted = data.sort((a: any, b: any) => {
        const nameA = `${a.first_name || ""} ${a.last_name || ""}`.trim().toLowerCase();
        const nameB = `${b.first_name || ""} ${b.last_name || ""}`.trim().toLowerCase();
        return nameA.localeCompare(nameB, 'th');
      });
      setDropdownData((prev) => ({ ...prev, drivers: sorted }));
    } catch (error) {
      console.error("Error fetching drivers:", error);
    }
  }, [dropdownData.drivers.length]);

  const loadClients = useCallback(async () => {
    if (dropdownData.clients.length > 0) return;
    try {
      const res = await fetch("/api/list", { headers: { "X-Api-Path": "/clients" } });
      const data = await res.json();
      const sorted = (data || []).filter((c: any) => c.client_id !== 0).sort((a: any, b: any) => {
        return (a.client_name || "").localeCompare(b.client_name || "", 'th');
      });
      setDropdownData((prev) => ({ ...prev, clients: sorted }));
    } catch (error) {
      console.error("Error fetching clients:", error);
    }
  }, [dropdownData.clients.length]);

  const loadReporters = useCallback(async () => {
    if (dropdownData.reporters.length > 0) return;
    try {
      const res = await fetch("/api/list", { headers: { "X-Api-Path": "/users" } });
      const data = await res.json();
      const sorted = (data || []).sort((a: any, b: any) => {
        const nameA = `${a.firstname || ""} ${a.lastname || ""}`.trim().toLowerCase();
        const nameB = `${b.firstname || ""} ${b.lastname || ""}`.trim().toLowerCase();
        return nameA.localeCompare(nameB, 'th');
      });
      setDropdownData((prev) => ({ ...prev, reporters: sorted }));
    } catch (error) {
      console.error("Error fetching reporters:", error);
    }
  }, [dropdownData.reporters.length]);

  const loadLocations = useCallback(async () => {
    if (dropdownData.locations.length > 0) return;
    try {
      const res = await fetch("/api/list", { headers: { "X-Api-Path": "/locations" } });
      const data = await res.json();
      const sorted = (data || []).sort((a: any, b: any) => {
        return (a.location_name || "").localeCompare(b.location_name || "", 'th');
      });
      setDropdownData((prev) => ({ ...prev, locations: sorted }));
    } catch (error) {
      console.error("Error fetching locations:", error);
    }
  }, [dropdownData.locations.length]);

  useEffect(() => {
    const fetchDropdownData = async () => {
      try {
        const responses = await Promise.all([
          fetch("/api/list", {
            headers: { "X-Api-Path": "/sites" },
          }),
          fetch("/api/list", {
            headers: { "X-Api-Path": "/departments" },
          }),
        ]);

        const [sitesData, departmentsData] = await Promise.all(
          responses.map((res) => res.json())
        );

        const sortedSites = sitesData.sort((a: any, b: any) => {
          const nameA = (a.site_name_th || a.site_name || "").toLowerCase();
          const nameB = (b.site_name_th || b.site_name || "").toLowerCase();
          return nameA.localeCompare(nameB, 'th');
        });

        const sortedDepartments = departmentsData.sort((a: any, b: any) => {
          const nameA = (a.department_name_th || a.department_name || "").toLowerCase();
          const nameB = (b.department_name_th || b.department_name || "").toLowerCase();
          return nameA.localeCompare(nameB, 'th');
        });

        setDropdownData((prev) => ({
          ...prev,
          sites: sortedSites,
          departments: sortedDepartments,
        }));

      } catch (error) {
        console.error("Error fetching AC dropdown data:", error);
        sendErrorLog('ACRecords/fetchDropdownData', error instanceof Error ? error : String(error));
      }
    };

    fetchDropdownData();
    // Column filter dropdowns need options up-front (no lazy onOpen), so load eagerly on mount.
    loadDrivers();
    loadClients();
    loadReporters();
    loadLocations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFilterChange = useCallback((filters: RecordFilterResult) => {
    const key = JSON.stringify(filters);
    const changed = prevFilterKeyRef.current !== "" && prevFilterKeyRef.current !== key;
    const isFirst = prevFilterKeyRef.current === "";
    prevFilterKeyRef.current = key;
    setFilterCriteria(filters);
    setFilterReady(true);
    // Only jump back to page 1 when the filter actually changed (a triggerSearch()
    // refresh after void must keep the current page, not reset it).
    if (changed || isFirst) setPage(1);
  }, []);

  const formatDate = (dateString: string) => {
    const [year, month, day] = dateString.split("T")[0].split("-");
    const [hours, minutes, seconds] = dateString
      .split("T")[1]
      .split(".")[0]
      .split(":");
    return `${day}/${month}/${year}, ${hours}:${minutes}`;
  };

  const transformRecords = (items: any[]): ACRecord[] =>
    items.map((record: any) => ({
      id: record.document_no_ac,
      date: record.record_datetime,
      date_event: record.incident_datetime,
      customer: record.client_name,
      origin_name: record.origin_name,
      reporter: record.reporter_name,
      site: record.site_name,
      department: record.department_name,
      fault_party: record.fault_party,
      plateNumber: record.vehicle_truckno,
      driver: record.driver_name,
      driver_role_name: record.driver_role_name,
      vehicle_head_plate: record.vehicle_head_plate,
      vehicle_tail_plate: record.vehicle_tail_plate,
      breakdown_status: record.breakdown_status,
      drug_test: record.drug_test,
      drug_test_result: record.drug_test_result,
      alcohol_test: record.alcohol_test,
      alcohol_test_result: record.alcohol_test_result,
      status: record.casestatus,
      priority: record.priority,
      description: record.case_details,
      location: record.case_location,
      province_name: record.province_name,
      district_name: record.district_name,
      sub_district_name: record.sub_district_name,
      product_damage: record.product_damage,
      product_damage_details: record.product_damage_details,
      estimated_goods_damage_value: record.estimated_goods_damage_value,
      actual_goods_damage_value: record.actual_goods_damage_value,
      truck_damage: record.truck_damage,
      truck_damage_details: record.truck_damage_details,
      estimated_vehicle_damage_value: record.estimated_vehicle_damage_value,
      actual_vehicle_damage_value: record.actual_vehicle_damage_value,
      estimated_cost: (record.estimated_goods_damage_value + record.estimated_vehicle_damage_value),
      actual_price: (record.actual_goods_damage_value + record.actual_vehicle_damage_value),
    }));

  const buildQueryParams = useCallback((pageArg: number, pageSizeArg: number) => {
    const params = new URLSearchParams();
    if (filterCriteria.start_date) params.append("start_date", filterCriteria.start_date);
    if (filterCriteria.end_date) params.append("end_date", filterCriteria.end_date);
    if (filterCriteria.document_no) params.append("document_no_ac", filterCriteria.document_no);
    if (filterCriteria.vehicle_plate) params.append("vehicle_plate", filterCriteria.vehicle_plate);

    expandStatusFilter(columnFilters.casestatus).forEach((v) => params.append("casestatus", v));
    columnFilters.priority.forEach((v) => params.append("priority", v));
    columnFilters.site_id.forEach((v) => params.append("site_id", v));
    columnFilters.department_id.forEach((v) => params.append("department_id", v));
    columnFilters.driver_id.forEach((v) => params.append("driver_id", v));
    columnFilters.client_id.forEach((v) => params.append("client_id", v));
    columnFilters.reporter_id.forEach((v) => params.append("reporter_id", v));
    columnFilters.origin_id.forEach((v) => params.append("origin_id", v));
    columnFilters.breakdown_status.forEach((v) => params.append("breakdown_status", v));

    params.append("page", String(pageArg));
    params.append("page_size", String(pageSizeArg));
    params.append("sort_by", sortBy);
    params.append("sort_order", sortOrder);
    return params;
  }, [filterCriteria, columnFilters, sortBy, sortOrder]);

  // การ์ดสรุปนับตามตัวกรองเดียวกับตาราง (CaseStatCards แทนที่ casestatus/หน้าเอง)
  const statsParams = useMemo(() => buildQueryParams(1, 1), [buildQueryParams]);

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    try {
      const params = buildQueryParams(page, pageSize);
      const response = await fetch(`/api/record/ac?${params.toString()}`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      });

      if (response.ok) {
        const data = await response.json();
        const transformedRecords = transformRecords(data.items || []);
        setRecords(transformedRecords);
        setTotalRecords(data.total ?? 0);
        setTotalPages(data.total_pages ?? 1);
      } else {
        console.error("AC Search failed");
        sendErrorLog('ACRecords/handleSearch', `AC Search failed with status ${response}`);
      }
    } catch (error) {
      console.error("Error searching AC records:", error);
      sendErrorLog('ACRecords/handleSearch', error instanceof Error ? error : String(error));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildQueryParams, page, pageSize]);

  useEffect(() => {
    if (!filterReady) return;
    fetchRecords();
  }, [fetchRecords, filterReady]);

  const handleColumnFilterApply = (key: keyof ColumnFilters) => (values: string[]) => {
    setColumnFilters((prev) => ({ ...prev, [key]: values }));
    setPage(1);
  };

  const hasColumnFilters = Object.values(columnFilters).some((arr) => arr.length > 0);

  const handleClearColumnFilters = () => {
    setColumnFilters(EMPTY_COLUMN_FILTERS);
    setPage(1);
  };

  const handleHeaderSort = (key: string) => {
    setSortOrder(sortBy === key && sortOrder === "asc" ? "desc" : "asc");
    setSortBy(key);
  };

  const getSortIcon = (key: string) => {
    if (sortBy !== key) {
      return <ArrowUpDown size={14} className="text-gray-400" />;
    }
    return sortOrder === "asc" ? (
      <ArrowUp size={14} className="text-blue-600" />
    ) : (
      <ArrowDown size={14} className="text-blue-600" />
    );
  };

  // Distinct value lists for the column filter dropdowns
  const siteOptions: ColumnFilterOption[] = useMemo(
    () =>
      dropdownData.sites.map((s: any) => ({
        value: s.site_id?.toString() || "",
        label: s.site_name_th || s.site_name || "ไม่ระบุชื่อ",
      })),
    [dropdownData.sites]
  );

  const departmentOptions: ColumnFilterOption[] = useMemo(
    () =>
      dropdownData.departments
        .filter((d: any) => RECORD_FILTER_DEPARTMENT_IDS.includes(Number(d.department_id)))
        .map((d: any) => ({
          value: d.department_id?.toString() || "",
          label: d.department_name_th || d.department_name || "ไม่ระบุชื่อ",
        })),
    [dropdownData.departments]
  );

  const driverOptions: ColumnFilterOption[] = useMemo(
    () =>
      dropdownData.drivers.map((d: any) => ({
        value: d.driver_id?.toString() || "",
        label: `${d.first_name || ""} ${d.last_name || ""}`.trim() || "ไม่ระบุชื่อ",
      })),
    [dropdownData.drivers]
  );

  const clientOptions: ColumnFilterOption[] = useMemo(
    () =>
      dropdownData.clients.map((c: any) => ({
        value: c.client_id?.toString() || "",
        label: c.client_name || "ไม่ระบุชื่อ",
      })),
    [dropdownData.clients]
  );

  const reporterOptions: ColumnFilterOption[] = useMemo(
    () =>
      dropdownData.reporters.map((r: any) => ({
        value: r.id?.toString() || "",
        label: `${r.firstname || ""} ${r.lastname || ""}`.trim() || "ไม่ระบุชื่อ",
      })),
    [dropdownData.reporters]
  );

  const locationOptions: ColumnFilterOption[] = useMemo(
    () =>
      dropdownData.locations.map((l: any) => ({
        value: l.location_id?.toString() || "",
        label: l.location_name || "ไม่ระบุชื่อ",
      })),
    [dropdownData.locations]
  );

  // breakdown_status is only ever "วิ่งต่อได้" / "ไม่สามารถวิ่งต่อได้" (set from
  // the form's SearchableSelect) or empty — render blank when it's empty rather
  // than a placeholder like "ไม่ระบุ".
  const getBreakdownLabel = (status: string) => {
    if (status === "วิ่งต่อได้") return { text: "ได้", className: "text-emerald-600" };
    if (status === "ไม่สามารถวิ่งต่อได้") return { text: "ไม่ได้", className: "text-red-600" };
    return { text: "ได้", className: "text-emerald-600" };
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "Voided":
        return "bg-red-100 text-red-800 border-red-200";
      case "Pending":
        return "bg-yellow-100 text-yellow-800 border-yellow-200";
      case "Completed":
      case "Completed Investigate": // ค่าเก่าของเคสที่ปิดไว้ก่อนเปลี่ยนมาบันทึกเป็น "Completed"
        return "bg-green-100 text-green-800 border-green-200";
      default:
        return "bg-gray-100 text-gray-800 border-gray-200";
    }
  };

  const getPriorityIcon = (priority: string) => {
    if (!priority) {
      return {
        icon: "⚪",
        color: "text-gray-600",
        bgColor: "bg-gray-50",
        borderColor: "border-gray-200",
        label: "ไม่ระบุ",
      };
    }

    switch (priority.toLowerCase()) {
      case "minor":
        return {
          icon: "🟡",
          color: "text-yellow-600",
          bgColor: "bg-yellow-50",
          borderColor: "border-yellow-200",
          label: "Minor",
        };

      case "major":
        return {
          icon: "🟠",
          color: "text-orange-600",
          bgColor: "bg-orange-50",
          borderColor: "border-orange-200",
          label: "Major",
        };
      case "crisis":
        return {
          icon: "🔴",
          color: "text-red-600",
          bgColor: "bg-red-50",
          borderColor: "border-red-200",
          label: "Crisis",
        };
      default:
        return {
          icon: "⚪",
          color: "text-gray-600",
          bgColor: "bg-gray-50",
          borderColor: "border-gray-200",
          label: priority,
        };
    }
  };

  const handleRouter = (id: string) => {

    window.open(`/ac-form?doc=${id}`, "_blank");
  };

  const handleVoided = (id: string) => {

    const userData = localStorage.getItem("userData");
    if (!userData) {
      Swal.fire({
        title: "ไม่สามารถลบได้",
        text: "ไม่พบข้อมูลผู้ใช้ กรุณาเข้าสู่ระบบใหม่",
        icon: "error"
      });
      return;
    }

    const parsedUserData = JSON.parse(userData);
    const currentUserName = `${parsedUserData.firstname || ""} ${parsedUserData.lastname || ""}`.trim();
    const currentDepartmentId = parsedUserData.department_id ?? null;

    const selectedRecord = records.find((record) => record.id === id);
    if (!selectedRecord) {
      Swal.fire({
        title: "ไม่พบรายการ",
        text: "ไม่พบรายการที่ต้องการลบ",
        icon: "error"
      });
      return;
    }

    const isViewOnly = documentRole({
      departmentId: findDepartmentId(dropdownData.departments, selectedRecord.department),
      siteId: findSiteId(dropdownData.sites, selectedRecord.site),
      reporterName: selectedRecord.reporter,
      currentUserName,
      currentDepartmentId,
    });

    if (isViewOnly) {
      Swal.fire({
        title: "ไม่สามารถลบได้",
        text: "คุณไม่ใช่เจ้าของรายการนี้",
        icon: "error"
      });
      return;
    }

    Swal.fire({
      title: "คุณแน่ใจที่จะลบ หรือไม่",
      text: "รายการที่คุณจะลบ คือ " + id,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#3085d6",
      cancelButtonColor: "#d33",
      confirmButtonText: "ใช่",
      cancelButtonText: "ไม่"
    }).then(async (result) => {
      if (result.isConfirmed) {
        const res = await fetch("/api/document/ac", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ 'document_no_ac': id, 'casestatus': 'Voided' }),
        });
        const data = await res.json();
        if (res.ok) {
          Swal.fire({
            title: "สำเร็จ!",
            text: "คุณลบรายการนี้สำเร็จแล้ว",
            icon: "success"
          });
          filterRef.current?.triggerSearch();
          setStatsRefreshKey((k) => k + 1);
        } else {
          Swal.fire({
            title: "ไม่สำเร็จ!",
            text: "โปรดลองใหม่อีกครั้ง",
            icon: "error"
          });
        }
      }
    });

  }

  const exportToExcel = async () => {
    setIsExporting(true);
    try {
      const params = buildQueryParams(1, 5000);
      const response = await fetch(`/api/record/ac?${params.toString()}`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });

      if (!response.ok) {
        Swal.fire({
          title: "ไม่สำเร็จ!",
          text: "ไม่สามารถดึงข้อมูลสำหรับ Export ได้",
          icon: "error",
        });
        return;
      }

      const data = await response.json();

      if ((data.total_pages ?? 1) > 1) {
        Swal.fire({
          icon: "warning",
          title: "ข้อมูลมากเกินไป",
          text: "มีข้อมูลมากกว่า 5,000 รายการ กรุณาแคบช่วงวันที่หรือตัวกรองก่อน Export",
        });
        return;
      }

      const exportRecords = transformRecords(data.items || []);

      if (exportRecords.length === 0) {
        Swal.fire({
          title: "ไม่มีข้อมูล",
          text: "ไม่มีข้อมูลให้ Export",
          icon: "warning"
        });
        return;
      }

      // สาเหตุที่แท้จริง (Root Cause) + ใบสอบสวน มาจากผลการสอบสวน ไม่ได้มากับ list ของ AC — ถ้าดึงไม่ได้ให้ export ต่อโดยเว้นว่าง
      let rootCausesByDoc: Record<string, acRootCauseItem[]> = {};
      let investigationsByDoc: Record<string, any> = {};
      let investigationsKnown = false;
      const rcResponse = await fetch("/api/investigate/ac/root-causes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ document_nos: exportRecords.map(r => r.id) }),
      }).catch(() => null);
      if (rcResponse?.ok) {
        const rcData = await rcResponse.json();
        rootCausesByDoc = rcData.root_causes || {};
        investigationsByDoc = rcData.investigations || {};
        investigationsKnown = true;
      } else {
        sendErrorLog('ACRecords/exportToExcel', `root-causes fetch failed: ${rcResponse?.status ?? 'network'}`);
      }

      const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

      const rawItems: any[] = data.items || [];

      const excelData = exportRecords.map((record, idx) => {
        const followup = acFollowup(rawItems[idx], investigationsByDoc[record.id], investigationsKnown);
        let reportYear = '';
        let reportMonth = '';
        let reportDate = '';
        let reportTime = '';

        if (record.date) {
          const date = new Date(record.date);
          reportYear = date.getFullYear().toString();
          reportMonth = thaiMonths[date.getMonth()];
          reportDate = `${date.getDate().toString().padStart(2, '0')}/${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getFullYear()}`;
          reportTime = `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
        }
        // เรียงลำดับตรงกันระหว่างสองคอลัมน์ เพื่อให้จับคู่สาเหตุกับประเภทได้
        const rootCauses = (rootCausesByDoc[record.id] || []).filter(rc => rc.root_cause || rc.category);
        return {
          'เลขที่เอกสาร': record.id,
          'ปีที่บันทึกเหตุ': reportYear,
          'เดือนที่บันทึกเหตุ': reportMonth,
          'วันที่บันทึกเหตุ': reportDate,
          'เวลาที่บันทึกเหตุ': reportTime,
          'วันและเวลา เกิดเหตุ': record.date_event ? formatDate(record.date_event) : '',
          'ลักษณะความรับผิดจากอุบัติเหตุ': record.fault_party || '',
          'ระดับความรุนแรง': record.priority || '',
          'สถานะ': record.status || '',
          'ลูกค้า': record.customer || '',
          'ต้นทาง/แพล้น': record.origin_name || '',
          'ผู้รายงาน': record.reporter || '',
          'สำนักงาน/ศูนย์': record.site || '',
          'แผนก': record.department || '',
          'พนักงานขับรถ': record.driver || '',
          'ตำแหน่งพนักงานขับรถ': record.driver_role_name || '',
          'เบอร์รถ': record.plateNumber || '',
          'ทะเบียนหัวรถ': record.vehicle_head_plate || '',
          'ทะเบียนหางรถ': record.vehicle_tail_plate || '',
          'รถวิ่งงานต่อ': record.breakdown_status || '',
          'การตรวจสารเสพติด': record.drug_test || '',
          'ผลการตรวจสารเสพติด': record.drug_test_result || '',
          'การตรวจแอลกอฮอล์': record.alcohol_test || '',
          'ผลการตรวจแอลกอฮอล์': record.alcohol_test_result || '',
          'รายละเอียด': record.description || '',
          'สถานที่เกิดเหตุ': record.location || '',
          'จังหวัด': record.province_name || '',
          'อำเภอ': record.district_name || '',
          'ตำบล': record.sub_district_name || '',
          'ความเสียหายของสินค้า': record.product_damage || '',
          'รายละเอียดความเสียหายของสินค้า': record.product_damage_details || '',
          'ความเสียหายของรถ': record.truck_damage || '',
          'รายละเอียดความเสียหายของรถ': record.truck_damage_details || '',
          'มูลค่าความเสียหายประมาณการ': record.estimated_cost != null ? Number(record.estimated_cost) : null,
          'มูลค่าความเสียหายจริง': record.actual_price != null ? Number(record.actual_price) : null,
          'สาเหตุที่แท้จริง (Root Cause)': rootCauses.map(rc => rc.root_cause || '-').join(', '),
          'ประเภทสาเหตุ (5M1E)': rootCauses
            .map(rc => (rc.category && AC_CAUSE_CATEGORY_LABELS[rc.category]) || rc.category || '-')
            .join(', '),
          [FOLLOWUP_OWNER_HEADER]: followup.owner,
          [FOLLOWUP_TODO_HEADER]: followup.todo,
        };
      });

      const now = new Date();
      const dateStr = now.toLocaleDateString('th-TH', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).replace(/\//g, '-');
      const timeStr = now.toLocaleTimeString('th-TH', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }).replace(/:/g, '-');
      const fileName = `AC_${dateStr}_${timeStr}.xlsx`;

      await downloadStyledWorkbook(fileName, [
        {
          name: 'AC Records',
          title: 'รายงานบันทึกอุบัติเหตุ AC (Accident)',
          subtitle: exportedAtText(excelData.length),
          rows: excelData,
          kinds: {
            ...AC_COLUMN_KINDS,
            [FOLLOWUP_OWNER_HEADER]: 'text',
            [FOLLOWUP_TODO_HEADER]: 'wrap',
          },
          highlight: [FOLLOWUP_OWNER_HEADER, FOLLOWUP_TODO_HEADER],
          cellFill: { [FOLLOWUP_OWNER_HEADER]: followupOwnerFill },
        },
      ]);

      Swal.fire({
        title: "สำเร็จ!",
        text: `Export ข้อมูล ${exportRecords.length} รายการเรียบร้อย`,
        icon: "success",
        timer: 2000
      });
    } catch (error) {
      console.error("Error exporting AC records:", error);
      sendErrorLog('ACRecords/exportToExcel', error instanceof Error ? error : String(error));
      Swal.fire({
        title: "ไม่สำเร็จ!",
        text: "เกิดข้อผิดพลาดระหว่าง Export",
        icon: "error"
      });
    } finally {
      setIsExporting(false);
    }
  }

  const extraFilterCount =
    (filterCriteria.document_no ? 1 : 0) +
    (filterCriteria.vehicle_plate ? 1 : 0) +
    Object.values(columnFilters).reduce((sum, arr) => sum + (arr.length > 0 ? 1 : 0), 0);

  return (
    <div className={`min-h-screen ${theme === "Dark" ? "bg-gradient-to-br from-slate-800 via-slate-700 to-[#3d5578]" : "bg-[#d1ffe1]"} py-6`}>
      <div className="max-w-full m-4 mx-10">
        <RecordFilter
          ref={filterRef}
          type="AC"
          onFilter={handleFilterChange}
          loading={loading}
          className="mb-6 z-[10] relative"
        />

        {filterReady && <CaseStatCards
          endpoint="/api/record/ac"
          baseParams={statsParams}
          activeStatuses={columnFilters.casestatus}
          onSelect={handleColumnFilterApply("casestatus")}
          refreshKey={statsRefreshKey}
          dark={theme === "Dark"}
        />}

        {/* Records Table */}
        {/* Data Table */}
        <div className="bg-white backdrop-blur-md rounded-2xl shadow-xl border border-white/30 overflow-hidden relative">
          <div className="p-4 bg-slate-700 border-b border-gray-200">
            <h2 className="text-xl text-white font-semibold">
              ข้อมูล AC Records
            </h2>
            <div className="text-white mt-1 space-y-1">
              <p>พบข้อมูล {totalRecords} รายการ</p>
              {filterCriteria.start_date && filterCriteria.end_date && (
                <p className="text-sm">
                  ช่วงวันที่: {filterCriteria.start_date} ถึง{" "}
                  {filterCriteria.end_date}
                </p>
              )}
              {extraFilterCount > 0 && (
                <p className="text-xs text-gray-200">
                  มีการใช้ตัวกรองเพิ่มเติม: {extraFilterCount} รายการ
                </p>
              )}
            </div>
            <div className="absolute top-4 right-4 flex flex-col sm:flex-row gap-2">
              <button
                onClick={exportToExcel}
                disabled={isExporting}
                className="bg-emerald-600 border border-white hover:bg-emerald-800 text-white px-4 py-2 rounded-lg flex items-center gap-2 transition-all duration-200 shadow-lg hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isExporting ? (
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <FileSpreadsheet size={20} />
                )}
                <span className="hidden sm:inline">Excel</span>
              </button>
            </div>
            <div className="flex flex-wrap justify-end items-center gap-3 text-sm text-gray-600">
              {hasColumnFilters && (
                <button
                  onClick={handleClearColumnFilters}
                  className="flex items-center gap-1.5 text-xs font-medium text-white/90 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg px-2.5 py-1 transition-colors"
                  title="ล้างตัวกรองที่เลือกไว้ในหัวตารางทั้งหมด"
                >
                  <FilterX size={13} />
                  ล้างตัวกรองในตาราง
                </button>
              )}
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="px-2 py-1 rounded border border-white/40 bg-slate-700 text-white text-xs focus:outline-none"
              >
                <option value={25}>25 / หน้า</option>
                <option value={50}>50 / หน้า</option>
                <option value={100}>100 / หน้า</option>
              </select>
              <button
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1 border text-white rounded hover:bg-gray-100 hover:text-gray-600 disabled:opacity-40"
              >
                ก่อนหน้า
              </button>
              <span className="text-gray-200">
                หน้า {page} จาก {totalPages}
              </span>
              <button
                disabled={page === totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 border text-white rounded hover:bg-gray-100 hover:text-gray-600 disabled:opacity-40"
              >
                ถัดไป
              </button>
            </div>
          </div>
          {/* Desktop View */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full border-collapse">
              <thead className="bg-slate-200 shadow-sm">
                <tr>
                  <th className="border border-gray-300 px-3 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide">
                    <div className="flex flex-col gap-1.5 min-w-32">
                      <div
                        className="flex items-center gap-2 cursor-pointer hover:text-emerald-700"
                        onClick={() => handleHeaderSort("document_no_ac")}
                      >
                        <span>ID</span>
                        {getSortIcon("document_no_ac")}
                      </div>
                      <ColumnFilterDropdown
                        label="Priority"
                        options={PRIORITY_OPTIONS}
                        selectedValues={columnFilters.priority}
                        onApply={handleColumnFilterApply("priority")}
                        sortDirection={sortBy === "priority" ? sortOrder : null}
                        onSort={(dir) => { setSortBy("priority"); setSortOrder(dir); }}
                      />
                    </div>
                  </th>
                  <th
                    className="border border-gray-300 px-4 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide cursor-pointer hover:text-emerald-700 transition-colors"
                    onClick={() => handleHeaderSort("record_datetime")}
                  >
                    <div className="flex items-center gap-2">
                      <span>Report Date</span>
                      {getSortIcon("record_datetime")}
                    </div>
                  </th>
                  <th
                    className="border border-gray-300 px-4 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide cursor-pointer hover:text-emerald-700 transition-colors"
                    onClick={() => handleHeaderSort("incident_datetime")}
                  >
                    <div className="flex items-center gap-2">
                      <span>Incident Date</span>
                      {getSortIcon("incident_datetime")}
                    </div>
                  </th>
                  <th className="border border-gray-300 px-4 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide">
                    <ColumnFilterDropdown
                      label="Customer"
                      options={clientOptions}
                      selectedValues={columnFilters.client_id}
                      onApply={handleColumnFilterApply("client_id")}
                      sortDirection={sortBy === "client_name" ? sortOrder : null}
                      onSort={(dir) => { setSortBy("client_name"); setSortOrder(dir); }}
                    />
                  </th>
                  <th className="border border-gray-300 px-4 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide">
                    <ColumnFilterDropdown
                      label="Origin/Plant"
                      options={locationOptions}
                      selectedValues={columnFilters.origin_id}
                      onApply={handleColumnFilterApply("origin_id")}
                      sortDirection={sortBy === "origin_name" ? sortOrder : null}
                      onSort={(dir) => { setSortBy("origin_name"); setSortOrder(dir); }}
                    />
                  </th>
                  <th className="border border-gray-300 px-4 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide">
                    <ColumnFilterDropdown
                      label="Reporter"
                      options={reporterOptions}
                      selectedValues={columnFilters.reporter_id}
                      onApply={handleColumnFilterApply("reporter_id")}
                    />
                  </th>
                  <th className="border border-gray-300 px-4 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide">
                    <ColumnFilterDropdown
                      label="Site"
                      options={siteOptions}
                      selectedValues={columnFilters.site_id}
                      onApply={handleColumnFilterApply("site_id")}
                      sortDirection={sortBy === "site_name" ? sortOrder : null}
                      onSort={(dir) => { setSortBy("site_name"); setSortOrder(dir); }}
                    />
                  </th>
                  <th className="border border-gray-300 px-4 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide">
                    <ColumnFilterDropdown
                      label="Dept."
                      options={departmentOptions}
                      selectedValues={columnFilters.department_id}
                      onApply={handleColumnFilterApply("department_id")}
                      sortDirection={sortBy === "department_name" ? sortOrder : null}
                      onSort={(dir) => { setSortBy("department_name"); setSortOrder(dir); }}
                    />
                  </th>
                  <th className="border border-gray-300 px-4 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide">
                    <ColumnFilterDropdown
                      label="Driver"
                      options={driverOptions}
                      selectedValues={columnFilters.driver_id}
                      onApply={handleColumnFilterApply("driver_id")}
                      sortDirection={sortBy === "driver_name" ? sortOrder : null}
                      onSort={(dir) => { setSortBy("driver_name"); setSortOrder(dir); }}
                    />
                  </th>
                  <th className="border border-gray-300 px-3 py-3 text-center text-[11px] font-semibold text-gray-600 uppercase tracking-wide">
                    <ColumnFilterDropdown
                      label="รถวิ่งงานต่อ"
                      options={BREAKDOWN_OPTIONS}
                      selectedValues={columnFilters.breakdown_status}
                      onApply={handleColumnFilterApply("breakdown_status")}
                    />
                  </th>
                  <th
                    className="border border-gray-300 px-4 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide cursor-pointer hover:text-emerald-700 transition-colors"
                    onClick={() => handleHeaderSort("estimated_cost")}
                  >
                    <div className="flex items-center gap-2" title="มูลค่าความเสียหายประมาณการ">
                      <span>Est.</span>
                      {getSortIcon("estimated_cost")}
                    </div>
                  </th>
                  <th
                    className="border border-gray-300 px-4 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide cursor-pointer hover:text-emerald-700 transition-colors"
                    onClick={() => handleHeaderSort("actual_price")}
                  >
                    <div className="flex items-center gap-2" title="มูลค่าความเสียหายจริง">
                      <span>Act.</span>
                      {getSortIcon("actual_price")}
                    </div>
                  </th>

                  <th className="border border-gray-300 px-4 py-3 text-left text-[11px] font-semibold text-gray-600 uppercase tracking-wide">
                    <ColumnFilterDropdown
                      label="Status"
                      options={STATUS_OPTIONS}
                      selectedValues={columnFilters.casestatus}
                      onApply={handleColumnFilterApply("casestatus")}
                      sortDirection={sortBy === "casestatus" ? sortOrder : null}
                      onSort={(dir) => { setSortBy("casestatus"); setSortOrder(dir); }}
                    />
                  </th>
                  <th className="border border-gray-300 px-4 py-3 text-center text-[11px] font-semibold text-gray-600 uppercase tracking-wide">
                    <span></span>
                  </th>
                </tr>
              </thead>

              <tbody>
                {loading
                  ? Array.from({ length: 5 }).map((_, index) => (
                    <tr key={`loading-${index}`} className="animate-pulse">
                      <td className="border border-gray-200 px-6 py-4">
                        <div className="h-4 bg-gray-200 rounded w-24"></div>
                      </td>
                      <td className="border border-gray-200 px-6 py-4">
                        <div className="h-4 bg-gray-200 rounded w-24"></div>
                      </td>
                      <td className="border border-gray-200 px-6 py-4">
                        <div className="h-4 bg-gray-200 rounded w-24"></div>
                      </td>
                      <td className="border border-gray-200 px-6 py-4">
                        <div className="h-4 bg-gray-200 rounded w-28"></div>
                      </td>
                      <td className="border border-gray-200 px-6 py-4">
                        <div className="h-4 bg-gray-200 rounded w-28"></div>
                      </td>
                      <td className="border border-gray-200 px-6 py-4">
                        <div className="h-4 bg-gray-200 rounded w-28"></div>
                      </td>
                      <td className="border border-gray-200 px-6 py-4">
                        <div className="h-4 bg-gray-200 rounded w-28"></div>
                      </td>
                      <td className="border border-gray-200 px-6 py-4">
                        <div className="h-4 bg-gray-200 rounded w-36"></div>
                      </td>
                      <td className="border border-gray-200 px-6 py-4">
                        <div className="h-4 bg-gray-200 rounded w-10 mx-auto"></div>
                      </td>
                      <td className="border border-gray-200 px-6 py-4">
                        <div className="h-6 bg-gray-200 rounded-full w-20"></div>
                      </td>
                      <td className="border border-gray-200 px-6 py-4 bg-gray-50">
                        <div className="flex justify-center gap-2">
                          <div className="h-8 w-8 bg-gray-200 rounded-lg"></div>
                          <div className="h-8 w-8 bg-gray-200 rounded-lg"></div>
                        </div>
                      </td>
                    </tr>
                  ))
                  : records.map((record) => (
                    <tr
                      key={record.id}
                      className={`transition-colors ${isCompletedStatus(record.status)
                        ? "bg-emerald-50 hover:bg-emerald-100/70 shadow-[inset_4px_0_0_0_#10b981]"
                        : "odd:bg-white even:bg-slate-50/60 hover:bg-gray-100"}`}
                    >
                      <td className="border border-gray-200 px-3 py-4 text-xs font-medium text-gray-800">
                        <div className="flex items-center gap-2">
                          <div
                            className={`flex items-center justify-center w-6 h-6 rounded-full ${getPriorityIcon(record.priority).bgColor
                              } ${getPriorityIcon(record.priority).borderColor
                              } border`}
                          >
                            <span className="text-sm">
                              {getPriorityIcon(record.priority).icon}
                            </span>
                          </div>
                          <div className="flex flex-col">
                            <span className="font-medium">{record.id}</span>
                            <span
                              className={`text-xs ${getPriorityIcon(record.priority).color
                                } font-medium`}
                            >
                              {getPriorityIcon(record.priority).label}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="border border-gray-200 px-3 py-4 text-xs text-gray-600">
                        {record.date ? formatDate(record.date) : "ไม่ระบุ"}
                      </td>
                      <td className="border border-gray-200 px-3 py-4 text-xs text-gray-600">
                        {record.date_event ? formatDate(record.date_event) : "ไม่ระบุ"}
                      </td>
                      <td
                        className="border border-gray-200 px-3 py-4 text-xs text-gray-600 max-w-[140px] truncate"
                        title={record.customer || "ไม่ระบุ"}
                      >
                        {record.customer || "ไม่ระบุ"}
                      </td>
                      <td className="border border-gray-200 px-3 py-4 text-xs text-gray-600">
                        {record.origin_name || "ไม่ระบุ"}
                      </td>
                      <td className="border border-gray-200 px-3 py-4 text-xs text-gray-600">
                        {record.reporter || "ไม่ระบุ"}
                      </td>
                      <td className="border border-gray-200 px-3 py-4 text-xs text-gray-600">
                        {record.site || "ไม่ระบุ"}
                      </td>
                      <td className="border border-gray-200 px-3 py-4 text-xs text-gray-600">
                        {record.department || "ไม่ระบุ"}
                      </td>
                      <td className="border border-gray-200 px-3 py-4 text-xs text-gray-600" >
                        {record.driver || "ไม่ระบุ"}
                        <p className="text-[9px] text-gray-400">{record.vehicle_head_plate}</p>
                      </td>
                      <td className="border border-gray-200 px-3 py-4 text-xs text-center font-semibold">
                        {getBreakdownLabel(record.breakdown_status) && (
                          <span className={getBreakdownLabel(record.breakdown_status)!.className}>
                            {getBreakdownLabel(record.breakdown_status)!.text}
                          </span>
                        )}
                      </td>
                      <td className="border border-gray-200 px-3 py-4 text-xs text-gray-600">
                        {record.estimated_cost != null ? Number(record.estimated_cost).toLocaleString() : "-"}
                      </td>
                      <td className="border border-gray-200 px-3 py-4 text-xs text-gray-600">
                        {record.actual_price != null ? Number(record.actual_price).toLocaleString() : "-"}
                      </td>
                      <td className="border border-gray-200 px-3 py-4">
                        <span
                          className={`flex justify-center px-3 py-1 rounded-full text-xs font-medium text-center shadow-sm border ${getStatusColor(
                            record.status
                          )}`}
                        >
                          {
                            record.status === "Completed Investigate"
                              ? "Completed" : record.status
                          }

                        </span>
                      </td>
                      <td className="border border-gray-200 flex flex-row px-3 py-4 bg-gray-50 w-full justify-center gap-2">
                        <div className="flex flex-col items-center justify-center space-x-2">
                          <button
                            onClick={() => handleRouter(record.id)}
                            className="p-2 text-blue-600  hover:scale-110 rounded-lg cursor-pointer"
                            title="ดูรายละเอียด"
                          >
                            <LordIcon
                              src="https://cdn.lordicon.com/hmpomorl.json"
                              trigger="hover"
                              colors="primary:#151a17,secondary:#4fd19b"
                              style={{ width: "28px", height: "28px" }}
                            />
                          </button>
                          <span className="text-xs text-gray-600">เปิด</span>
                        </div>
                        <div className="flex flex-col items-center justify-center space-x-2">
                          <button
                            onClick={() => handleVoided(record.id)}
                            className="p-2 text-blue-600  hover:scale-110 rounded-lg cursor-pointer"
                            title="ลบรายการนี้"
                          >
                            <LordIcon
                              src="https://cdn.lordicon.com/jzinekkv.json"
                              trigger="hover"
                              colors="primary:#242424,secondary:#c71f16"
                              style={{ width: "28px", height: "28px" }}
                            />
                          </button>
                          <span className="text-xs text-gray-600">ลบ</span>
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          {/* Mobile View */}
          <div className="lg:hidden space-y-4 p-4">
            {loading
              ? Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="bg-white rounded-lg border border-gray-200 p-4 animate-pulse">
                  <div className="h-4 bg-gray-200 rounded w-3/4 mb-2"></div>
                  <div className="h-3 bg-gray-200 rounded w-1/2 mb-3"></div>
                  <div className="space-y-2">
                    <div className="h-3 bg-gray-200 rounded w-full"></div>
                    <div className="h-3 bg-gray-200 rounded w-2/3"></div>
                    <div className="h-3 bg-gray-200 rounded w-1/2"></div>
                  </div>
                  <div className="flex justify-between items-center mt-4">
                    <div className="h-6 bg-gray-200 rounded w-16"></div>
                    <div className="flex space-x-2">
                      <div className="h-8 bg-gray-200 rounded w-16"></div>
                      <div className="h-8 bg-gray-200 rounded w-12"></div>
                    </div>
                  </div>
                </div>
              ))
              : records.map((record) => {
                const priorityInfo = getPriorityIcon(record.priority);
                return (
                  <div
                    key={record.id}
                    className={`rounded-lg border p-4 shadow-sm hover:shadow-md transition-shadow ${isCompletedStatus(record.status)
                      ? "bg-emerald-50 border-emerald-200 border-l-4 border-l-emerald-500"
                      : "bg-white border-gray-200"}`}
                  >
                    {/* Header */}
                    <div className="flex justify-between items-start mb-3">
                      <div>
                        <h3 className="text-lg font-semibold text-gray-900">{record.id}</h3>
                        <p className="text-sm text-gray-500">
                          {record.date ? formatDate(record.date) : "ไม่ระบุ"}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium border ${priorityInfo.bgColor
                          } ${priorityInfo.color
                          } ${priorityInfo.borderColor
                          }`}
                      >
                        <span className="mr-1">{priorityInfo.icon}</span>
                        {priorityInfo.label}
                      </span>
                    </div>

                    {/* Status Badge */}
                    <div className="mb-3">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${getStatusColor(record.status)}`}>
                        {record.status}
                      </span>
                    </div>

                    {/* Details */}
                    <div className="space-y-2 text-sm">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="font-semibold text-indigo-600">ลูกค้า:</span>
                          <p className="text-gray-900 text-xs border-b-1 w-fit">{record.customer || "ไม่ระบุ"}</p>
                        </div>
                        <div>
                          <span className="font-semibold text-indigo-600">ต้นทาง/แพล้น:</span>
                          <p className="text-gray-900 text-xs border-b-1 w-fit">{record.origin_name || "ไม่ระบุ"}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="font-semibold text-indigo-600">ผู้รายงาน:</span>
                          <p className="text-gray-900 text-xs border-b-1 w-fit">{record.reporter || "ไม่ระบุ"}</p>
                        </div>
                        <div>
                          <span className="font-semibold text-indigo-600">สำนักงาน/ศูนย์:</span>
                          <p className="text-gray-900 text-xs border-b-1 w-fit">{record.site || "ไม่ระบุ"}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="font-semibold text-indigo-600">ทะเบียนรถ:</span>
                          <p className="text-gray-900 text-xs border-b-1 w-fit">{record.plateNumber || "ไม่ระบุ"}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="font-semibold text-indigo-600">มูลค่าความเสียหายประมาณการ:</span>
                          <p className="text-gray-900 text-xs border-b-1 w-fit">{record.estimated_cost != null ? Number(record.estimated_cost).toLocaleString() : "-"}</p>
                        </div>
                        <div>
                          <span className="font-semibold text-indigo-600">มูลค่าความเสียหายจริง:</span>
                          <p className="text-gray-900 text-xs border-b-1 w-fit">{record.actual_price != null ? Number(record.actual_price).toLocaleString() : "-"}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="font-semibold text-indigo-600">พนักงานขับรถ:</span>
                          <p className="text-gray-900 text-xs border-b-1 w-fit">{record.driver || "ไม่ระบุ"}</p>
                        </div>
                        {getBreakdownLabel(record.breakdown_status) && (
                          <div>
                            <span className="font-semibold text-indigo-600">รถวิ่งงานต่อ:</span>
                            <p className={`text-xs border-b-1 w-fit font-semibold ${getBreakdownLabel(record.breakdown_status)!.className}`}>
                              {getBreakdownLabel(record.breakdown_status)!.text}
                            </p>
                          </div>
                        )}
                      </div>
                      {record.location && (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <span className="font-semibold text-indigo-600">สถานที่:</span>
                            <p className="text-gray-900 text-xs border-b-1 w-fit">{record.location}</p>
                          </div>
                        </div>
                      )}

                      {record.description && (
                        <div>
                          <span className="font-semibold text-indigo-600">รายละเอียด:</span>
                          <p className="text-gray-900 text-xs mt-1 border-1 p-1 w-fit">{record.description}</p>
                        </div>
                      )}


                    </div>

                    {/* Actions */}
                    <div className="flex justify-end space-x-2 mt-4 pt-3 border-t border-gray-100">
                      <button
                        onClick={() => handleRouter(record.id)}
                        className="bg-blue-500 hover:bg-blue-600 text-white px-4 py-2 rounded text-sm font-medium transition-colors shadow-sm hover:shadow-md flex items-center"
                      >
                        <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                        </svg>
                        แก้ไข
                      </button>
                      <button
                        onClick={() => handleVoided(record.id)}
                        className="bg-red-500 hover:bg-red-600 text-white px-4 py-2 rounded text-sm font-medium transition-colors shadow-sm hover:shadow-md flex items-center"
                      >
                        <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                        ลบ
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>

        </div>
      </div>
    </div>
  );
};
