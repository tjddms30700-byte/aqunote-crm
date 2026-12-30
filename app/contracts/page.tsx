"use client";

import { useEffect, useState, useMemo, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import HomeButton from "@/components/HomeButton";
import { supabase } from "@/lib/supabase";
import { getActiveBranchId, useBranchWatch } from "@/lib/branchContext";
import {
  FileSignature, FileText, Plus, X, Save, Trash2, Search,
  UserCheck, Users, Calendar, ChevronLeft, Printer, Download, FolderOpen, BriefcaseBusiness, ArrowRight, ListChecks, PenLine, RotateCcw
} from "lucide-react";
import { CenterSeal } from "@/components/ContractSignaturePad";
import {saleSessions,saleRate,isContractSalePlan,contractPrice,memberContractFields,staffContractFields,isContractStaff,contractPlanFamily} from '@/lib/contractInputs3984';
import {createPortal} from 'react-dom';
import {AQUA_REFUND,AQUA_PREPAY,AQUA_MAKEUP,AQUA_ATTENDANCE,AQUA_HYGIENE,CONTRACT_CHECKS,CONTRACT_REVISION} from '@/lib/contractPolicy3946';
// ✅ v3.60.0: 템플릿 공용 모듈 분리
import { CONTRACT_TYPES, ACTIVE_CONTRACT_TYPES, typeLabel, buildContractTitle, TEMPLATES } from "@/lib/contractTemplates";

/**
 * v3.20.11: 계약서 폼 관리
 * - 근로계약서, 회원 이용계약서, 개인정보동의서 자체 폼 작성
 * - 서명 이미지 첨부 및 파일 저장
 * - 회원별 · 직원별 이력 관리
 */

// ✨ v3.33.0: 통합 회원이용계약서 (4페이지) + 파편 3종 삭제

// v3.20.24: 계약직 · 일용·시급제 근로계약서 템플릿 상수
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

export default function ContractsPageWrapper() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-gray-500">로딩중...</div>}>
      <ContractsPage />
    </Suspense>
  );
}

function ContractsPage() {
  const [contracts, setContracts] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [staffList, setStaffList] = useState<any[]>([]);
  const [staffError,setStaffError]=useState(false);const loadEpoch=useRef(0);
  // ✅ v3.39.0: 등록된 회원권 목록 로드 (가변 선택용)
  const [plans, setPlans] = useState<any[]>([]);
  // ✅ v3.61.0: 전자서명 링크 대상 선택 (자동입력)
  // ✅ v3.61.1: 대상 검색어
  // ✅ v3.39.3: 관리자 설정 페이지(/settings/programs)의 이용 프로그램 목록 로드
  const [servicePrograms, setServicePrograms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterCat, setFilterCat] = useState<"all" | "staff" | "member" | "other">("all");
  const [filterType, setFilterType] = useState("");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<any | null>(null);
  const [isSaving,setIsSaving]=useState(false);
  const editorOpen=Boolean(editing);
  useEffect(()=>{if(!editorOpen)return;const previous=document.body.style.overflow;const opener=document.activeElement as HTMLElement|null;document.body.style.overflow='hidden';const timer=window.setTimeout(()=>document.getElementById('ct-title')?.focus(),0);return ()=>{clearTimeout(timer);document.body.style.overflow=previous;opener?.focus();};},[editorOpen]);
  const saveLock=useRef(false);
  const [loadError,setLoadError]=useState("");
  const searchParams = useSearchParams();

  useEffect(() => { loadAll(); }, []);

  // v3.20.36: URL 파라미터 확장 - lead 상세 데이터 자동 수신 + form_data 매핑
  useEffect(() => {
    const newType = searchParams?.get("new");
    const subjectKind = searchParams?.get("subject_kind") as "staff" | "member" | null;
    const subjectId = searchParams?.get("subject_id") || "";
    const subjectName = searchParams?.get("subject_name") || "";
    const leadId = searchParams?.get("lead_id") || "";
    // 체험/상담 리드 상세
    const extraFromUrl = {
      phone: searchParams?.get("phone") || "",
      birth: searchParams?.get("birth") || "",
      guardian_name: searchParams?.get("guardian_name") || "",
      guardian_relation: searchParams?.get("guardian_relation") || "",
      address: searchParams?.get("address") || "",
      member_type: searchParams?.get("member_type") || "",
      lead_id: leadId,
    };
    if (newType && ACTIVE_CONTRACT_TYPES.some(t=>t.v===newType&&t.cat===subjectKind)) {
      openNewByType(newType, subjectKind as "staff" | "member", subjectId, subjectName, extraFromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // v3.20.21: 계약서 유형별 자동 폼장이 주입
  function defaultFormDataFor(contractType: string, subCat: "staff" | "member") {
    if (contractType === "employment") return {
      employment_type: "정규직",
      workplace: "경기도 하남시 위례대로 190, 위례효성 해링턴타워 203호 아쿠수중운동센터",
      duty: "아동발달에 대한 상담 및 지원사업, 행정 및 운영업무 보조",
      weekday_hours: "13:00 ~ 22:00 (휴게 19:30~20:30, 1시간)",
      saturday_hours: "10:00 ~ 14:30 (휴게 12:00~12:30, 30분)",
      base_salary: 2100000, meal_allowance: 200000, transport_allowance: 0,
      bonus_yn: "있음 (금액 상이함)", pay_day: 15,
      pay_method: "근로자 명의 예금통장 입금",
      insurance_employment: true, insurance_industrial: true,
      insurance_pension: true, insurance_health: true,
      employer_name: "위례아쿠수중운동센터", employer_ceo: "하유정",
      worker_phone: "",
    };
    // v3.20.24: 계약직 근로계약서
    if (contractType === "employment_fixed") return {
      employment_type: "계약직",
      workplace: "경기도 하남시 위례대로 190, 위례효성 해링턴타워 203호 아쿠수중운동센터",
      duty: "아동발달에 대한 상담 및 지원사업, 행정 및 운영업무 보조",
      weekday_hours: "13:00 ~ 22:00 (휴게 19:30~20:30, 1시간)",
      saturday_hours: "10:00 ~ 14:30 (휴게 12:00~12:30, 30분)",
      probation_months: 3,
      renewal_clause: "계약종료 30일 전 상호 협의로 갱신 가능",
      base_salary: 2100000, meal_allowance: 200000,
      pay_day: 15, pay_method: "근로자 명의 예금통장 입금",
      insurance_employment: true, insurance_industrial: true,
      insurance_pension: true, insurance_health: true,
      employer_name: "위례아쿠수중운동센터", employer_ceo: "하유정",
      worker_phone: "",
    };
    // v3.20.24: 일용·시급제 근로계약서
    if (contractType === "employment_daily") return {
      employment_type: "일용·시급제",
      workplace: "경기도 하남시 위례대로 190, 위례효성 해링턴타워 203호 아쿠수중운동센터",
      duty: "수중재활 수업 진행 및 해당 회원 지원 업무",
      daily_hours: 4,
      break_time: "수업 사이 10분",
      hourly_wage: 15000,
      daily_wage: 60000,
      pay_day: 15,
      pay_method: "근로자 명의 예금통장 입금",
      insurance_industrial: true, insurance_employment: false,
      insurance_pension: false, insurance_health: false,
      employer_name: "위례아쿠수중운동센터", employer_ceo: "하유정",
      worker_phone: "",
    };
    if (contractType === "nda") return {
      employer_name: "위례아쿠수중운동센터", employer_ceo: "하유정",
      worker_phone: "",
      confidential_scope: "회원·보호자 개인정보, 결제·매출 자료, 진단·치료 기록, 센터 운영 노하우 일체",
      duration_years: 3,
      penalty: "민형상 배상 및 근로계약 해지",
    };
    if (contractType === "resignation") return {
      worker_phone: "", birth_date: "",
      hire_date: "", last_work_date: todayStr(),
      reason: "개인 사유",
      handover_notes: "담당 회원 인수인계 및 자료 정리 완료",
    };
    if (contractType === "incident") return {
      worker_phone: "", incident_date: todayStr(),
      incident_desc: "", cause: "", pledge: "동일 사유로 재발 시 징계를 감수하겠습니다",
    };
    if (contractType === "member_service") return {
      guardian: "", phone: "", plan_name: "", sessions: 0, amount: 0,
      agree_contract: false, agree_privacy: false, agree_safety: false, agree_photo: false,
    };
    if (contractType === "privacy") return {
      guardian: "", phone: "", birth_date: "",
      agree_required: false, agree_optional_photo: false, agree_optional_marketing: false,
    };
    if (contractType === "safety") return {
      guardian: "", phone: "", health_note: "",
      agree_risk: false, agree_emergency: false,
    };
    // ✨ v3.33.0: 통합 회원이용계약서 4페이지 - 기본값
    if (contractType === "member_unified") return {
      plan: "", // ✨ STANDARD | ADVANCED | PREMIUM
      per_session_amount: 0, // 회당 기본 (STANDARD)
      sessions_per_week: 1, // 주 1회 고정
      sessions: 0, // 월 총 회수
      total_amount: 0,
      period_start: todayStr(),
      period_end: "",
      guardian: "", guardian_relation: "", phone: "", birth: "", address: "",
      health_note: "", medications: "", allergies: "",
      emergency_contact: "", emergency_relation: "",
      // 4페이지 별 동의 체크박스
      agree_contract: false, // Page 1: 이용계약
      agree_privacy_required: false, // Page 2: 개인정보 필수
      agree_privacy_optional: false, // Page 2: 선택 (목적 외 활용)
      agree_safety: false, // Page 3: 안전·입수
      agree_emergency: false, // Page 4: 응급처치 이송
      agree_aqua_risk: false, // Page 4: 수중재활 위험 인지
    };
    if (contractType === "consent_minor") return {
      guardian: "", relation: "부", phone: "", child_name: "", child_birth: "",
    };
    // ✅ v3.39.2: 지상재활·디바이스케어 계약서 기본 form_data
    if (contractType === "ground_care") return {
      // 회원권 정보 (수동 입력 또는 드롭다운 선택)
      _selected_plan_id: "",
      plan_name: "",
      sessions: 10, // 총 회수 기본값
      per_session_amount: 0,
      total_amount: 0,
      valid_months: 3, // 유효기간 개월 (5회권=2, 10회권=3, 20회권=6 자동 매핑)
      period_start: todayStr(), // 계약일 (오늘)
      period_end: "", // 만료일 (자동 계산)
      // 이용 프로그램 (가변 체크박스 - 관리자가 추가/편집 가능)
      programs: [
        { key: "movement", label: "1:1 맞춤 운동재활", checked: false },
        { key: "posture", label: "체형교정", checked: false },
        { key: "device", label: "디바이스 케어 (근막·소닉)", checked: false },
      ],
      // 회원 개인정보
      guardian: "", guardian_relation: "", phone: "", birth: "", address: "",
      // 건강 정보 (fallback으로 "없음" 표시)
      health_note: "", medications: "", allergies: "",
      emergency_contact: "", emergency_relation: "",
      // 동의 체크박스
      agree_contract: false,
      agree_safety: false,
      agree_refund: false,
    };
    return {};
  }

  // v3.20.30: 대상자 정보 + form_data → 계약서 본문 실시간 100% 치환
  function applyTemplateVars(body: string, editingObj: any): string {
    if (!body) return "";
    const fd = editingObj?.form_data || {};
    // v3.20.35: 신규 4종 서식용 변수 확장 (member_name, guardian_relation, center_name, staff_*, research_*)
    const subjName = editingObj?.subject_name || fd.name || fd.member_name || fd.staff_name || "";
    const vars: Record<string, string> = {
      name: subjName,
      member_name: subjName,
      staff_name: subjName,
      phone: fd.phone || fd.worker_phone || fd.contact || "",
      birth: fd.birth || fd.birth_date || fd.child_birth || fd.staff_birth || "",
      birth_date: fd.birth_date || fd.birth || fd.child_birth || "",
      staff_birth: fd.staff_birth || fd.birth || fd.birth_date || "",
      address: fd.address || "",
      start_date: editingObj?.start_date || fd.start_date || fd.hire_date || "",
      hire_date: fd.hire_date || editingObj?.start_date || fd.start_date || "",
      contract_date: editingObj?.contract_date || "",
      base_salary: fd.base_salary ? Number(fd.base_salary).toLocaleString() : "",
      meal_allowance: fd.meal_allowance ? Number(fd.meal_allowance).toLocaleString() : "",
      transport_allowance: fd.transport_allowance ? Number(fd.transport_allowance).toLocaleString() : "",
      workplace: fd.workplace || "",
      duty: fd.duty || "",
      weekday_hours: fd.weekday_hours || "",
      saturday_hours: fd.saturday_hours || "",
      bonus_yn: fd.bonus_yn || "",
      pay_day: fd.pay_day || "",
      pay_method: fd.pay_method || "",
      employer_name: fd.employer_name || "위례아쿠수중운동센터",
      employer_ceo: fd.employer_ceo || "하유정",
      center_name: fd.center_name || "위례아쿠수중운동센터",
      guardian: fd.guardian || fd.guardian_name || "",
      guardian_name: fd.guardian_name || fd.guardian || subjName,
      guardian_relation: fd.guardian_relation || fd.relation || "",
      plan: fd.plan_name || fd.plan || "", sessions: fd.sessions || "", sessions_per_week: fd.sessions_per_week || "",
      period_start: editingObj?.start_date || "", period_end: fd._open_ended ? "종결 시까지" : editingObj?.end_date || fd.period_end || "",
      check_standard:contractPlanFamily(String(fd.plan_name||fd.plan||''))==='STANDARD'?'☑':'□',
      check_advanced:contractPlanFamily(String(fd.plan_name||fd.plan||''))==='ADVANCED'?'☑':'□',
      check_premium:contractPlanFamily(String(fd.plan_name||fd.plan||''))==='PREMIUM'?'☑':'□',
      other_plan_line:(fd.plan_name||fd.plan)&&contractPlanFamily(String(fd.plan_name||fd.plan))==='OTHER'?'☑ 기타 요금제\n':'',
      special_notes:fd.special_notes||'미기재',
      relation: fd.relation || fd.guardian_relation || "",
      child_name: fd.child_name || "",
      child_birth: fd.child_birth || "",
      staff_role: fd.staff_role || fd.role || fd.duty || "재활강사",
      research_org: fd.research_org || "미기재",
      research_pi: fd.research_pi || "미기재",
      confidential_scope: fd.confidential_scope || "",
      duration_years: fd.duration_years || "",
      penalty: fd.penalty || "",
      // ✅ v3.39.0: 건강상태 변수 fallback ('없음' 자동 처리 - 코드명 노출 방지)
      health_note: fd.health_note && String(fd.health_note).trim() ? fd.health_note : "미기재",
      medications: fd.medications && String(fd.medications).trim() ? fd.medications : "없음",
      allergies: fd.allergies && String(fd.allergies).trim() ? fd.allergies : "없음",
      emergency_contact: fd.emergency_contact && String(fd.emergency_contact).trim() ? fd.emergency_contact : "미기재",
      emergency_relation: fd.emergency_relation && String(fd.emergency_relation).trim() ? fd.emergency_relation : "-",
      // ✅ v3.39.0: 회원권 가변 변수 (드롭다운 선택 결과 자동 바인딩)
      plan_name: fd.plan_name || fd.plan || "",
      total_sessions: fd.sessions ? String(fd.sessions) : (fd.total_sessions ? String(fd.total_sessions) : ""),
      total_amount: fd.total_amount ? Number(fd.total_amount).toLocaleString() : "0",
      per_session_amount: fd.per_session_amount ? Number(fd.per_session_amount).toLocaleString('ko-KR',{maximumFractionDigits:2}) : "0",
      valid_months: fd.valid_months ? String(fd.valid_months) : "3",
      // ✅ v3.39.2: 지상재활 계약서 자동 계산 변수
      // 만료일: 계약일 + 유효기간(개월) - 1일 자동 계산 (period_end 직접 입력 시 우선)
      end_date: (() => {
        if(editingObj?.contract_type==="employment_fixed")return editingObj.end_date||"";
        if (fd.period_end && String(fd.period_end).trim()) return fd.period_end;
        if (editingObj?.end_date) return editingObj.end_date;
        const startStr = fd.period_start || editingObj?.contract_date || editingObj?.start_date;
        const months = Number(fd.valid_months) || 3;
        if (!startStr) return "";
        try {
          const d = new Date(startStr);
          if (isNaN(d.getTime())) return "";
          d.setMonth(d.getMonth() + months);
          d.setDate(d.getDate() - 1);
          const y = d.getFullYear();
          const m = String(d.getMonth() + 1).padStart(2, "0");
          const dd = String(d.getDate()).padStart(2, "0");
          return `${y}-${m}-${dd}`;
        } catch { return ""; }
      })(),
      // 이용 프로그램 라인: 체크된 항목만 [■] 아닌 항목은 [ ] 로 렌더 (가변)
      programs_line: (() => {
        const progs = Array.isArray(fd.programs) ? fd.programs : [];
        if (progs.length === 0) return "[ ] 1:1 맞춤 운동재활  [ ] 체형교정  [ ] 디바이스 케어 (근막·소닉)";
        return progs.map((p: any) => `[${p.checked ? "■" : " "}] ${p.label}`).join("  ");
      })(),
    };
    // 모든 플레이스홀더 {{key}} 치환
    let out = body;
    for (const [k, v] of Object.entries(vars)) {
      const re = new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, "g");
      out = out.replace(re, () => String(v ?? ""));
    }
    // 또한 form_data의 임의 키도 자동 치환
    for (const [k, v] of Object.entries(fd)) {
      if (vars[k] !== undefined || !/^[a-z_][a-z0-9_]*$/i.test(k)) continue;
      const re = new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, "g");
      out = out.replace(re, () => String(v ?? ""));
    }
    return out;
  }

  // v3.20.36: extraFromUrl 파라미터로 체험/상담 리드 상세 데이터 자동 매핑
  function openNewByType(
    contractType: string,
    subCat: "staff" | "member",
    subjectId: string,
    subjectName: string,
    extra?: {
      phone?: string; birth?: string; guardian_name?: string; guardian_relation?: string;
      address?: string; member_type?: string; lead_id?: string;
    }
  ) {
    if(!ACTIVE_CONTRACT_TYPES.some(t=>t.v===contractType&&t.cat===subCat))return;
    // 기본 form_data에 URL에서 전달받은 리드 데이터 병합
    const baseForm: any = defaultFormDataFor(contractType, subCat);
    baseForm.template_revision=CONTRACT_REVISION;
    if(contractType==='member_unified')baseForm._open_ended=true;
    if(contractType.startsWith("employment")){baseForm.base_salary="";baseForm.weekday_hours="";baseForm.saturday_hours="";baseForm.pay_day="";}
    if (extra) {
      if (extra.phone) baseForm.phone = baseForm.phone || extra.phone;
      if (extra.phone) baseForm.worker_phone = baseForm.worker_phone || extra.phone;
      if (extra.birth) { baseForm.birth = extra.birth; baseForm.birth_date = extra.birth; }
      if (extra.guardian_name) baseForm.guardian_name = extra.guardian_name;
      if (extra.guardian_relation) baseForm.guardian_relation = extra.guardian_relation;
      if (extra.address) baseForm.address = extra.address;
      if (extra.member_type) baseForm.member_type = extra.member_type;
      if (extra.lead_id) baseForm.lead_id = extra.lead_id;
    }
    const draft={
      _branch:getActiveBranchId(),
      contract_type: contractType,
      subject_kind: subCat,
      subject_id: subjectId,
      subject_name: subjectName,
      title: cleanLabel(buildContractTitle(contractType, subjectName, todayStr())),
      contract_date: todayStr(),
      start_date: todayStr(),
      end_date: "",
      body: TEMPLATES[contractType] || "",
      form_data: baseForm,
      signature: "", counter_signature: "", status: "draft", note: "",
      auto_renew: false,
      renew_period_months: subCat === "staff" ? 12 : 12,
      // v3.20.36: 리드 원본 ID 보존 (추후 leads_inbox에 promoted_member_id 연결)
      _lead_id: extra?.lead_id || null,
    };
    setEditing(draft);
  }
  useBranchWatch(() => {setEditing(null);void loadAll();});

  async function loadAll() {
    const epoch=++loadEpoch.current;setLoading(true);setLoadError('');setStaffError(false);setStaffList([]);setMembers([]);setPlans([]);
    const {data:{session}}=await supabase.auth.getSession();
    const branchId = getActiveBranchId();
    if(!session||!branchId||branchId==='ALL'){setContracts([]);setMembers([]);setStaffList([]);setLoadError('직원 로그인 후 계약서를 관리할 센터를 선택해주세요.');setLoading(false);return;}
    const result=await supabase.from('contracts').select('*').eq('branch_id',branchId).order('contract_date',{ascending:false});
    if(epoch!==loadEpoch.current||branchId!==getActiveBranchId())return;
    if(result.error)setLoadError('계약서 이력을 조회하지 못했습니다. 센터 권한과 계약서 저장 설정을 확인해주세요.');
    setContracts(result.data||[]);


    // v3.20.36: 정식 회원 + 체험/상담 리드 통합 조회 (계약서 대상자 검색에서 체험/상담 회원도 노출)
    // ✅ v3.39.0: membership_plans 병렬 로드 (계약서 회원권 드롭다운)
    // ✅ v3.39.3: service_programs 병렬 로드 (관리자 설정 페이지 자동 반영)
    const [mRes, lRes, planRes, progRes] = await Promise.all([
      supabase.from("members").select("*").eq("branch_id",branchId).is("deleted_at", null).order("name"),
      supabase.from("leads_inbox").select("id, consult_form, status, promoted_member_id, created_at").eq("branch_id",branchId).is("promoted_member_id", null).order("created_at", { ascending: false }).limit(200),
      supabase.from("membership_plans").select("*").eq("is_active", true).order("sort_order", { ascending: true }),
      supabase.from("service_programs").select("*").eq("is_active", true).order("sort_order", { ascending: true }),
    ]);
    if(epoch!==loadEpoch.current||branchId!==getActiveBranchId())return;
    setPlans((planRes.data||[]).filter(isContractSalePlan));
    // service_programs 실패 시(테이블 미생성) localStorage fallback
    if (progRes.error || !Array.isArray(progRes.data) || progRes.data.length === 0) {
      try {
        const stored = typeof window !== "undefined" ? window.localStorage.getItem("aqunote_service_programs_v1") : null;
        if (stored) {
          const parsed = JSON.parse(stored);
          setServicePrograms(Array.isArray(parsed) ? parsed.filter((p: any) => p.is_active !== false) : []);
        } else {
          setServicePrograms([]);
        }
      } catch { setServicePrograms([]); }
    } else {
      setServicePrograms(progRes.data);
    }
    console.log(`[v3.39.3] membership_plans: ${(planRes.data || []).length}건 · service_programs: ${(progRes.data || []).length}건`);
    const memberList = (mRes.data || []).map((m: any) => ({
      ...m,
      id: m.id,
      source_type: "member",
      name: m.name,
      member_type: m.member_type,
      phone: m.phone,
      birth: m.birth,
      guardian_name: m.guardian_name || m?.extra?.consult_form?.guardian_name || "",
      status: m.status,
      _badge: m.status === "trial_scheduled" || m.status === "trial_done" ? "체험"
        : m.status === "waiting" || m.status === "new" ? "상담대기"
        : m.status === "regular" ? null : null,
    }));
    const leadList = (lRes.data || []).map((r: any) => {
      const cf = r.consult_form || {};
      const nm = cf.name || cf.child_name || cf.member_name;
      if (!nm) return null;
      return {
        id: `lead:${r.id}`,
        source_type: "lead",
        lead_id: r.id,
        name: nm,
        member_type: cf.member_type || (cf.child_name ? "child" : "adult"),
        phone: cf.phone || cf.guardian_phone || "",
        birth: cf.birth || cf.birth_date || cf.child_birth || "",
        guardian_name: cf.guardian_name || cf.parent_name || "",
        guardian_relation: cf.guardian_relation || cf.parent_relation || "",
        address: cf.address || "",
        consult_form: cf,
        status: r.status || "pending",
        _badge: "상담대기",
      };
    }).filter(Boolean) as any[];
    // 중복 제거 (이름+전화번호 뒷자리 8자리 기준)
    const seen = new Set<string>();
    const merged = [...memberList, ...leadList].filter((x: any) => {
      const key = `${(x.name || "").trim()}|${(x.phone || "").replace(/[^0-9]/g, "").slice(-8)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    setMembers(merged);
    // v3.20.36: 재직자 필터링 – status='resigned' 및 is_active=false 제외
    let sRes:any = await supabase.from("staff").select("id,name,phone,birth,address,position,role,hire_date,status,is_active,is_resigned,deleted_at").eq("branch_id",branchId).order("name");
    if(["42703","PGRST204"].includes(sRes.error?.code))sRes=await supabase.from("staff").select("id,name,phone,birth,address,position,role,hire_date,is_resigned,is_active").eq("branch_id",branchId).order("name");
    if(epoch!==loadEpoch.current||branchId!==getActiveBranchId())return;
    setStaffError(Boolean(sRes.error));
    setStaffList((sRes.data||[]).filter((row:any)=>isContractStaff(row,todayStr())).map((row:any)=>({...row,phone:staffContractFields(row).worker_phone})));

    setLoading(false);
  }

  const filtered = useMemo(() => {
    return contracts.filter(c => {
      if (filterCat !== "all") {
        const t = CONTRACT_TYPES.find(x => x.v === c.contract_type);
        if (!t || t.cat !== filterCat) return false;
      }
      if (filterType && c.contract_type !== filterType) return false;
      if (search) {
        const q = search.toLowerCase();
        const nameHit = (c.subject_name || "").toLowerCase().includes(q);
        const titleHit = (c.title || "").toLowerCase().includes(q);
        if (!nameHit && !titleHit) return false;
      }
      return true;
    });
  }, [contracts, filterCat, filterType, search]);

  const stats = useMemo(() => ({
    total: contracts.length,
    staff: contracts.filter(c => {
      const t = CONTRACT_TYPES.find(x => x.v === c.contract_type);
      return t?.cat === "staff";
    }).length,
    member: contracts.filter(c => {
      const t = CONTRACT_TYPES.find(x => x.v === c.contract_type);
      return t?.cat === "member";
    }).length,
    thisMonth: contracts.filter(c => c.contract_date?.startsWith(new Date().toISOString().slice(0,7))).length,
  }), [contracts]);

  function canSign(ed:any,notify=true,requireConsent=true){
    const missing:string[]=[];const fd=ed?.form_data||{};const required=CONTRACT_CHECKS[ed?.contract_type];
    if(!required||ed?._viewOnly||ed._branch!==getActiveBranchId())return false;
    if(!ed.subject_name?.trim()||!ed.contract_date)missing.push('대상 이름과 계약일');
    if(['member_unified','summary'].includes(ed.contract_type)&&![AQUA_REFUND,AQUA_PREPAY,AQUA_MAKEUP,AQUA_ATTENDANCE,AQUA_HYGIENE].every(section=>ed.body?.includes(section)))missing.push('계약서와 요약서의 공통 운영 규정');
    if(!ed.body?.trim()||/\{\{[^}]+\}\}/.test(applyTemplateVars(ed.body,ed)))missing.push('본문의 미입력 항목');
    if(ed.contract_type==='staff_privacy'&&!fd.staff_role?.trim())missing.push('소속·직책');
    if(ed.contract_type==='member_unified'){
      if(!(fd.plan_name||fd.plan)||!(Number(fd.sessions)>0)||!(Number(fd.total_amount)>0)||!ed.start_date||(!fd._open_ended&&(!ed.end_date||ed.end_date<ed.start_date))||!Number.isInteger(Number(fd.sessions))||!(Number(fd.per_session_amount)>0)||!Number.isInteger(Number(fd.sessions_per_week))||!(Number(fd.sessions_per_week)>0)||contractPrice(fd.per_session_amount,fd.sessions)!==Number(fd.total_amount))missing.push('상품·시작일·총 횟수·주당 횟수·단가와 총액');
    }
    if(ed.contract_type==='employment_fixed'&&(!ed.end_date||ed.end_date<ed.start_date))missing.push('기간제 종료일');
    if(ed.contract_type.startsWith('employment')){
      const keys=ed.contract_type==='employment_daily'?['work_days_hours','daily_hours','wage_terms','break_time','leave_terms','pay_day','pay_method','workplace','duty','insurance_terms']:['weekday_hours','saturday_hours','leave_terms','pay_day','pay_method','workplace','duty','insurance_terms'];
      if(!ed.start_date||keys.some(k=>!String(fd[k]??'').trim())||(ed.contract_type!=='employment_daily'&&!(Number(fd.base_salary)>0)))missing.push('근무일·시간·휴게·임금·지급·휴일 정보');
    }
    if(requireConsent)for(const c of required)if(fd[c.key]!==true)missing.push(c.label);
    if(missing.length&&notify)alert('서명 전 확인: '+missing.join(' / '));
    return !missing.length;
  }
  function documentKey(ed:any){return JSON.stringify([ed.contract_type,ed.title,ed.subject_kind,ed.subject_id,ed.subject_name,ed.contract_date,ed.start_date,ed.end_date,ed.body,ed.form_data,ed.auto_renew,ed.renew_period_months]);}
  function field(k:string,label:string,type='text'){
    return <label key={k}>{label}<input type={type} min={type==='number'?1:undefined} step={k==='per_session_amount'?'any':undefined} value={editing.form_data?.[k]??''} onChange={e=>{const value=type==='number'?(e.target.value===''?'':Number(e.target.value)):e.target.value;const fd={...editing.form_data,[k]:value};if(k==='plan_name')fd.plan=value;if(k==='sessions'||k==='per_session_amount')fd.total_amount=contractPrice(fd.per_session_amount,fd.sessions);setEditing({...editing,form_data:fd});}}/></label>;
  }
  function chooseTarget(id:string){
    const found=(editing.subject_kind==='staff'?staffList:members).find((row:any)=>row.id===id);
    const staff=editing.subject_kind==='staff';
    const fd={...editing.form_data,...(staff?staffContractFields(found):memberContractFields(found))};
    const next={...editing,_picked:id,subject_id:found?.source_type==='lead'?'':found?.id||'',_lead_id:found?.source_type==='lead'?found.lead_id:null,subject_name:found?.name||'',form_data:fd,signature:'',counter_signature:'',_signatureKey:null};
    if(staff&&fd.hire_date&&editing.contract_type.startsWith('employment'))next.start_date=fd.hire_date;
    if(found&&['summary','staff_privacy'].includes(next.contract_type)&&canSign(next,false,false))nextStep(next);
    else setEditing(next);
  }
  function choosePlan(id:string){
    const p=plans.find(x=>x.id===id);if(!p){setEditing({...editing,_manualPlan:true,form_data:{...editing.form_data,_selected_plan_id:''}});return;}
    const sessions=saleSessions(p),rate=saleRate(p),weekly=Number(p.sessions_per_week||p.weekly_sessions)||Number(String(p.name).match(/주\s*(\d+)\s*회?/)?.[1])||1;
    setEditing({...editing,_manualPlan:false,_weeklyCustom:false,form_data:{...editing.form_data,_selected_plan_id:p.id,plan:p.name,plan_name:p.name,sessions,total_amount:contractPrice(rate,sessions),per_session_amount:rate,sessions_per_week:weekly}});
  }

  function nextStep(ed=editing){
    if(!canSign(ed,true,false))return;
    setEditing({...ed,title:ed._customTitle&&ed.title?.trim()?ed.title:cleanLabel(buildContractTitle(ed.contract_type,ed.subject_name,ed.contract_date)),signature:'',counter_signature:'',_signatureKey:null,_view:'preview'});
  }
  function backToEdit(){
    if((editing.signature||editing.counter_signature)&&!confirm('정보를 수정하면 현재 입력한 서명과 동의가 초기화됩니다. 계속할까요?'))return;
    const fd={...editing.form_data};for(const c of CONTRACT_CHECKS[editing.contract_type]||[])fd[c.key]=false;
    setEditing({...editing,_view:'edit',form_data:fd,signature:'',counter_signature:'',_signatureKey:null});
  }
  function updateSignature(role:'signature'|'counter_signature',image:string){
    setEditing((ed:any)=>{if(!ed||ed._viewOnly||!canSign(ed,false))return ed;const key=documentKey(ed);const same=key===ed._signatureKey;return {...ed,signature:same?ed.signature:'',counter_signature:same?ed.counter_signature:'',[role]:image,_signatureKey:key};});
  }
  async function save(){if(saveLock.current)return;saveLock.current=true;setIsSaving(true);try{await persist();}catch{alert('저장하지 못했습니다. 계약서 목록을 확인한 뒤 다시 시도해주세요.');}finally{saveLock.current=false;setIsSaving(false);}}
  async function persist() {
    if(!editing||editing._viewOnly||!ACTIVE_CONTRACT_TYPES.some(t=>t.v===editing.contract_type))return;
    if(!editing.id&&editing.contract_type==='member_unified'&&!editing.body.includes(AQUA_REFUND))return alert('최신 환불 조항을 확인해주세요.');
    const signed=!!(editing.signature&&editing.counter_signature)&&editing._signatureKey===documentKey(editing);
    if((editing.signature||editing.counter_signature)&&(!signed||!canSign(editing)))return alert('본문·조건이 변경되었거나 서명이 부족합니다. 양쪽 서명을 다시 받아주세요.');
    if (!editing.subject_name) return alert("대상(회원/직원)명을 입력해 주세요");
    if (!editing.title) return alert("계약서 제목을 입력해 주세요");

    // ✅ v3.20.18: 회원 계약서 필수 동의 체크 검증
    if (editing.subject_kind === "member" && editing.contract_type === "member_service") {
      const fd = editing.form_data || {};
      const missing: string[] = [];
      if (!fd.agree_contract) missing.push("계약·환불·위약금 조항 동의");
      if (!fd.agree_privacy)  missing.push("개인정보 수집·이용 동의");
      if (!fd.agree_safety)   missing.push("안전 관리·책임 조항 동의");
      if (missing.length > 0) {
        alert(`❌ 필수 동의 항목이 체크되지 않았습니다:\n\n• ${missing.join("\n• ")}\n\n하단 동의 체크박스를 모두 처리해 주세요.`);
        return;
      }
    }
    const branchId = getActiveBranchId();
    if(!branchId||branchId==='ALL'||editing._branch!==branchId)return alert('센터를 다시 선택한 뒤 계약서를 열어주세요.');
    const {data:{session}}=await supabase.auth.getSession();if(!session)return alert('직원 로그인이 필요합니다.');
    const {data:branch}=await supabase.from('branches').select('org_id').eq('id',branchId).maybeSingle();
    const orgId=branch?.org_id;if(!orgId)return alert('선택한 센터의 소속을 확인할 수 없습니다.');
    const payload: any = {
      org_id: orgId,
      ...(branchId ? { branch_id: branchId } : {}),
      contract_type: editing.contract_type,
      subject_kind: editing.subject_kind,
      subject_id: editing.subject_id || null,
      subject_name: editing.subject_name,
      title: editing.title,
      contract_date: editing.contract_date,
      start_date: editing.start_date || null,
      end_date: editing.end_date || null,
      body: signed ? resolvedBody(editing) : editing.body,
      signature: editing.signature || null,
      counter_signature: editing.counter_signature || null,
      status: signed ? "signed" : "draft",
      note: editing.note || null,
      // ✅ v3.20.15: 필드 값 JSON 저장 (상담신청서과 동일 방식)
      form_data: editing.form_data || null,
      // v3.20.22: 자동연장 설정
      auto_renew: editing.auto_renew !== false,
      renew_period_months: editing.renew_period_months || 12,
      terminated_at: editing.terminated_at || null,
      termination_reason: editing.termination_reason || null,
    };

    const saveQuery=editing.id?supabase.from('contracts').update(payload).eq('id',editing.id).eq('branch_id',branchId).eq('status','draft'):supabase.from('contracts').insert(payload);
    const {data,error}=await saveQuery.select('id,status,body,signature,counter_signature').single();
    if(error||!data||data.status!==payload.status||data.body!==payload.body||(signed&&(data.signature!==payload.signature||data.counter_signature!==payload.counter_signature)))return alert('계약서 저장 확인에 실패했습니다. 다시 저장하기 전에 계약서 목록을 확인해주세요.');
    setEditing({...editing,id:data.id,body:data.body,status:data.status,_view:signed?'preview':'edit',_viewOnly:signed});
    alert(signed?'서명 완료본을 계약서 목록에 저장했습니다. PDF 저장 또는 인쇄로 사본을 교부하세요.':'초안을 저장했습니다.');
    void loadAll();
  }

  async function del(c: any) {
    if(c.status!=="draft"||!ACTIVE_CONTRACT_TYPES.some(t=>t.v===c.contract_type)||c.form_data?.template_revision!==CONTRACT_REVISION)return;
    const branchId=getActiveBranchId();if(!branchId||branchId!==c.branch_id)return;
    if (!confirm(`"${c.title}" 계약서를 삭제할까요?\n\n삭제된 데이터는 복구할 수 없습니다.`)) return;
    const { error } = await supabase.from("contracts").delete().eq("id", c.id).eq("branch_id",branchId).eq("status","draft");
    if (error) return alert("삭제 실패: " + error.message);
    loadAll();
  }

  function resolvedBody(ed:any){
    if(ed?.status==='signed'&&[CONTRACT_REVISION,'2026-11-26'].includes(ed.form_data?.template_revision))return ed.body||'';
    if(ed?._viewOnly)return applyTemplateVars(ed.body||'',ed);
    const fields=CONTRACT_CHECKS[ed.contract_type]||[];
    return applyTemplateVars(ed.body||'',ed)+(fields.length?'\n\n확인 및 동의 내역\n'+fields.map(x=>(ed.form_data?.[x.key]?'✓ ':'□ ')+x.label).join('\n'):'');
  }
  function handlePrint(){
    const w=window.open('', '_blank', 'width=900,height=1100');if(!w)return alert('팝업 차단을 해제해주세요.');
    w.document.write(renderContractHtmlForStorage(editing));w.document.close();w.focus();
    const imgs=Array.from(w.document.images);void Promise.all(imgs.map(img=>img.decode().catch(()=>{}))).then(()=>w.print());
  }
  function renderContractHtmlForStorage(ed:any){
    const esc=(v:any)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c));
    const sig=(v:any)=>typeof v==='string'&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v)?'<img alt="서명" src="'+v+'">':v==='seal'?'<img alt="기존 센터 직인" src="'+location.origin+'/center_seal.png">':'<span>미서명</span>';
    const signed=ed.status==='signed'||(ed.signature&&ed.counter_signature&&ed._signatureKey===documentKey(ed));
    const signer=ed.form_data?.guardian||ed.form_data?.guardian_name||ed.subject_name;
    const body=resolvedBody(ed);
    const pageParts=ed.contract_type==='member_unified'?body.split(/(?:^|\n)═+\n(?=【PAGE [2-4]】)/).map((x:string)=>x.trim()).filter(Boolean):[body];
    const printBody=pageParts.map((x:string,i:number)=>`<article class="${i?'next-page':''}">${esc(x.replace(/^═+$/gm,'').trim())}</article>`).join('');
    return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${esc(ed.title)}</title><style>@page{size:A4;margin:15mm}body{color:#172334;font:11pt/1.65 system-ui,sans-serif;margin:0}header{border-bottom:2px solid #0e4a51;padding-bottom:8pt;margin-bottom:14pt}h1{font-size:20pt;margin:0}article.next-page{break-before:page}article{white-space:pre-wrap;overflow-wrap:anywhere;word-break:keep-all}section{display:flex;gap:12pt;margin-top:18pt;break-inside:avoid}section div{width:50%;border:1px solid #bec8cc;padding:10pt}img{display:block;max-width:100%;height:48pt;object-fit:contain}</style><body><header><h1>${esc(ed.title||typeLabel(ed.contract_type))}</h1><span>${esc(ed.subject_name)} · ${esc(ed.contract_date)} · ${signed?'서명 문서':'미서명 초안'}</span></header>${printBody}<section><div>${ed.subject_kind==='staff'?'직원':'회원·법정대리인'}: ${esc(signer)}${sig(ed.signature)}</div><div>센터: ${esc(ed.form_data?.employer_name||'위례아쿠수중운동센터')}${sig(ed.counter_signature)}</div></section></body></html>`;
  }

  return (
    <main className="ct-page max-w-7xl mx-auto px-3 md:px-6 py-6 md:py-10">
      <style>{`
.ct-page,.ct-overlay{color:#334155;font-variant-numeric:tabular-nums}.ct-page{background:#f8fafc}.ct-page svg,.ct-dialog svg{stroke-width:1.75;flex-shrink:0}.ct-card,.ct-paper{min-width:0;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:16px;box-shadow:0 1px 2px rgba(15,23,42,.04)}.ct-group{margin-bottom:12px}.ct-group.member{background:#f0f9ff;border-color:#bae6fd}.ct-group h2,.ct-card h3,.ct-dialog h2{display:flex;align-items:center;gap:7px;font-weight:750;color:#0f172a}.ct-group h2{margin-bottom:10px}.ct-group-grid,.ct-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.ct-group-grid .ct-button{text-align:left;justify-content:flex-start;white-space:normal}.ct-group-grid .ct-button span{flex:1}.ct-kpi{display:flex;align-items:center;gap:10px;color:#64748b}.ct-kpi strong{display:block;font-size:24px;font-weight:750;color:#0f172a}.ct-kpi .ct-accent{color:#0284c7}.ct-button{display:inline-flex;justify-content:center;align-items:center;gap:6px;min-height:42px;padding:7px 12px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-weight:650;font-size:14px}.ct-button:not(:disabled):hover{background:#f0f9ff;color:#0369a1}.ct-button.primary{background:#0284c7;border-color:#0284c7;color:white}.ct-button.primary:not(:disabled):hover{background:#0369a1;color:white}.ct-button:disabled{opacity:.45;cursor:not-allowed}
.ct-overlay{position:fixed;inset:0;z-index:160;display:grid;place-items:center;background:#0f172a66;padding:18px}.ct-dialog{width:min(100%,880px);height:min(920px,94vh);height:min(920px,94dvh);display:grid;grid-template-rows:auto minmax(0,1fr) auto;background:#f8fafc;border-radius:14px;overflow:hidden}.ct-header,.ct-footer{background:#fff;padding:10px 16px}.ct-header{border-bottom:1px solid #e2e8f0;padding-top:max(10px,env(safe-area-inset-top))}.ct-footer{border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;gap:8px;padding-bottom:max(10px,env(safe-area-inset-bottom))}.ct-row,.ct-actions{display:flex;align-items:center;gap:8px}.ct-row{justify-content:space-between}.ct-row h2 svg{color:#0284c7}.ct-steps{display:grid;grid-template-columns:1fr 1fr;margin-top:8px;gap:7px;font-size:13px}.ct-steps li{padding:6px 8px;border:1px solid #e2e8f0;border-radius:10px;color:#64748b}.ct-steps li[aria-current=step]{background:#f0f9ff;border-color:#0284c7;color:#0369a1;font-weight:700}.ct-steps small{font-size:10px;color:#64748b}.ct-content{overflow-y:auto;overscroll-behavior:contain;min-height:0;padding:22px 14px 14px;display:grid;align-content:start;gap:12px}.ct-content h3{margin-bottom:9px}.ct-grid label,.ct-card>label,.ct-dates span{display:block;font-size:13px;font-weight:650}.ct-content input:not([type=checkbox]),.ct-content select,.ct-dates output{width:100%;display:block;min-height:44px;margin-top:4px;border:1px solid #e2e8f0;border-radius:10px;background:#fff;padding:8px;font-size:16px;font-weight:400;min-width:0;color:#0f172a}.ct-dates{margin-top:10px;grid-template-columns:repeat(3,minmax(0,1fr))}.ct-dates output,.ct-summary{background:#f0f9ff;color:#0369a1}.ct-summary{padding:8px;border-radius:10px;margin-top:8px;font-size:13px}.ct-dialog details summary{cursor:pointer;font-size:13px;font-weight:650;padding:6px 0}.ct-dialog details .ct-button{margin-top:8px}.ct-paper{padding:clamp(15px,4vw,32px)}.ct-paper>h3{color:#0f172a;font-size:19px;font-weight:750}.ct-metadata{display:flex;flex-wrap:wrap;gap:10px 18px;border-bottom:1px solid #e2e8f0;padding:0 0 12px;margin-bottom:14px}.ct-metadata dt{color:#64748b;font-size:12px}.ct-metadata dd{font-size:14px;color:#0f172a;font-weight:650}.ct-document{font-size:14px;line-height:1.75;white-space:pre-wrap;overflow-wrap:anywhere}.ct-checks label{display:flex;align-items:center;gap:9px;min-height:40px;border-top:1px solid #f1f5f9;font-weight:500}.ct-checks input{width:19px;height:19px;accent-color:#0284c7;flex-shrink:0}.ct-signatures h4{margin-bottom:5px;font-size:13px;font-weight:700}.ct-pad-surface{height:clamp(145px,23vh,225px);border-radius:10px;border:2px dashed #cbd5e1;background:#fff;overflow:hidden}.ct-pad-surface canvas{display:block;width:100%;height:100%;touch-action:none;cursor:crosshair}.ct-pad-surface img,.ct-signatures>div>img{width:100%;height:100%;max-height:220px;object-fit:contain}.ct-pad .ct-button{margin-top:6px}.ct-note{font-size:12px;color:#64748b;margin-top:8px}
@media(max-width:1024px){.ct-overlay{padding:0}.ct-dialog{width:100%;height:100vh;height:100dvh;border-radius:0}.ct-signatures{grid-template-columns:1fr}}@media(max-width:525px){.ct-grid,.ct-dates{grid-template-columns:1fr}.ct-group.member .ct-group-grid{grid-template-columns:1fr}.ct-group-grid .ct-button{font-size:12px;padding:6px}.ct-steps small{display:none}.ct-button{padding-inline:8px}}
`}</style>
      <style jsx global>{`
        /* v3.20.23: Pretendard · Noto Sans KR · Nanum Gothic 고딕 웹폰트 (화면/인쇄 통일) */
        @import url('https://cdn.jsdelivr.net/gh/orioncactus/pretendard/dist/web/variable/pretendardvariable.css');
        @import url('https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;800&family=Nanum+Gothic:wght@400;700;800&display=swap');

        /* 계약서 본문 – 화면용 (편집 단계) */
        .contract-body {
          white-space: pre-wrap;
          font-family: 'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Nanum Gothic', -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
          line-height: 1.55;
          font-size: 12.5px;
          letter-spacing: -0.015em;
          color: #111;
          background: #fff;
          word-break: keep-all;
          text-align: justify;
        }
        .contract-body h1, .contract-body h2, .contract-body h3 {
          font-family: 'Pretendard Variable', Pretendard, 'Noto Sans KR', sans-serif;
          font-weight: 700;
        }
        .contract-sign-area { page-break-inside: avoid; break-inside: avoid; }

        @media print {
          .no-print { display: none !important; }
          .print-only { display: block !important; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #fff !important; font-family: 'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Nanum Gothic', sans-serif !important; }
          main { max-width: 100% !important; padding: 0 !important; margin: 0 !important; }

          /* 모달 배경 제거 */
          .fixed.inset-0 { position: static !important; background: #fff !important; padding: 0 !important; }
          .fixed.inset-0 > div { max-width: 100% !important; width: 100% !important; max-height: none !important; box-shadow: none !important; border-radius: 0 !important; overflow: visible !important; }
          .fixed.inset-0 > div > div { max-height: none !important; overflow: visible !important; }
          .fixed.inset-0 .bg-gradient-to-r,
          .fixed.inset-0 .border-b { border: none !important; background: transparent !important; }

          /* v3.20.30: A4 1페이지 완전 압축 – 6mm 8mm 마진 + line-height 1.3 */
          @page { size: A4; margin: 6mm 8mm; }

          html, body { font-size: 8.5pt !important; line-height: 1.3 !important; letter-spacing: -0.03em !important; }

          .contract-body {
            border: none !important;
            padding: 0 !important;
            margin: 0 !important;
            font-size: 8.5pt !important;
            line-height: 1.35 !important;
            min-height: auto !important;
            height: auto !important;
            max-height: none !important;
            overflow: visible !important;
            resize: none;
            letter-spacing: -0.03em !important;
            page-break-inside: auto;
            word-break: keep-all;
            font-family: 'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Nanum Gothic', sans-serif !important;
          }
          /* v3.20.25: 모든 블록 요소 margin/padding을 이전의 50%로 압축 */
          .contract-body p,
          .contract-body div,
          .contract-body li,
          .contract-body ul,
          .contract-body ol {
            margin: 0 !important;
            margin-bottom: 2px !important;
            padding: 0 !important;
            padding-bottom: 0 !important;
            line-height: 1.35 !important;
          }
          .contract-body h1 {
            font-size: 14pt !important;
            margin: 0 0 3px 0 !important;
            padding: 0 0 2px 0 !important;
            line-height: 1.2 !important;
          }
          .contract-body h2 {
            font-size: 10pt !important;
            margin: 3px 0 1px 0 !important;
            padding: 0 !important;
            line-height: 1.25 !important;
          }
          .contract-body h3 {
            font-size: 9pt !important;
            margin: 2px 0 1px 0 !important;
            padding: 0 !important;
          }
          .contract-body br { line-height: 1 !important; }
          .contract-body p,
          .contract-body div,
          .contract-body li { margin: 0 !important; padding: 0 !important; break-inside: auto; }
          .contract-body br { line-height: 1.2 !important; }

          /* 모달 헤더 제목 */
          h1 { font-size: 12pt !important; margin: 0 0 4px 0 !important; }
          h2 { font-size: 10pt !important; margin: 4px 0 2px 0 !important; }
          h3 { font-size: 9pt !important; margin: 3px 0 1px 0 !important; }

          /* v3.20.25: 서명·직인 영역 – A4 1장 최하단 안에 무조건 수용 (padding 4~6px) */
          .contract-sign-area {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            page-break-before: auto !important;
            margin-top: 3mm !important;
            padding: 4px 6px !important;
            font-size: 8pt !important;
            line-height: 1.3 !important;
            gap: 4px !important;
          }
          .contract-sign-area > * { padding: 4px 6px !important; margin: 0 !important; }
          .contract-sign-area img {
            max-width: 30mm !important;
            max-height: 45px !important;
            object-fit: contain !important;
          }

          /* v3.20.25: 모달 내부 입력 폼의 서명·직인 박스를 인쇄 시 완전 숨김 */
          .no-print, .no-print *,
          [data-noprint], [data-noprint] * {
            display: none !important;
            visibility: hidden !important;
            height: 0 !important;
            width: 0 !important;
            overflow: hidden !important;
          }
          /* 입력용 폼 요소는 무조건 미포함 (input/textarea/select 자체도 숨김) */
          input:not(.print-keep),
          textarea:not(.print-keep),
          select:not(.print-keep) {
            display: none !important;
          }

          /* 모든 grid/flex 여백 축소 */
          .fixed.inset-0 .space-y-2 > * + * { margin-top: 2mm !important; }
          .fixed.inset-0 .space-y-3 > * + * { margin-top: 3mm !important; }
          .fixed.inset-0 .space-y-4 > * + * { margin-top: 3mm !important; }
          .fixed.inset-0 .gap-2 { gap: 2mm !important; }
          .fixed.inset-0 .gap-3 { gap: 3mm !important; }
          .fixed.inset-0 .p-3, .fixed.inset-0 .p-4, .fixed.inset-0 .p-5 { padding: 2mm !important; }
          .fixed.inset-0 .py-3, .fixed.inset-0 .py-4 { padding-top: 2mm !important; padding-bottom: 2mm !important; }
          .fixed.inset-0 .my-2, .fixed.inset-0 .my-3, .fixed.inset-0 .my-4 { margin-top: 2mm !important; margin-bottom: 2mm !important; }
          .fixed.inset-0 .mt-4, .fixed.inset-0 .mt-6, .fixed.inset-0 .mt-8 { margin-top: 3mm !important; }

          input, textarea, select, button, label { visibility: visible; }
          .no-print, .no-print * { display: none !important; }

          .contract-print { border: none !important; padding: 0 !important; }
        }
        .print-only { display: none; }

        /* 화면에서 계약서로 보기 모드 (A4 프리뷰) */
        .contract-preview-a4 {
          font-family: 'Pretendard Variable', Pretendard, 'Noto Sans KR', 'Nanum Gothic', sans-serif !important;
          font-size: 12.5px !important;
          line-height: 1.55 !important;
        }
      `}</style>

      <div className="no-print">
        <div className="flex items-center gap-2 mb-3">
          <HomeButton />
          <span className="text-gray-300">/</span>
          <Link href="/settings" className="text-sm text-gray-500 hover:text-aqu-700 flex items-center gap-1">
            <ChevronLeft className="w-4 h-4" /> 설정
          </Link>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h1 className="text-2xl md:text-3xl font-bold text-aqu-900 flex items-center gap-2">
            <FileSignature className="w-7 h-7 text-sky-600" /> 계약서 관리
          </h1>
          <p className="text-sm text-slate-600">서식을 선택하고 센터 기기에서 직접 서명하세요.</p>
        </div>

        {/* KPI */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <KPI label="전체 계약서" val={stats.total} icon={FolderOpen} highlight />
          <KPI label="근로계약" val={stats.staff} icon={BriefcaseBusiness} />
          <KPI label="회원계약" val={stats.member} icon={Users} />
          <KPI label="이번 달" val={stats.thisMonth} icon={Calendar} />
        </div>
        {loadError&&<p role="alert" className="ct-card">{loadError}</p>}
        {(['member','staff'] as const).map(group=><section key={group} className={`ct-card ct-group ${group}`} aria-label={group==='member'?'회원 계약·안내':'직원·인사 서식'}><h2>{group==='member'?<Users size={18}/>:<BriefcaseBusiness size={18}/>} {group==='member'?'회원 계약·안내':'직원·인사 서식'}</h2><div className="ct-group-grid">{(group==='member'?['member_unified','summary']:['employment','employment_fixed','employment_daily','staff_privacy']).map(key=>{const t=ACTIVE_CONTRACT_TYPES.find(x=>x.v===key);if(!t)return null;return <button key={key} type="button" disabled={loading||!!loadError} onClick={()=>openNewByType(t.v,group,'','')} className="ct-button"><FileText size={17}/><span>{cleanLabel(t.l)} 작성</span><ArrowRight size={15}/></button>;})}</div></section>)}
        <p className="mb-3 text-xs text-slate-500">기존 서명 문서와 종료된 서식은 이력으로 보존합니다.</p>
        {/* 필터 */}
        <div className="bg-white rounded-xl border border-slate-200 p-3 mb-4 flex flex-wrap items-center gap-2">
          {(["all","staff","member","other"] as const).map(c => (
            <button key={c} onClick={() => { setFilterCat(c); setFilterType(""); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${filterCat === c ? "bg-sky-600 text-white" : "bg-white border border-gray-200 text-gray-600 hover:bg-gray-50"}`}>
              {c === "all" ? "전체" : c === "staff" ? "직원" : c === "member" ? "회원" : "기타"}
            </button>
          ))}
          <select value={filterType} onChange={e => setFilterType(e.target.value)}
            className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs">
            <option value="">전체 유형</option>
            {CONTRACT_TYPES.filter(t => filterCat === "all" || t.cat === filterCat).map(t => (
              <option key={t.v} value={t.v}>{cleanLabel(t.l)}</option>
            ))}
          </select>
          <div className="flex items-center gap-1 flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-gray-400" />
            <input type="text" value={search} onChange={e => setSearch(e.target.value)}
              placeholder="이름·제목 검색"
              className="flex-1 px-2 py-1.5 border border-gray-200 rounded-lg text-xs" />
          </div>
        </div>
      </div>

      {/* 리스트 */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden no-print">
        {loading ? (
          <div className="p-8 text-center text-gray-400">불러오는 중...</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-gray-400">
            <FileText className="w-10 h-10 mx-auto mb-2 opacity-30" />
            등록된 계약서가 없습니다.<br />
            <span className="text-xs">상단의 "+" 버튼으로 새 계약서를 작성해 주세요.</span>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-sky-50/60 border-b border-slate-200">
              <tr>
                <th className="text-left px-3 py-2 text-xs font-semibold text-gray-700">유형</th>
                <th className="text-left px-3 py-2 text-xs font-semibold text-gray-700">대상</th>
                <th className="text-left px-3 py-2 text-xs font-semibold text-gray-700">제목</th>
                <th className="text-left px-3 py-2 text-xs font-semibold text-gray-700">계약일</th>
                <th className="text-left px-3 py-2 text-xs font-semibold text-gray-700">기간</th>
                <th className="text-center px-3 py-2 text-xs font-semibold text-gray-700">상태</th>
                <th className="text-right px-3 py-2 text-xs font-semibold text-gray-700">관리</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(c => (
                <tr key={c.id} className="border-t border-gray-100 hover:bg-sky-50/30">
                  <td className="px-3 py-2">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded border ${"bg-slate-50 text-slate-700 border-slate-200"}`}>
                      {cleanLabel(typeLabel(c.contract_type))}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-medium text-slate-800">{c.subject_name}</td>
                  <td className="px-3 py-2 text-gray-700">{c.title}</td>
                  <td className="px-3 py-2 text-xs text-gray-600">{c.contract_date}</td>
                  <td className="px-3 py-2 text-xs text-gray-600">
                    {c.start_date && c.end_date ? `${c.start_date} ~ ${c.end_date}` : c.start_date || "-"}
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span className={`text-[10px] px-2 py-0.5 rounded-full ${
                      c.status === "signed" ? "bg-green-100 text-green-700" :
                      c.status === "sent" ? "bg-blue-100 text-blue-700" :
                      "bg-gray-100 text-gray-600"
                    }`}>
                      {c.status === "signed" ? "✓ 서명완료" : c.status === "sent" ? "📤 발송" : "📝 초안"}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button onClick={() => {
                      // ✅ v3.39.3: 재오픈 시 form_data 정규화 (빈칸 버그 방지)
                      const safe = { ...c };
                      const fd = c.form_data || {};
                      // form_data가 문자열(JSON)로 저장된 경우 파싱
                      const fdObj = typeof fd === "string" ? (() => { try { return JSON.parse(fd); } catch { return {}; } })() : fd;
                      safe.form_data = { ...(fdObj || {}) };
                      // 지상재활/수중재활 계약서: 회원권/기간 필드 자동 채움 (누락된 값만)
                      if (c.contract_type === "ground_care" || c.contract_type === "member_unified") {
                        if (!safe.form_data.plan_name && safe.form_data.plan) safe.form_data.plan_name = safe.form_data.plan;
                        if (!safe.form_data.sessions && safe.form_data.total_sessions) safe.form_data.sessions = safe.form_data.total_sessions;
                        // 회당 단가 역산
                        if (!safe.form_data.per_session_amount && safe.form_data.total_amount && safe.form_data.sessions) {
                          safe.form_data.per_session_amount = Number(safe.form_data.total_amount) / Math.max(1, Number(safe.form_data.sessions));
                        }
                        // 총 금액 역산
                        if (!safe.form_data.total_amount && safe.form_data.per_session_amount && safe.form_data.sessions) {
                          safe.form_data.total_amount = Number(safe.form_data.per_session_amount) * Number(safe.form_data.sessions);
                        }
                        // period_start 기본값
                        if (!safe.form_data.period_start) safe.form_data.period_start = c.contract_date || c.start_date || "";
                        // valid_months 기본값 (회수 기반 자동 매핑)
                        if (!safe.form_data.valid_months) {
                          const sess = Number(safe.form_data.sessions || 0);
                          safe.form_data.valid_months = sess <= 5 ? 2 : sess <= 10 ? 3 : sess <= 20 ? 6 : 3;
                        }
                        // period_end 자동 계산 (누락 시)
                        if (!safe.form_data._open_ended && !safe.form_data.period_end && safe.form_data.period_start && safe.form_data.valid_months) {
                          try {
                            const d = new Date(safe.form_data.period_start);
                            d.setMonth(d.getMonth() + Number(safe.form_data.valid_months));
                            d.setDate(d.getDate() - 1);
                            const y = d.getFullYear();
                            const m = String(d.getMonth() + 1).padStart(2, "0");
                            const dd = String(d.getDate()).padStart(2, "0");
                            safe.form_data.period_end = `${y}-${m}-${dd}`;
                          } catch {}
                        }
                        // programs 배열 기본값 (ground_care)
                        if (c.contract_type === "ground_care" && !Array.isArray(safe.form_data.programs)) {
                          safe.form_data.programs = [
                            { key: "movement", label: "1:1 맞춤 운동재활", checked: false },
                            { key: "posture", label: "체형교정", checked: false },
                            { key: "device", label: "디바이스 케어 (근막·소닉)", checked: false },
                          ];
                        }
                      }
                      const viewOnly=c.status==='signed'||!ACTIVE_CONTRACT_TYPES.some(t=>t.v===c.contract_type)||c.form_data?.template_revision!==CONTRACT_REVISION;
                      setEditing({...safe,_branch:getActiveBranchId(),_viewOnly:viewOnly,_view:viewOnly?'preview':'edit'});
                    }} className="text-xs text-sky-600 hover:text-sky-800 mr-2">보기/편집</button>
                    {c.status==="draft"&&c.form_data?.template_revision===CONTRACT_REVISION&&<button onClick={() => del(c)} className="text-red-400 hover:text-red-600" title="삭제">
                      <Trash2 className="w-3.5 h-3.5 inline" />
                    </button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editing && createPortal(<div className="ct-overlay" onKeyDown={e=>{if(e.key==='Escape'&&!isSaving){e.preventDefault();setEditing(null);}}}>
        <section className="ct-dialog" role="dialog" aria-modal="true" aria-labelledby="ct-title">
          <header className="ct-header"><div className="ct-row"><h2 id="ct-title" tabIndex={-1}><FileSignature size={20}/>{cleanLabel(typeLabel(editing.contract_type))}</h2><button className="ct-button" aria-label="닫기" disabled={isSaving} onClick={()=>setEditing(null)}><X size={19}/></button></div>
            {!editing._viewOnly&&<ol className="ct-steps" aria-label="작성 단계"><li aria-current={editing._view!=='preview'?'step':undefined}>1. 정보 입력 <small>센터</small></li><li aria-current={editing._view==='preview'?'step':undefined}>2. 내용 확인 및 서명 <small>서명자</small></li></ol>}
          </header>
          <div className="ct-content" key={editing._view==='preview'||editing._viewOnly?'preview':'edit'}>
            {!editing._viewOnly&&editing._view!=='preview'?<>
              <section className="ct-card"><h3><Users size={17}/>대상자</h3><div className="ct-grid">
                <label>계약 유형<select value={editing.contract_type} disabled={!!editing.id} onChange={e=>{const t=ACTIVE_CONTRACT_TYPES.find(x=>x.v===e.target.value);if(t)openNewByType(t.v,t.cat as 'member'|'staff','','');}}>{ACTIVE_CONTRACT_TYPES.map(t=><option key={t.v} value={t.v}>{cleanLabel(t.l)}</option>)}</select></label>
                <label>이름·연락처 검색<input type="search" value={editing._targetSearch||''} placeholder="이름 또는 연락처" onChange={e=>setEditing({...editing,_targetSearch:e.target.value})}/></label>
                <label>대상자 선택<select value={editing._picked||editing.subject_id||''} onChange={e=>chooseTarget(e.target.value)}><option value="">검색 후 선택</option>{(editing.subject_kind==='staff'?staffList:members).filter((row:any)=>{const q=String(editing._targetSearch||'').trim().toLowerCase();return row.id===(editing._picked||editing.subject_id)||!q||`${row.name||''} ${row.phone||''}`.toLowerCase().includes(q);}).map((row:any)=><option key={row.id} value={row.id}>{row.name}{row.phone?` (${row.phone})`:''}</option>)}<option value="__manual">직접 입력</option></select></label>
                <label>대상자 이름<input required value={editing.subject_name||''} onChange={e=>setEditing({...editing,subject_name:e.target.value})}/></label>
                {field(editing.subject_kind==='staff'?'worker_phone':'phone','연락처','tel')}
                {editing.subject_kind==='staff'&&<>{staffError&&<p role="alert">직원·강사 목록을 불러오지 못했습니다. 지점과 조회 권한을 확인하거나 직접 입력해 주세요.</p>}{field('staff_role','직급·직책')}{field('birth_date','생년월일','date')}{field('address','주소')}{!editing.contract_type.startsWith('employment')&&field('hire_date','입사일','date')}</>}
              </div></section>
              {editing.contract_type==='member_unified'&&<>
                <section className="ct-card"><h3><FileText size={17}/>회원권 및 이용 기간</h3><label>회원권<select value={editing.form_data?._selected_plan_id||(editing._manualPlan?'__manual':'')} onChange={e=>choosePlan(e.target.value)}><option value="">판매 중인 상품 선택</option>{plans.map(p=><option key={p.id} value={p.id}>{p.name} · {saleSessions(p)}회 · {won(p.price)}</option>)}<option value="__manual">직접 입력</option></select></label>
                  <p className="ct-summary">{editing.form_data?.plan_name||editing.form_data?.plan||'상품 미선택'} · {editing.form_data?.sessions||0}회 · 회당 {won(editing.form_data?.per_session_amount)} · 총 {won(editing.form_data?.total_amount)}</p>
                  <details open={editing._manualPlan===true||undefined}><summary>상품·요금 수동 수정</summary><div className="ct-grid">{field('plan_name','상품명')}{field('per_session_amount','회당 단가','number')}</div></details>
                  <div className="ct-grid">{field('sessions','총 횟수','number')}<label>주당 수업 횟수<select value={editing._weeklyCustom?'custom':[1,2,3].includes(Number(editing.form_data?.sessions_per_week))?String(editing.form_data?.sessions_per_week):'custom'} onChange={e=>setEditing({...editing,_weeklyCustom:e.target.value==='custom',form_data:{...editing.form_data,sessions_per_week:e.target.value==='custom'?'':Number(e.target.value)}})}>{[1,2,3].map(x=><option key={x} value={x}>주 {x}회</option>)}<option value="custom">직접 입력</option></select></label>{(editing._weeklyCustom||![1,2,3].includes(Number(editing.form_data?.sessions_per_week)))&&field('sessions_per_week','주당 횟수 직접 입력','number')}</div>
                  <div className="ct-grid ct-dates"><label>시작일<input type="date" value={editing.start_date||''} onChange={e=>setEditing({...editing,start_date:e.target.value,form_data:{...editing.form_data,period_start:e.target.value}})}/></label><div><span>유효기간</span><output>{editing.form_data?._open_ended?'종결 시까지':editing.end_date||'—'}</output></div>{!editing.form_data?._open_ended&&<button type="button" className="ct-button" onClick={()=>setEditing({...editing,end_date:'',form_data:{...editing.form_data,_open_ended:true,period_end:''}})}>종결 시까지로 변경</button>}</div>
                </section>
                <section className="ct-card"><h3><UserCheck size={17}/>보호자 및 이용자 정보</h3><div className="ct-grid">{field('guardian','보호자')}{field('guardian_relation','관계')}{field('birth','생년월일','date')}{field('address','주소')}{field('health_note','기저질환')}{field('special_notes','특이사항')}{field('medications','복용 약')}{field('allergies','알레르기')}{field('emergency_contact','응급 연락처','tel')}{field('emergency_relation','응급연락 관계')}</div></section>
              </>}
              {editing.contract_type.startsWith('employment')&&<section className="ct-card"><h3><BriefcaseBusiness size={17}/>근로 조건</h3><div className="ct-grid">
                <label>근무 시작일<input type="date" value={editing.start_date||''} onChange={e=>setEditing({...editing,start_date:e.target.value,form_data:{...editing.form_data,hire_date:e.target.value}})}/></label>
                {editing.contract_type==='employment_fixed'&&<label>계약 종료일<input type="date" value={editing.end_date||''} onChange={e=>setEditing({...editing,end_date:e.target.value})}/></label>}
                {(editing.contract_type==='employment_daily'?[['work_days_hours','근무일·시작 및 종료 시각'],['daily_hours','일 소정근로시간'],['break_time','휴게 시작·종료'],['wage_terms','시급 또는 일급과 금액']]:[['weekday_hours','근무일별 시작·종료 및 휴게'],['saturday_hours','토요일 근무 또는 휴무'],['base_salary','월 기본급(원)'],['meal_allowance','식대(원)']]).concat([['workplace','근무장소'],['duty','업무'],['leave_terms','유급휴일·연차유급휴가'],['pay_day','지급일·임금 계산기간'],['pay_method','지급방법'],['insurance_terms','사회보험 적용'],['employer_name','사업주 상호'],['employer_ceo','대표자']]).map(([k,label])=>field(k,label))}
              </div></section>}
              <details className="ct-card"><summary>상세 설정</summary><div className="ct-grid"><label>계약서 제목<input value={editing.title||''} onChange={e=>setEditing({...editing,title:e.target.value,_customTitle:true})}/></label><label>상태<input readOnly value="초안"/></label><label>작성일<input type="date" value={editing.contract_date||''} onChange={e=>setEditing({...editing,contract_date:e.target.value})}/></label><label>내부 메모<input value={editing.note||''} onChange={e=>setEditing({...editing,note:e.target.value})}/></label></div><button type="button" className="ct-button" onClick={()=>void save()}>초안 저장</button></details>
            </>:<>
              <article className="ct-paper"><h3>{editing.title||cleanLabel(typeLabel(editing.contract_type))}</h3><dl className="ct-metadata"><div><dt>대상자</dt><dd>{editing.subject_name||'—'}</dd></div><div><dt>작성일</dt><dd>{editing.contract_date||'—'}</dd></div>{editing.contract_type==='member_unified'&&<><div><dt>상품 · 횟수</dt><dd>{editing.form_data?.plan_name||editing.form_data?.plan||'—'} · {editing.form_data?.sessions||0}회</dd></div><div><dt>총 금액</dt><dd>{won(editing.form_data?.total_amount)}</dd></div><div><dt>이용 기간</dt><dd>{editing.start_date||'—'} ~ {editing.form_data?._open_ended?'종결 시까지':editing.end_date||'—'}</dd></div></>}</dl><div className="ct-document">{editing._viewOnly?resolvedBody(editing):applyTemplateVars(editing.body||'',editing)}</div></article>
              {!editing._viewOnly&&<section className="ct-card ct-checks"><h3><ListChecks size={17}/>필수 확인 및 동의</h3>{(CONTRACT_CHECKS[editing.contract_type]||[]).map(c=><label key={c.key}><input type="checkbox" checked={editing.form_data?.[c.key]===true} onChange={e=>setEditing({...editing,signature:'',counter_signature:'',_signatureKey:null,form_data:{...editing.form_data,[c.key]:e.target.checked}})}/><span>{c.label}</span></label>)}</section>}
              <section className="ct-card" aria-label="서명"><h3><PenLine size={17}/>당사자 서명</h3><div className="ct-grid ct-signatures">{(['signature','counter_signature'] as const).map(role=><div key={`${editing.contract_type}-${role}`}><h4>{role==='signature'?(editing.subject_kind==='staff'?'근로자·서약자':'회원·법정대리인'):'센터 대표·담당자'}</h4>{editing._viewOnly?(validSignature(editing[role])?<img src={editing[role]} alt="서명"/>:editing[role]==='seal'?<CenterSeal size={65}/>:<p>미서명</p>):<InlineContractPad value={editing[role]} disabled={isSaving||!canSign(editing,false)} onChange={image=>updateSignature(role,image)}/>}</div>)}</div>{!editing._viewOnly&&!canSign(editing,false)&&<p className="ct-note">필수 확인 항목에 동의한 후 서명할 수 있습니다.</p>}</section>
            </>}
          </div>
          <footer className="ct-footer">
            {editing._viewOnly?<><button className="ct-button" onClick={()=>setEditing(null)}>닫기</button><div className="ct-actions"><button className="ct-button" onClick={handlePrint}><Download size={16}/>PDF 저장</button><button className="ct-button" onClick={handlePrint}><Printer size={16}/>인쇄</button></div></>:editing._view==='preview'?<><button className="ct-button" disabled={isSaving} onClick={backToEdit}><ChevronLeft size={17}/>수정하기</button><button className="ct-button primary" disabled={isSaving||!editing.signature||!editing.counter_signature||!canSign(editing,false)} onClick={()=>void save()}><Save size={17}/>{isSaving?'저장 중…':'서명 완료 및 저장'}</button></>:<><button className="ct-button" disabled={isSaving} onClick={()=>setEditing(null)}>취소</button><button className="ct-button primary" disabled={isSaving} onClick={()=>nextStep()} >다음: 서명 화면으로 <ArrowRight size={16}/></button></>}
          </footer>
        </section>
      </div>,document.body)}
    </main>
  );
}

function validSignature(v:unknown):v is string{return typeof v==='string'&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v);}
function cleanLabel(value:string){return value.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu,'').trim();}
function won(v:any){return `${Number(v||0).toLocaleString('ko-KR',{maximumFractionDigits:2})}원`;}
function withPeriod(ed:any,start:string,months:any){
  const n=Number(months);let end='';
  if(/^\d{4}-\d{2}-\d{2}$/.test(start||'')&&Number.isInteger(n)&&n>=1&&n<=120){const [y,m,d]=start.split('-').map(Number);const max=new Date(Date.UTC(y,m-1+n+1,0)).getUTCDate();const target=Date.UTC(y,m-1+n,Math.min(d,max));end=new Date(target-86400000).toISOString().slice(0,10);}
  return {...ed,start_date:start,end_date:end,form_data:{...ed.form_data,period_start:start,period_end:end,valid_months:months}};
}
function InlineContractPad({value,disabled,onChange}:{value:string;disabled:boolean;onChange:(image:string)=>void}){
  const canvas=useRef<HTMLCanvasElement>(null),active=useRef<number|null>(null),drawn=useRef(false);
  useEffect(()=>{if(!value)canvas.current?.getContext("2d")?.clearRect(0,0,1000,350);},[value]);
  function point(e:React.PointerEvent<HTMLCanvasElement>){const r=e.currentTarget.getBoundingClientRect();return [(e.clientX-r.left)*e.currentTarget.width/r.width,(e.clientY-r.top)*e.currentTarget.height/r.height] as const;}
  return <div className="ct-pad"><div className="ct-pad-surface"><canvas ref={canvas} width={1000} height={350} aria-label="서명 입력 영역" onPointerDown={e=>{const c=e.currentTarget.getContext('2d');if(!c||disabled||active.current!==null||e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);active.current=e.pointerId;drawn.current=false;c.strokeStyle='#0f172a';c.lineWidth=4;c.lineCap='round';c.lineJoin='round';c.beginPath();c.moveTo(...point(e));}} onPointerMove={e=>{if(active.current!==e.pointerId)return;const c=e.currentTarget.getContext('2d');if(c){c.lineTo(...point(e));c.stroke();drawn.current=true;}}} onPointerUp={e=>{if(active.current!==e.pointerId)return;active.current=null;if(drawn.current)onChange(e.currentTarget.toDataURL('image/png'));}} onPointerCancel={()=>{active.current=null;canvas.current?.getContext('2d')?.clearRect(0,0,1000,350);}}/></div><button type="button" className="ct-button" disabled={!value||disabled} onClick={()=>{canvas.current?.getContext("2d")?.clearRect(0,0,1000,350);onChange('');}}><RotateCcw size={15}/>다시 그리기</button></div>;
}
function KPI({label,val,icon:Icon,highlight=false}:any){return <div className="ct-card ct-kpi"><Icon size={19}/><div><small>{label}</small><strong className={highlight?'ct-accent':undefined}>{val}</strong></div></div>;}
