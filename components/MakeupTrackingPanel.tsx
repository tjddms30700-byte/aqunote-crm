"use client";
// ═══════════════════════════════════════════════════════════════
//  v3.36.0 보강 트래킹 & 자동 차감 시스템 UI 컴포넌트
// - 결석 유형/고지시간 필수 입력
// - 만료일 = 결석일 + 30일 자동 계산
// - 4단계 상태 트래킹 (대기/예약완료/완료/소멸)
// ═══════════════════════════════════════════════════════════════

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { AlertTriangle, CheckCircle2, ChevronDown, Plus, XCircle, Trash2 } from "lucide-react";

type MakeupRecord = {
  id: string;
  member_id: string;
  absence_date: string;
  absence_type: string;
  notification_time: string;
  is_eligible: boolean;
  ineligible_reason: string | null;
  makeup_deadline: string;
  makeup_scheduled_date: string | null;
  makeup_completed_at: string | null;
  status: string;
};

const STATUS_META: Record<string,[string,string]> = {pending:['보강 대기','wait'],reserved:['예약 완료','good'],completed:['보강 완료','good'],expired:['소멸(기한 초과)','danger'],waived:['보강 불가','neutral']};
const dayKst=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dueIn=(deadline:string,today:string)=>Math.round((Date.parse(deadline+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000);
export default function MakeupTrackingPanel({ memberId, memberName, onRecords }: { memberId: string; memberName: string; onRecords?:(rows:MakeupRecord[])=>void }) {
  const [records, setRecords] = useState<MakeupRecord[]>([]);
  const [loadError,setLoadError]=useState(false);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState({
    absence_date: dayKst(),
    absence_type: "sick" as "sick" | "personal",
    notification_time: "before_10am" as "before_10am" | "after_10am",
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => { load(); }, [memberId]);

  async function load() {
    setLoading(true);
    const { data, error } = await supabase.from("makeup_history")
      .select("*")
      .eq("member_id", memberId)
      .is("deleted_at", null)
      .order("absence_date", { ascending: false });
    if (error) console.warn("[v3.36.0] makeup_history 조회 실패:", error.message);
    setLoadError(Boolean(error));
    setRecords(data || []);
    onRecords?.(data || []);
    setLoading(false);
    console.log(`[v3.36.0] 보강 이력 로드: ${(data || []).length}건`);
  }

  const today=dayKst();
  const rows=records.map(r=>{const deadline=String(r.makeup_deadline||'').slice(0,10);return {...r,deadline, effective:['pending','reserved'].includes(r.status)&&deadline&&deadline<today?'expired':r.status};});
  const current=rows.filter(r=>r.deadline>=today&&['pending','reserved'].includes(r.effective));
  const past=rows.filter(r=>!current.includes(r));
  async function addAbsenceRecord() {
    setSaving(true);
    try {
      // 보강 자격 판정
      const isEligible = !(addForm.absence_type === "sick" && addForm.notification_time === "after_10am");
      const ineligibleReason = isEligible ? null : "병결 - 오전 10시 이후 통보로 보강 불가";

      // 만료일 = 결석일 + 30일
      if (!addForm.absence_date) { alert("결석일을 선택해주세요."); return; }
      const absenceDate = new Date(addForm.absence_date + "T00:00:00Z");
      const deadline = new Date(absenceDate.getTime() + 30 * 86400000).toISOString().slice(0, 10);

      const orgId = (await supabase.from("organizations").select("id").limit(1).single()).data?.id;
      const { error } = await supabase.from("makeup_history").insert({
        org_id: orgId,
        member_id: memberId,
        absence_date: addForm.absence_date,
        absence_type: addForm.absence_type,
        notification_time: addForm.notification_time,
        is_eligible: isEligible,
        ineligible_reason: ineligibleReason,
        makeup_deadline: deadline,
        status: isEligible ? "pending" : "waived",
      });
      if (error) { alert("저장 실패: " + error.message); return; }
      alert(`✅ 결석 등록 완료\n\n${isEligible ? ` 보강 만료일: ${deadline}` : `❌ 보강 불가: ${ineligibleReason}`}`);
      setShowAddModal(false);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function markCompleted(id: string) {
    if (!confirm("이 보강을 완료 처리하시겠습니까?")) return;
    const { error } = await supabase.from("makeup_history")
      .update({ status: "completed", makeup_completed_at: new Date().toISOString() })
      .eq("id", id);
    if (error) { alert("실패: " + error.message); return; }
    await load();
  }

  async function forceExpire(id: string) {
    if (!confirm("이 보강을 기한 만료 소멸(차감) 처리하시겠습니까?\n\n주의: 회원권에서 -1회 차감됩니다.")) return;
    await supabase.from("makeup_history")
      .update({ status: "expired" })
      .eq("id", id);
    await load();
  }

  async function deleteRecord(id: string) {
    if (!confirm("이 결석 이력을 삭제하시겠습니까?")) return;
    await supabase.from("makeup_history")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    await load();
  }

  if (loading) return <p className="ca-muted">보강 기록을 불러오는 중입니다.</p>;
  const item=(r:typeof rows[number])=>{const [label,tone]=STATUS_META[r.effective]||['확인 필요','neutral'];const d=dueIn(r.deadline,today);return <div className="ca-makeup-row" key={r.id}><div><strong>{r.absence_type==='sick'?'병결':'개인사정'} · {r.absence_date}</strong><p className="ca-muted">기한 {r.deadline||'미기록'}{r.effective==='pending'&&d>=0?` · ${d===0?'오늘까지':`D-${d}`}`:''}{r.makeup_scheduled_date?` · 예약 ${r.makeup_scheduled_date}`:''}</p>{r.ineligible_reason&&<p className="ca-muted">{r.ineligible_reason}</p>}</div><div className="ca-actions"><span className={`ca-badge ${tone}`}>{label}</span>{r.effective==='reserved'&&<button className="ca-icon ca-no-print" aria-label="보강 완료 처리" onClick={()=>markCompleted(r.id)}><CheckCircle2 size={16}/></button>}{current.includes(r)&&<button className="ca-icon ca-no-print" aria-label="보강 소멸 처리" onClick={()=>forceExpire(r.id)}><XCircle size={16}/></button>}<button className="ca-icon ca-no-print" aria-label="결석 기록 삭제" onClick={()=>deleteRecord(r.id)}><Trash2 size={16}/></button></div></div>};
  return (
    <div className="ca-card ca-makeup">
      <div className="ca-between"><strong>대기 {current.filter(r=>r.effective==='pending').length}건{current.some(r=>r.effective==='reserved')?` · 예약 ${current.filter(r=>r.effective==='reserved').length}건`:''}</strong><button className="ca-button ca-no-print" onClick={()=>setShowAddModal(true)}><Plus size={14}/>결석 등록</button></div>
      {loadError?<p className="ca-muted" role="alert">보강 이력을 불러오지 못했습니다.</p>:current.length?current.map(item):<p className="ca-muted">현재 유효한 보강이 없습니다.</p>}
      {past.length>0&&<details className="ca-disclosure"><summary>지난 보강 이력 {past.length}건 보기 <ChevronDown size={16}/></summary><div className="ca-disclosure-content">{past.map(item)}</div></details>}
      {/* 결석 등록 모달 */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowAddModal(false)}>
          <div className="ca-card ca-modal max-w-md w-[92%]" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-rose-500" /> 결석 등록
            </h3>

            {/* 결석일 */}
            <div className="mb-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1"> 결석일 (필수)</label>
              <input type="date"
                value={addForm.absence_date}
                onChange={e => setAddForm({ ...addForm, absence_date: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>

            {/* 결석 유형 */}
            <div className="mb-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1"> 결석 유형 (필수)</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setAddForm({ ...addForm, absence_type: "sick" })}
                  className={`py-2 rounded-lg border-2 text-sm font-semibold transition ${addForm.absence_type === "sick" ? "bg-sky-50 border-red-500 text-red-800" : "bg-white border-slate-200 text-slate-600"}`}>
                   병결
                </button>
                <button
                  onClick={() => setAddForm({ ...addForm, absence_type: "personal" })}
                  className={`py-2 rounded-lg border-2 text-sm font-semibold transition ${addForm.absence_type === "personal" ? "bg-sky-50 border-purple-500 text-purple-800" : "bg-white border-slate-200 text-slate-600"}`}>
                   개인사정
                </button>
              </div>
            </div>

            {/* 고지 시간 */}
            <div className="mb-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ⏰ 고지 시간 (필수)
                {addForm.absence_type === "personal" && <span className="text-slate-500 font-normal"> - 개인사정은 최소 1일 전 고지</span>}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setAddForm({ ...addForm, notification_time: "before_10am" })}
                  className={`py-2 rounded-lg border-2 text-xs font-semibold transition ${addForm.notification_time === "before_10am" ? "bg-sky-50 border-emerald-500 text-emerald-800" : "bg-white border-slate-200 text-slate-600"}`}>
                  ⏰ 오전 10시 이전
                </button>
                <button
                  onClick={() => setAddForm({ ...addForm, notification_time: "after_10am" })}
                  className={`py-2 rounded-lg border-2 text-xs font-semibold transition ${addForm.notification_time === "after_10am" ? "bg-sky-50 border-red-500 text-red-800" : "bg-white border-slate-200 text-slate-600"}`}>
                  ⚠ 오전 10시 이후
                </button>
              </div>
              {addForm.absence_type === "sick" && addForm.notification_time === "after_10am" && (
                <p className="mt-2 text-[11px] text-red-700 bg-sky-50 p-2 rounded border border-red-200">
                   병결 오전 10시 이후 통보는 <b>보강 불가</b> 자동 처리됩니다 (약관 제5조 2항).
                </p>
              )}
            </div>

            {/* 자동 계산 미리보기 */}
            <div className="mb-4 p-3 bg-slate-50 rounded-lg border border-slate-200">
              <div className="text-xs text-slate-600"> <b>보강 만료일 자동 계산</b>: {addForm.absence_date} + 30일</div>
              <div className="text-sm font-bold text-slate-800 mt-1">
                {addForm.absence_date ? new Date(Date.parse(addForm.absence_date+"T00:00:00Z")+30*86400000).toISOString().slice(0,10) : "결석일을 선택해 주세요."}
              </div>
            </div>

            {/* 액션 */}
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowAddModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm">
                취소
              </button>
              <button onClick={addAbsenceRecord} disabled={saving}
                className="px-4 py-2 aqu-primary text-white rounded-lg text-sm font-semibold disabled:opacity-50">
                {saving ? "저장 중..." : "결석 등록"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 안내 문구 */}
      <div className="mt-2 p-3 bg-blue-50 rounded-lg text-[11px] text-blue-800 border border-blue-200">
         <b>약관 제5조</b>: 개인사정 결석은 1일 전 사전 고지, 병결은 당일 오전 10시 이전 통보 건에 한해 보강이 가능합니다.
        보강은 결석일 + 30일 이내에 완료해야 하며, 기한 초과 시 자동 소멸(차감)됩니다.
        보강 예약 슬롯은 재변경이 불가능하며, 당일 결석 시 즉시 차감 처리됩니다.
      </div>
    </div>
  );
}
