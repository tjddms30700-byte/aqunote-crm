"use client";

import SignatureAttendanceModal from '@/components/SignatureAttendanceModal';
import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import HomeButton from "@/components/HomeButton";
import { supabase } from "@/lib/supabase";
import { saveActualAttendance } from "@/lib/actualMembershipUsage";
import { tabletSignTargets, attendanceForSignTarget } from "@/lib/tabletSignTargets";
import { lessonDurationMinutes } from "@/lib/lessonProduct";
import { getActiveBranchId, useBranchWatch } from "@/lib/branchContext";
import {
  ClipboardCheck, Home, Calendar, RefreshCw, Save, Check,
  X as XIcon, AlertCircle, User, Clock, Filter, CalendarDays,
  FileSignature, Printer, Waves, Download, PenLine
} from "lucide-react";

/* ✅ v3.31.0: 파스텔 톤 단일 드롭다운 (Select Box) 용 상태 옵션 */
const STATUS_OPTIONS = [
  { value: "present",  label: "출석",     color: "bg-emerald-50 text-emerald-700 border-emerald-200", icon: "", pill: "badge-present" },
  { value: "absent",   label: "노쇼",     color: "bg-rose-50 text-rose-700 border-rose-200",         icon: "", pill: "badge-noshow" },
  { value: "sick",     label: "병결",     color: "bg-amber-50 text-amber-700 border-amber-200",      icon: "", pill: "badge-sick" },
  { value: "personal", label: "개인사정", color: "bg-orange-50 text-orange-700 border-orange-200",   icon: "", pill: "badge-personal" },
  { value: "carryover",label: "이월",     color: "bg-sky-50 text-sky-700 border-sky-200",            icon: "", pill: "badge-carryover" },
  { value: "cancel",   label: "취소",     color: "bg-slate-100 text-slate-600 border-slate-200",     icon: "⚪", pill: "badge-cancel" },
];
function statusMeta(s: string) { return STATUS_OPTIONS.find(x => x.value === s); }

// ✅ v3.25.4: attend_date 정규화 - timestamp/date 모두 YYYY-MM-DD로 변환 (모든 컴포넌트에서 공유)
function normDate(v: any): string {
  if (!v) return "";
  try {
    if (typeof v === "string") return v.substring(0, 10);
    return new Date(v).toISOString().substring(0, 10);
  } catch { return ""; }
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

export default function AttendancePage() {
  // ✅ v3.26.8: hydration mismatch 방지 - 초기값은 빈 문자열, 마운트 후 useEffect에서 설정
  const [date, setDate]           = useState<string>("");
  const [mounted, setMounted]     = useState(false);
  const [scheduleSlots, setSlots] = useState<any[]>([]); // 그날의 시간표 슬롯
  const [members, setMembers]     = useState<any[]>([]);
  const [staff, setStaff]         = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]); // 최근 90일
  const [loading, setLoading]     = useState(true);
  const [saving, setSaving]       = useState(false);

  // 편집 중인 상태 저장 (memberId → status)
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [changed, setChanged] = useState<Set<string>>(new Set());

  // 모드: 시간표 연동 (그날 수업이 있는 회원만) OR 전체 회원
  const [mode, setMode] = useState<"schedule" | "all">("schedule");
  // ✅ v3.14.1: 뷰 모드 — 기본 출결장 / 태블릿용 사인 출석부
  const [view, setView] = useState<"list" | "sign">("list");
  const [signTarget, setSignTarget] = useState<any | null>(null);

  // ✅ v3.26.8: 클라이언트 마운트 후에만 오늘 날짜 설정 (SSR hydration 안전)
  useEffect(() => {
    setDate(todayStr());
    setMounted(true);
  }, []);

  useEffect(() => { if (date) loadAll(); }, [date]);

  async function loadAll() {
    setLoading(true);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);
    const cutoffStr = cutoff.toISOString().slice(0,10);

    const branchId = getActiveBranchId();
    // ✅ branch_id 필터 (컴럼 미존재 시 폴백)
    const safeQ = async (baseFn: () => any, filterFn: (q: any) => any) => {
      if (!branchId || branchId === "ALL") return await baseFn();
      const r = await filterFn(baseFn());
      if (r.error && (r.error.code === "42703" || r.error.message?.includes("branch_id"))) return await baseFn();
      return r;
    };
    // ✅ v3.26.4: event_date는 DATE 타입이므로 순수 date 문자열만 사용 (T23:59:59 붙이면 400 에러)
    // 다음 날을 구해서 gte(오늘) + lt(내일) 범위로 안전하게 필터
    const nextDate = (() => {
      const d = new Date(date + "T00:00:00Z");
      d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString().slice(0, 10);
    })();
    // ✅ v3.27.0: 400 Bad Request 방지 - order/is/deleted_at 오류 시 순차적 fallback
    const safeSelect = async (table: string, cols: string, extraFn: (q: any) => any) => {
      // 전체 시도 → order 없이 시도 → deleted_at 없이 시도
      const attempts = [
        () => extraFn(supabase.from(table).select(cols).is("deleted_at", null).order("name")),
        () => extraFn(supabase.from(table).select(cols).is("deleted_at", null)),
        () => extraFn(supabase.from(table).select(cols)),
      ];
      for (const fn of attempts) {
        try {
          const r = await fn();
          if (!r.error) return r;
          console.warn(`[v3.27.0] ${table} select fallback:`, r.error.message);
        } catch (e) { console.warn(`[v3.27.0] ${table} exception:`, e); }
      }
      return { data: [], error: null };
    };

    const [sRes, mRes, stRes, aRes] = await Promise.all([
      safeQ(
        () => supabase.from("schedule_slots").select("*").gte("event_date", date).lt("event_date", nextDate).order("time_slot"),
        (q: any) => q.eq("branch_id", branchId).gte("event_date", date).lt("event_date", nextDate).order("time_slot")
      ),
      // ✅ v3.36.2: members 전체 조회 (deleted_at null, branch 무관) - 반복예약 회원 누락 방지
      safeSelect("members", "id, name, member_type, guardian_name, branch_id", (q: any) => q),
      (branchId
        ? safeSelect("staff", "id, name, role, color", (q: any) => q.eq("branch_id", branchId))
        : safeSelect("staff", "id, name, role, color", (q: any) => q)),
      supabase.from("attendance").select("*").gte("attend_date", cutoffStr).order("attend_date", { ascending: false }),
    ]);

    // ✅ v3.36.2: 진단 로그 - 누락 회원 원인 추적
    const rawSlots = Array.isArray(sRes?.data) ? sRes.data : [];
    const rawMembers = Array.isArray(mRes?.data) ? mRes.data : [];
    console.log(`[v3.36.2] 슬롯 조회 ${date} ~ ${nextDate}: ${rawSlots.length}건`, rawSlots.map((s: any) => ({
      id: s.id?.slice(0, 8),
      time_slot: s.time_slot,
      member_id: s.member_id?.slice(0, 8),
      event_date: s.event_date,
      recurring: !!s.recurring_id,
      status: s.status,
      deleted: !!s.deleted_at,
    })));
    console.log(`[v3.36.2] members 전체: ${rawMembers.length}명`);

    // ✅ v3.36.2: 오늘 슬롯의 member_id 중 members 조회에 없는 것 발견 시 DB 직접 보강
    const slotMemberIds = new Set(rawSlots.filter((s: any) => !s.deleted_at && s.member_id).map((s: any) => s.member_id));
    const knownMemberIds = new Set(rawMembers.map((m: any) => m.id));
    const missingIds = Array.from(slotMemberIds).filter(id => !knownMemberIds.has(id));

    let finalMembers = rawMembers;
    if (missingIds.length > 0) {
      console.warn(`[v3.36.2] ⚠ 슬롯은 있는데 members에 없는 회원 ${missingIds.length}명 - DB 보강:`, missingIds);
      const { data: extraMembers } = await supabase.from("members")
        .select("id, name, member_type, guardian_name, branch_id, deleted_at, status")
        .in("id", missingIds);
      if (extraMembers && extraMembers.length > 0) {
        console.log(`[v3.36.2] ✅ 누락 회원 ${extraMembers.length}명 DB 복원 완료:`, extraMembers.map((m: any) => ({ id: m.id?.slice(0, 8), name: m.name, deleted: !!m.deleted_at, status: m.status })));
        finalMembers = [...rawMembers, ...extraMembers];
      }
    }

    setSlots(rawSlots);
    setMembers(finalMembers);
    setStaff(Array.isArray(stRes?.data) ? stRes.data : []);
    setAttendance(Array.isArray(aRes?.data) ? aRes.data : []);
    // v3.23.0: slot 단위 drafts 초기화 (slotKey = memberId__timeSlot)
    const today = (aRes.data || []).filter((a: any) => normDate(a.attend_date) === date);
    const dr: Record<string, string> = {};
    today.forEach((a: any) => {
      // time_slot이 있으면 slotKey, 없으면 회원 단일 키로 폴백
      const key = a.time_slot ? `${a.member_id}__${a.time_slot}` : a.member_id;
      dr[key] = a.status;
    });
    setDrafts(dr);
    setChanged(new Set());
    setLoading(false);
  }

  /* ✅ v3.26.1: 시간표 완전 기점 - 그날 schedule_slots에 슬롯이 있는 회원만 표시 */
  const todayMembers = useMemo(() => {
    const toMinutes = (ts: any): number => {
      if (ts === null || ts === undefined) return 9999;
      const s = String(ts).trim();
      const m = s.match(/(\d{1,2}):(\d{2})/);
      if (!m) return 9999;
      return Number(m[1]) * 60 + Number(m[2]);
    };
    // ✅ v3.26.1: 오답 이앵이 예약이 있거나 삭제되지 않은 슬롯만 수집 (event_type 무관, deleted_at NULL만)
    const activeSlots = (scheduleSlots || []).filter((s: any) =>
      s && s.member_id && !s.deleted_at
    );

    const firstSlotMin = new Map<string, number>();
    activeSlots.forEach((s: any) => {
      const mm = toMinutes(s.time_slot ?? s.start_time ?? s.start_at);
      const prev = firstSlotMin.get(s.member_id);
      if (prev === undefined || mm < prev) firstSlotMin.set(s.member_id, mm);
    });

    if (mode === "all") {
      // 전체 회원 모드: 예약 막 재사랑 시각순, 없으면 이름순
      return [...members].sort((a: any, b: any) => {
        const av = firstSlotMin.get(a.id) ?? 9999;
        const bv = firstSlotMin.get(b.id) ?? 9999;
        if (av !== bv) return av - bv;
        return (a.name || "").localeCompare(b.name || "", "ko");
      });
    }

    // ✅ v3.36.2: 시간표 예약 모드 - 슬롯 기준으로 회원 100% 복원 (반복예약 누락 완전 차단)
    const memberIds = new Set(activeSlots.map((s: any) => s.member_id));
    const memberMap = new Map((members || []).map((m: any) => [m.id, m]));

    // 진단 로그 - 반복예약 회원 누락 상황 실시간 확인
    const missingInMembers = Array.from(memberIds).filter(id => !memberMap.has(id));
    if (missingInMembers.length > 0) {
      console.warn(`[v3.36.2] ⚠ todayMembers 생성 시 누락 발생 - 슬롯으로 프록시 생성:`, missingInMembers);
      activeSlots.forEach((s: any) => {
        if (s.member_id && !memberMap.has(s.member_id)) {
          memberMap.set(s.member_id, {
            id: s.member_id,
            name: s.member_name || s.name || `(로드 중: ${s.member_id?.slice(0, 8)})`,
            member_type: s.member_type || "unknown",
            guardian_name: null,
            _from_slot: true,
          });
        }
      });
    }

    const result = Array.from(memberIds)
      .map(id => memberMap.get(id))
      .filter(Boolean)
      .sort((a: any, b: any) => {
        const av = firstSlotMin.get(a.id) ?? 9999;
        const bv = firstSlotMin.get(b.id) ?? 9999;
        if (av !== bv) return av - bv;
        return (a.name || "").localeCompare(b.name || "", "ko");
      });

    console.log(`[v3.36.2] todayMembers 결과: ${result.length}명`, result.map((m: any) => ({ id: m.id?.slice(0, 8), name: m.name, from_slot: !!m._from_slot })));
    return result;
  }, [scheduleSlots, members, mode]);

  const tabletMembers = useMemo(() => tabletSignTargets(todayMembers, scheduleSlots, date), [todayMembers, scheduleSlots, date]);

  /* ✅ v3.26.1: 회원별 그날의 시간표 슬롯 - 삭제되지 않은 슬롯만 */
  function slotsForMember(memberId: string) {
    return (scheduleSlots || []).filter((s: any) => s && s.member_id === memberId && !s.deleted_at);
  }
  function staffColorFor(staffId: string) {
    return staff.find(s => s.id === staffId)?.color || "#6b7280";
  }
  function staffNameFor(staffId: string) {
    return staff.find(s => s.id === staffId)?.name || "";
  }

  /* 30일 통계 */
  const memberStats = useMemo(() => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);
    const cutoffStr = cutoff.toISOString().slice(0,10);
    return todayMembers.map(m => {
      const recs = attendance.filter((a: any) => a.member_id === m.id && normDate(a.attend_date) >= cutoffStr);
      const total = recs.length;
      const present = recs.filter(a => a.status === "present").length;
      const absent = recs.filter(a => a.status === "absent").length;
      const sick = recs.filter(a => a.status === "sick").length;
      const rate = total > 0 ? Math.round((present / total) * 100) : 0;
      return { ...m, total, present, absent, sick, rate };
    });
  }, [todayMembers, attendance]);

  // v3.23.0: slot 단위 상태 지정 - slotKey(memberId__timeSlot) 기반
  function pickStatus(memberId: string, status: string, timeSlot?: string) {
    const slotKey = timeSlot ? `${memberId}__${timeSlot}` : memberId;
    setDrafts(prev => {
      const currentSaved = attendance.find((a: any) =>
        a.member_id === memberId && normDate(a.attend_date) === date &&
        (timeSlot ? a.time_slot === timeSlot : true)
      );
      const newDrafts = { ...prev };
      if (newDrafts[slotKey] === status) {
        delete newDrafts[slotKey];
      } else {
        newDrafts[slotKey] = status;
      }
      const savedStatus = currentSaved?.status;
      const draftStatus = newDrafts[slotKey];
      setChanged(prevSet => {
        const s = new Set(prevSet);
        if (savedStatus === draftStatus) s.delete(slotKey);
        else s.add(slotKey);
        return s;
      });
      return newDrafts;
    });
  }

  function resetChanges() {
    if (!confirm("변경사항을 초기화합니다")) return;
    const today = attendance.filter((a: any) => normDate(a.attend_date) === date);
    const dr: Record<string, string> = {};
    today.forEach((a: any) => {
      const key = a.time_slot ? `${a.member_id}__${a.time_slot}` : a.member_id;
      dr[key] = a.status;
    });
    setDrafts(dr);
    setChanged(new Set());
  }

  // 실제 수업의 출결과 회원권 차감·복원은 동일한 서버 트랜잭션을 사용합니다.
  async function saveAll() {
    if (saving) return;
    if (changed.size === 0) { alert("변경된 내용이 없습니다"); return; }
    setSaving(true);
    const failed = new Set<string>();
    const errors: string[] = [];
    const warnings = new Set<string>();
    let deducted = 0, restored = 0, saved = 0;
    try {
      const org = await supabase.from("organizations").select("id").limit(1).single();
      for (const key of Array.from(changed)) {
        const [memberId, ...parts] = key.split("__");
        const time = parts.join("__") || null;
        const slot = scheduleSlots.find((row: any) => row.member_id === memberId && (!time || row.time_slot === time));
        const existing = attendance.find((a: any) => a.member_id === memberId && normDate(a.attend_date || a.date || a.attendance_date || a.session_date) === date && (time ? a.time_slot === time : !a.time_slot));
        try {
          const result = await saveActualAttendance({ memberId, date, status: drafts[key] || null, slot, existing,
            timeSlot: time, orgId: org.data?.id });
          deducted += Number(result.deducted); restored += Number(result.restored); saved++;
          if (result.warning) warnings.add(result.warning);
        } catch (error: any) {
          failed.add(key);
          errors.push((members.find((m: any) => m.id === memberId)?.name || memberId) + ": " + (error?.message || error));
        }
      }
      await loadAll();
      setDrafts(current => {
        const next = { ...current };
        for (const key of failed) next[key] = drafts[key];
        return next;
      });
      setChanged(failed);
      alert([`저장 ${saved}건 · 차감 ${deducted}회 · 복원 ${restored}회`, ...Array.from(warnings),
        ...(errors.length ? ["미저장 (다시 확인해주세요):\n" + errors.join("\n")] : [])].join("\n"));
    } catch (error: any) {
      alert("저장 실패: " + (error?.message || error));
    } finally { setSaving(false); }
  }

  // ✅ v3.31.0: KPI 집계 확장 (개인사정/노쇼/이월 별도 카운트)
  const activeSlotsForKpi = scheduleSlots.filter((s: any) => s && s.member_id && !s.deleted_at);
  const stat = {
    total: todayMembers.length,
    present: Object.values(drafts).filter(v => v === "present").length,
    absent: Object.values(drafts).filter(v => v === "absent").length,
    sick: Object.values(drafts).filter(v => v === "sick").length,
    personal: Object.values(drafts).filter(v => v === "personal").length,
    carryover: Object.values(drafts).filter(v => v === "carryover").length,
    // 결석계 합산 = 결석(absent) + 병결(sick) + 개인사정(personal) + 노쇼(noshow)
    absentTotal: Object.values(drafts).filter(v => v === "absent" || v === "sick" || v === "personal" || v === "noshow").length,
    unchecked: Math.max(0, activeSlotsForKpi.length - Object.keys(drafts).length),
  };

  return (
    <main className="max-w-7xl mx-auto px-3 md:px-6 py-6 md:py-10 ca-workspace as-attendance min-h-screen">
      <header className="as-att-toolbar">
        <div className="as-att-row"><div className="as-att-group"><HomeButton/><h1><ClipboardCheck size={21}/>회원 · 출결 관리</h1></div><div className="as-att-group">
          <Link href="/attendance/signatures" className="as-control"><FileSignature size={15}/>사인 이력</Link><button className="as-control" onClick={()=>printSignatureHistory(date,members,attendance)}><Printer size={15}/>프린트</button><button className="as-control" onClick={()=>exportSignedDay(date,members,attendance)}><Download size={15}/>CSV 내보내기</button>
        </div></div>
        <div className="as-att-row"><div className="as-att-group"><button className="as-control" aria-pressed={view==='list'} onClick={()=>setView('list')}><ClipboardCheck size={15}/>출결장</button><button className="as-control" aria-pressed={view==='sign'} onClick={()=>setView('sign')}><PenLine size={15}/>태블릿 출석부</button><Link className="as-control" href="/members">회원 DB</Link><Link className="as-control" href="/schedule">시간표</Link></div><div className="as-att-group"><input className="as-control" type="date" aria-label="출결일" value={date} onChange={e=>setDate(e.target.value)}/><button className="as-control" onClick={()=>setDate(todayStr())}>오늘</button><select className="as-control" aria-label="회원 범위" value={mode} onChange={e=>setMode(e.target.value as 'schedule'|'all')}><option value="schedule">당일 수업 회원</option><option value="all">전체 회원</option></select><span className="as-muted">{todayMembers.length}명</span></div></div>
      </header>

      {/* ✅ v3.14.1: 사인 입장 모드 */}
      {view === "sign" && (
        <SignInBoard
          date={date}
          members={tabletMembers}
          attendance={attendance}
          onOpenSign={(m: any) => setSignTarget(m)}
        />
      )}

      {/* 사인 모달 */}
      {signTarget && (
        <SignatureAttendanceModal
          member={signTarget}
          date={date}
          existingAttendance={attendanceForSignTarget(signTarget, attendance, date)}
          slot={signTarget._signSlot || null}
          onClose={() => setSignTarget(null)}
          onSaved={async () => { setSignTarget(null); await loadAll(); }}
        />
      )}

      {/* v3.31.0: KPI 파스텔 이당형 카드 상세화 */}
      {view === "list" && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2 md:gap-3 mb-4">
          <KPI title="대상 회원"       val={stat.total + "명"}       color="text-sky-700" />
          <KPI title=" 출석"        val={stat.present + "명"}     color="text-emerald-600" />
          <KPI title=" 결석(전체)"  val={stat.absentTotal + "명"} color="text-rose-600" />
          <KPI title=" 병결"        val={stat.sick + "명"}        color="text-amber-600" />
          <KPI title=" 개인사정"    val={stat.personal + "명"}    color="text-orange-600" />
          <KPI title="미체크"          val={stat.unchecked + "명"}   color="text-slate-500" />
        </div>
      )}

      {/* Save bar (리스트 뷰에서만) */}
      {view === "list" && changed.size > 0 && (
        <div className="mb-4 p-3 bg-yellow-50 border-2 border-yellow-300 rounded-xl flex items-center justify-between animate-pulse">
          <div className="text-sm text-yellow-900 flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <b>{changed.size}건</b> 변경 · 저장하지 않으면 사라집니다
          </div>
          <div className="flex gap-2">
            <button onClick={resetChanges}
              className="px-3 py-1.5 bg-white border border-yellow-300 text-yellow-700 rounded-lg text-xs hover:bg-yellow-50 flex items-center gap-1">
              <RefreshCw className="w-3.5 h-3.5" /> 되돌리기
            </button>
            <button onClick={saveAll} disabled={saving}
              className="px-4 py-1.5 bg-yellow-500 hover:bg-yellow-600 text-white rounded-lg text-xs font-bold flex items-center gap-1 disabled:opacity-50">
              <Save className="w-3.5 h-3.5" /> {saving ? "저장 중..." : "저장하기"}
            </button>
          </div>
        </div>
      )}

      {view === "list" && (loading ? (
        <div className="text-center py-10 text-gray-500">로딩 중...</div>
      ) : memberStats.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-2xl border border-aqu-100 text-gray-400">
          <ClipboardCheck className="w-12 h-12 mx-auto mb-2 opacity-30" />
          {mode === "schedule" ? (
            <>
              <p>이 날 시간표에 예약된 수업이 없습니다.</p>
              <Link href="/schedule" className="text-aqu-600 hover:underline text-sm">
                → 시간표에서 예약 추가
              </Link>
            </>
          ) : <p>회원이 없습니다.</p>}
        </div>
      ) : (
        <div className="bg-white rounded-2xl shadow-md border border-aqu-100 overflow-hidden">
          {/* Mobile card view */}
          <div className="md:hidden divide-y divide-gray-100">
            {memberStats.map(m => {
              const mSlots = slotsForMember(m.id);
              // v3.23.0: slot별 slotKey 기준으로 변경 여부 판정 (연타임 대응)
              const isChanged = mSlots.length > 0
                ? mSlots.some(s => changed.has(`${m.id}__${s.time_slot}`))
                : changed.has(m.id);
              return (
                <div key={m.id} className={`p-3 ${isChanged ? "bg-yellow-50/50" : ""}`}>
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <Link href={`/members/${m.id}`} className="font-medium text-aqu-800 hover:underline">
                        {m.name}
                      </Link>
                      <span className="ml-2 text-[10px] text-gray-500">
                        {m.member_type === "child" ? "아동" : "성인"}
                      </span>
                      {isChanged && <span className="ml-2 text-[9px] px-1.5 py-0.5 bg-yellow-200 text-yellow-800 rounded">변경</span>}
                      {mSlots.length >= 2 && <span className="ml-1 text-[9px] px-1.5 py-0.5 bg-sky-200 text-sky-800 rounded font-bold">연타임 {mSlots.length}</span>}
                    </div>
                    <div className="text-[10px] text-gray-500">30일: {m.rate}%</div>
                  </div>
                  {/* v3.23.0: slot별 개별 상태 버튼 */}
                  {mSlots.length > 0 ? (
                    <div className="space-y-2">
                      {mSlots.map(sl => {
                        const slotKey = `${m.id}__${sl.time_slot}`;
                        const curSlot = drafts[slotKey];
                        return (
                          <div key={sl.id} className="border border-gray-100 rounded-lg p-2 bg-white">
                            <div className="flex items-center gap-2 mb-1.5">
                              <span className="text-[10px] px-1.5 py-0.5 rounded flex items-center gap-1"
                                style={{ backgroundColor: staffColorFor(sl.staff_id) + "20", color: staffColorFor(sl.staff_id), border: `1px solid ${staffColorFor(sl.staff_id)}` }}>
                                <Clock className="w-2.5 h-2.5" /> {sl.time_slot?.slice(0, 5)}
                              </span>
                              <span className="text-[10px] text-gray-500">{staffNameFor(sl.staff_id) || "미배정"}</span>
                            </div>
                            {/* v3.31.0: 모바일 슬롯별 단일 드롭다운 */}
                            <select
                              value={curSlot || ""}
                              onChange={(e) => pickStatus(m.id, e.target.value, sl.time_slot)}
                              className={`w-full text-xs px-2 py-1.5 rounded-full border-2 font-semibold ${
                                curSlot ? (statusMeta(curSlot)?.color || "bg-white border-slate-200") : "bg-white border-slate-200 text-slate-400"
                              }`}
                            >
                              <option value="">― 선택 ―</option>
                              {STATUS_OPTIONS.map(s => (
                                <option key={s.value} value={s.value}>{s.icon} {s.label}</option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    /* v3.31.0: 모바일용 단일 드롭다운 */
                    <select
                      value={drafts[m.id] || ""}
                      onChange={(e) => pickStatus(m.id, e.target.value)}
                      className={`w-full text-sm px-3 py-2 rounded-full border-2 font-semibold ${
                        drafts[m.id] ? (statusMeta(drafts[m.id])?.color || "bg-white border-slate-200") : "bg-white border-slate-200 text-slate-400"
                      }`}
                    >
                      <option value="">― 상태 선택 ―</option>
                      {STATUS_OPTIONS.map(s => (
                        <option key={s.value} value={s.value}>{s.icon} {s.label}</option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop table */}
          <table className="w-full text-sm hidden md:table">
            <thead className="bg-aqu-50 border-b border-aqu-100">
              <tr>
                <th className="p-3 text-left font-semibold text-aqu-800">회원</th>
                <th className="p-3 text-left font-semibold text-aqu-800">유형</th>
                <th className="p-3 text-left font-semibold text-aqu-800">이 날 수업</th>
                <th className="p-3 text-center font-semibold text-aqu-800" colSpan={3}>{date} 출결 (드롭다운 선택)</th>
                <th className="p-3 text-center font-semibold text-aqu-800">저장/차감</th>
                <th className="p-3 text-center font-semibold text-aqu-800">30일 출석률</th>
                <th className="p-3 text-center font-semibold text-aqu-800">관리</th>
              </tr>
            </thead>
            <tbody>
              {memberStats.flatMap(m => {
                const mSlots = slotsForMember(m.id);
                // v3.23.0: 예약이 없는 회원은 가상 slot 1개로 대응, 있으면 slot별 행
                const displaySlots = mSlots.length > 0 ? mSlots : [{ id: null, time_slot: null, staff_id: null }];
                return displaySlots.map((sl: any, idx: number) => {
                  const slotKey = sl.time_slot ? `${m.id}__${sl.time_slot}` : m.id;
                  const cur = drafts[slotKey];
                  const isChanged = changed.has(slotKey);
                  const isFirstRow = idx === 0;
                  return (
                  <tr key={`${m.id}_${sl.id || "virt"}`} className={`border-b border-gray-100 ${isChanged ? "bg-yellow-50/70" : "hover:bg-aqu-50/30"}`}>
                    <td className="p-3">
                      {isFirstRow ? (
                        <>
                          <Link href={`/members/${m.id}`} className="text-aqu-700 hover:underline font-medium">
                            {m.name}
                          </Link>
                          {mSlots.length >= 2 && <span className="ml-1 text-[9px] px-1.5 py-0.5 bg-sky-200 text-sky-800 rounded font-bold">연타임 {mSlots.length}</span>}
                          {isChanged && <span className="ml-2 text-[9px] px-1.5 py-0.5 bg-yellow-200 text-yellow-800 rounded">변경</span>}
                        </>
                      ) : (
                        <span className="text-[10px] text-gray-400">↳ 연속 수업</span>
                      )}
                    </td>
                    <td className="p-3 text-gray-600 text-xs">{isFirstRow ? (m.member_type === "child" ? "아동" : "성인") : ""}</td>
                    <td className="p-3">
                      {sl.time_slot ? (
                        <span className="text-[10px] px-1.5 py-1 rounded inline-flex items-center gap-1"
                          style={{ backgroundColor: staffColorFor(sl.staff_id) + "20", color: staffColorFor(sl.staff_id), border: `1px solid ${staffColorFor(sl.staff_id)}` }}>
                          <Clock className="w-2.5 h-2.5" /> {sl.time_slot?.slice(0, 5)}
                          {staffNameFor(sl.staff_id) && ` · ${staffNameFor(sl.staff_id)}`}
                        </span>
                      ) : <span className="text-[10px] text-gray-400">예약 없음</span>}
                    </td>
                    {/* v3.31.0: 4개 버튼 → 단일 드롭다운(Select) 통합 */}
                    <td colSpan={3} className="p-2 text-center">
                      <select
                        value={cur || ""}
                        onChange={(e) => pickStatus(m.id, e.target.value, sl.time_slot || undefined)}
                        className={`w-full max-w-[180px] mx-auto text-sm px-3 py-2 rounded-full border-2 font-semibold cursor-pointer transition-all ${
                          cur ? (statusMeta(cur)?.color || "bg-white border-slate-200") : "bg-white border-slate-200 text-slate-400"
                        }`}
                      >
                        <option value="">― 상태 선택 ―</option>
                        {STATUS_OPTIONS.map(s => (
                          <option key={s.value} value={s.value}>{s.icon} {s.label}</option>
                        ))}
                      </select>
                    </td>
                    {/* ✅ v3.13.5: 저장일 / 차감일 / 수동·자동 배지 */}
                    <td className="p-2 text-center text-[10px]">
                      {(() => {
                        const rec = attendance.find((a: any) => a.member_id === m.id && (a.slot_id === sl.id || (!a.slot_id && normDate(a.attend_date) === date && (!a.time_slot || a.time_slot === sl.time_slot))));
                        if (!rec) return <span className="text-gray-300">-</span>;
                        const savedAt  = rec.saved_at    ? String(rec.saved_at).slice(5, 16).replace("T", " ")  : (rec.created_at ? String(rec.created_at).slice(5, 16).replace("T", " ") : null);
                        const deducted = rec.deducted_at ? String(rec.deducted_at).slice(5, 16).replace("T", " ") : null;
                        const mode     = rec.deduction_mode || (rec.membership_id ? "auto" : null);
                        return (
                          <div className="flex flex-col items-center gap-0.5">
                            {savedAt && (
                              <div className="text-gray-600"> {savedAt}</div>
                            )}
                            {deducted && (
                              <div className="text-orange-600 font-medium"> {deducted}</div>
                            )}
                            {mode === "pending" && <button onClick={async () => {
                              try {
                                const result = await saveActualAttendance({ memberId: m.id, date, status: rec.status, slot: sl, existing: rec, resolvePending: true });
                                alert(result.deducted ? "선택한 회원권에서 1회 차감했습니다." : result.warning || "추가 차감 없이 확인했습니다.");
                                await loadAll();
                              } catch (error: any) { alert("차감 확인 실패: " + (error?.message || String(error))); }
                            }} className="px-2 py-1 rounded border border-amber-300 bg-amber-50 text-amber-800 font-semibold">차감 확인</button>}
                            {mode && (
                              <span className={`px-1.5 py-0.5 rounded font-semibold ${mode === "auto" ? "bg-emerald-100 text-emerald-700" : "bg-blue-100 text-blue-700"}`}>
                                {mode === "pending" ? "회원권 확인 대기" : mode === "auto" ? " 자동" : "✋ 수동"}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="p-3 text-center">
                      <div className="inline-flex items-center gap-2">
                        <div className="w-16 bg-gray-100 rounded-full h-2 overflow-hidden">
                          <div className={`h-full rounded-full ${m.rate >= 80 ? "bg-green-500" : m.rate >= 50 ? "bg-yellow-500" : "bg-red-400"}`}
                               style={{ width: `${m.rate}%` }} />
                        </div>
                        <span className="text-xs font-bold text-gray-700 w-8">{m.rate}%</span>
                      </div>
                      <div className="text-[10px] text-gray-400">{m.present}/{m.total}회</div>
                    </td>
                    {/* ✅ v3.26.0: 시간표 기점 - schedule_slots를 직접 HARD DELETE → 출결장도 즉시 사라짐 */}
                    <td className="p-2 text-center">
                      <button
                        onClick={async () => {
                          const msg = sl.time_slot
                            ? `⚠ 정말로 완전 삭제하시겠습니까? (복구 불가)\n\n회원: ${m.name}\n날짜: ${date}\n시간: ${sl.time_slot}\n\n 시간표 예약 + 관련 출결 기록이 DB에서 완전 삭제됩니다.`
                            : `⚠ 정말로 완전 삭제하시겠습니까? (복구 불가)\n\n회원: ${m.name}\n날짜: ${date}\n\n 시간표 예약 + 관련 출결 기록이 DB에서 완전 삭제됩니다.`;
                          if (!confirm(msg)) return;
                          // ✅ v3.26.0: 시간표(schedule_slots)를 기점으로 완전 삭제
                          // 1) schedule_slots HARD DELETE (시간표 자체 제거)
                          if (sl.id) {
                            try {
                              const r = await supabase.from("schedule_slots").delete().eq("id", sl.id);
                              if (r.error) {
                                // 권한 문제 시 soft delete fallback
                                await supabase.from("schedule_slots").update({ deleted_at: new Date().toISOString() }).eq("id", sl.id);
                              }
                            } catch {}
                          }
                          // 2) 관련 attendance 기록도 함께 HARD DELETE (카스케이드 트리거가 없을 경우 대비)
                          if (sl.id) {
                            try { await supabase.from("attendance").delete().eq("slot_id", sl.id); } catch {}
                          }
                          for (const dateCol of ["attend_date", "date", "attendance_date", "session_date"]) {
                            try {
                              let q: any = supabase.from("attendance").delete().eq("member_id", m.id).eq(dateCol, date);
                              if (sl.time_slot) q = q.eq("time_slot", sl.time_slot);
                              const r = await q;
                              if (!r.error) break;
                            } catch {}
                          }
                          alert("✅ 시간표와 출결 기록이 완전 삭제되었습니다.");
                          if (typeof loadAll === "function") await loadAll();
                          else location.reload();
                        }}
                        className="text-red-500 hover:text-red-700 hover:bg-red-50 rounded p-1.5 transition"
                        title="시간표 + 출결 완전 삭제 (복구 불가)"
                      >
                        
                      </button>
                    </td>
                  </tr>
                  );
                });
              })}
            </tbody>
          </table>
        </div>
      ))}

      {/* Bottom save button (모바일 편의) */}
      {view === "list" && changed.size > 0 && (
        <div className="fixed bottom-4 right-4 z-40 md:hidden">
          <button onClick={saveAll} disabled={saving}
            className="px-5 py-3 bg-yellow-500 hover:bg-yellow-600 text-white rounded-full shadow-2xl text-sm font-bold flex items-center gap-1">
            <Save className="w-4 h-4" /> {changed.size}건 저장
          </button>
        </div>
      )}

      {/* 시간표 → 출결 자동 반영 안내 */}
      {view === "list" && (
        <div className="mt-4 p-3 bg-aqu-50/50 border border-aqu-100 rounded-xl text-xs text-aqu-800">
           <b>연동 정보</b>: 출결을 저장하면 시간표에도 자동으로 반영됩니다 (출석→완료, 결석→노쇼, 병결→병결)
        </div>
      )}
    </main>
  );
}

function KPI({ title, val, color }: any) {
  return (
    <div className="bg-white p-2 md:p-3 rounded-xl shadow-sm border border-aqu-100 text-center">
      <div className="text-[10px] md:text-xs text-gray-500">{title}</div>
      <div className={`text-base md:text-xl font-bold ${color}`}>{val}</div>
    </div>
  );
}

  // ✅ v3.16.1: 사인 이력 프린트 함수
  function printSignatureHistory(date:string,members:any[],attendance:any[]) {
    const memberMap = new Map<string, any>();
    (members || []).forEach((m: any) => memberMap.set(m.id, m));

    const signedRecs = (attendance || [])
      .filter((a: any) => !!a.signature && !a.deleted_at && normDate(a.attend_date || a.date || a.attendance_date || a.session_date) === date)
      .sort((a: any, b: any) => (b.attend_date || "").localeCompare(a.attend_date || "") || (b.signed_at || "").localeCompare(a.signed_at || ""));

    if (signedRecs.length === 0) {
      alert("검색 조건에 맞는 사인 기록이 없습니다.");
      return;
    }

    const w = window.open("", "_blank", "width=1000,height=1200");
    if (!w) { alert("팝업 차단을 해제해주세요"); return; }

    const memberName = "전체 회원";
    const escapeHtml = (s: any) => String(s || "").replace(/[&<>"']/g, (c: string) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c));

    const rows = signedRecs.map((r: any, i: number) => {
      const m = memberMap.get(r.member_id) || {};
      const st = statusMeta(r.status || "");
      const signer = r.signer_role === "parent" ? "학부모" : r.signer_role === "staff" ? "직원" : "본인";
      return `
        <tr>
          <td>${i + 1}</td>
          <td><b>${escapeHtml(m.name || "-")}</b><br/><span class="sub">${m.member_type === "child" ? "아동" : "성인"}${m.guardian_name ? " · " + escapeHtml(m.guardian_name) : ""}</span></td>
          <td>${escapeHtml(r.attend_date || "-")}</td>
          <td>${escapeHtml(r.time_slot || "-")}</td>
          <td><span class="badge">${escapeHtml(st?.label || r.status || "-")}</span></td>
          <td>${signer}</td>
          <td>${escapeHtml(r.signed_at ? String(r.signed_at).replace("T", " ").slice(0, 19) : "-")}</td>
          <td class="sig-cell">${typeof r.signature==='string' && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(r.signature) ? `<img src="${escapeHtml(r.signature)}" alt="서명" />` : ""}</td>
        </tr>
      `;
    }).join("");

    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>출석 사인 이력</title>
<style>
body { font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; padding: 25px; color: #111; font-size: 12px; }
h1 { text-align: center; font-size: 20px; margin-bottom: 4px; letter-spacing: 1px; }
.sub-title { text-align: center; color: #666; font-size: 11px; margin-bottom: 20px; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 1px solid #333; padding: 6px 8px; text-align: center; vertical-align: middle; }
th { background: #f3f4f6; font-weight: bold; }
td.sig-cell { padding: 2px; width: 140px; height: 60px; background: #fafafa; }
td.sig-cell img { max-width: 130px; max-height: 55px; object-fit: contain; }
.sub { font-size: 10px; color: #666; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 4px; background: #e0e7ff; color: #3730a3; font-size: 10px; font-weight: bold; }
.footer { margin-top: 20px; text-align: right; font-size: 10px; color: #666; }
@media print { .no-print { display: none } }
.toolbar { text-align: center; margin-bottom: 15px; }
.toolbar button { padding: 8px 18px; margin: 0 4px; border: none; border-radius: 6px; cursor: pointer; }
.btn-print { background: #7c3aed; color: white; }
.btn-close { background: #e5e7eb; color: #111; }
</style></head><body>
<div class="toolbar no-print">
  <button class="btn-print" onclick="window.print()"> 인쇄 / PDF</button>
  <button class="btn-close" onclick="window.close()">❌ 닫기</button>
</div>
<h1>출석 사인 이력부</h1>
<div class="sub-title">아쿠수중운동센터 · 회원: <b>${escapeHtml(memberName)}</b> · 기간: ${escapeHtml(date)} · 총 ${signedRecs.length}건</div>
<table>
  <thead>
    <tr>
      <th style="width:30px">#</th>
      <th>회원</th>
      <th>날짜</th>
      <th>시간</th>
      <th>출결</th>
      <th>서명자</th>
      <th>서명 시각</th>
      <th style="width:150px">서명</th>
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>
<div class="footer">발행: ${new Date().toISOString().slice(0, 19).replace("T", " ")} · AQUNOTE 출석부 자동생성</div>
</body></html>`);
    w.document.close();
    setTimeout(() => { w.focus(); w.print(); }, 500);
  }

function exportSignedDay(date:string,members:any[],attendance:any[]) {
 const names=new Map(members.map(m=>[m.id,m.name]));
 const rows=attendance.filter(a=>!a.deleted_at&&a.signature&&normDate(a.attend_date||a.date||a.attendance_date||a.session_date)===date);
 if(!rows.length){alert('선택한 날짜에 서명 기록이 없습니다.');return;}
 const csv=(value:any)=>{let text=String(value??'');if(/^[\s]*[=+\-@]|^[\t\r\n]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};
 const lines=[['회원','수업일','수업시간','출결','서명자','서명 시각'],...rows.map(a=>[names.get(a.member_id)||'회원',date,a.time_slot,statusMeta(a.status)?.label||a.status,({parent:'학부모',self:'본인',staff:'직원'} as Record<string,string>)[a.signer_role]||'',a.signed_at])];
 const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.map(r=>r.map(csv).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download=`출석_사인_${date}.csv`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function SignInBoard({date,members,attendance,onOpenSign}:any) {
 const [search,setSearch]=useState('');
 const filtered=(members||[]).filter((m:any)=>m?.id&&String(m.name||'').toLowerCase().includes(search.trim().toLowerCase()));
 return <section className="as-board"><div className="as-att-row"><h2><PenLine size={17}/>태블릿 출석부</h2><input aria-label="회원명 검색" placeholder="회원명 검색" className="as-control" value={search} onChange={e=>setSearch(e.target.value)}/></div>
 {filtered.length?<div className="as-board-grid">{filtered.map((m:any)=>{const rec=attendanceForSignTarget(m,attendance,date);const signed=Boolean(rec?.signature);const present=['present','done','completed'].includes(rec?.status);const label=signed?(present?'출석완료':`${statusMeta(rec?.status)?.label||'서명'} · 서명 완료`):'사인하기';return <button type="button" key={m._signKey||m.id} className="as-member" onClick={()=>onOpenSign(m)}><strong><User size={16}/>{m.name||'회원'}</strong><span className="as-muted">{m._signSlot?`${m._signSlot.time_slot} · ${m._signSlot.lesson_name||'수업'}`:'예정 수업 없음'}</span><span className={`as-chip ${signed?(present?'good':'signed'):''}`}>{signed?<Check size={13}/>:<PenLine size={13}/>} {label}</span></button>;})}</div>:<p className="as-muted">표시할 회원이 없습니다.</p>}
 </section>;
}
