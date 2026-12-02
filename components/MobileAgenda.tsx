"use client";
import {CompletedSlotBadge,calendarSlotClass} from './CalendarSlotStatus';
import {useSlotJournalBadges} from "@/lib/useSlotJournalBadges";
import SlotJournalActions from "./SlotJournalActions";
import Link from "next/link";
import {normalizeClockTime} from "@/lib/calendarPayments";
export default function MobileAgenda({date,onDate,slots,members,staff,onEdit,onStatus,onAdd,onRevenue,revenue,onJournalSaved}:any) {
 const names=new Map((members||[]).map((m:any)=>[m.id,m.name]));const teachers=new Map((staff||[]).map((s:any)=>[s.id,s.name]));
 const labels:Record<string,string>={scheduled:"예정",reserved:"예정",done:"출석 완료",present:"출석",completed:"완료",noshow:"결석",cancel:"당일취소",personal:"개인사정",sick:"병결"};
 const sorted=[...(slots||[])].sort((a,b)=>String(a.time_slot||"").localeCompare(String(b.time_slot||"")));
 const journalBadges=useSlotJournalBadges(sorted);
 const move=(delta:number)=>{const d=new Date(date+"T12:00:00");d.setDate(d.getDate()+delta);onDate(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`);};
 return <section className="space-y-3 rounded-2xl border border-sky-100 bg-white p-3" aria-label="날짜별 수업 목록">
  <div className="flex items-center gap-2"><button aria-label="이전 날짜" className="rounded-lg border px-3 py-2" onClick={()=>move(-1)}>‹</button><input aria-label="목록 날짜" type="date" className="min-w-0 flex-1 rounded-lg border p-2 text-sm font-bold" value={date} onChange={e=>e.target.value&&onDate(e.target.value)} /><button aria-label="다음 날짜" className="rounded-lg border px-3 py-2" onClick={()=>move(1)}>›</button><span className="rounded-full bg-sky-100 px-3 py-2 text-xs font-bold">{sorted.length}건</span></div>
  <button onClick={onRevenue} className="flex w-full justify-between rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"><span>이날 결제 매출 · 상세 보기</span><b>{Number(revenue||0).toLocaleString()}원</b></button>
  {sorted.map((slot:any)=>{const state=labels[slot.status]||slot.status||"예정";const name=names.get(slot.member_id)||slot.member_name||slot.lesson_name||"회원 미지정";const time=normalizeClockTime(String(slot.time_slot||"").slice(0,5))||"시간 미정";return <article key={slot.id} className={calendarSlotClass(slot)+" flex gap-3 rounded-2xl border border-slate-200 p-3 shadow-sm"}><CompletedSlotBadge slot={slot}/><div className="w-16 shrink-0 border-r-4 border-cyan-500 pr-2"><span className="text-[10px] text-slate-500">시작</span><b className="block text-lg">{time}</b></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="text-base">{String(name)}</b><span className={"rounded px-2 py-1 text-[11px] "+(["done","present","completed"].includes(slot.status)?"bg-emerald-50 text-emerald-800":"bg-slate-100 text-slate-700")}>{state}</span></div><p className="mt-1 truncate text-xs text-slate-600">{slot.lesson_name||"수업"} · {String(teachers.get(slot.staff_id)||"강사 미지정")}</p><div className="mt-3 flex flex-wrap gap-2"><button className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white" onClick={()=>onEdit(slot)}>수업 정보·수정</button>{slot.member_id&&<Link className="rounded-lg border px-3 py-2 text-xs" href={`/members/${slot.member_id}`}>회원·기록</Link>}{slot.member_id&&!['done','present','completed'].includes(slot.status)&&<button className="rounded-lg border border-emerald-200 px-3 py-2 text-xs text-emerald-800" onClick={()=>onStatus(slot,'done')}>출석 처리</button>}</div><SlotJournalActions slot={slot} name={String(name)} date={date} done={journalBadges.has(slot.id)} onSaved={onJournalSaved}/></div></article>;})}
  {sorted.length===0&&<p className="py-12 text-center text-sm text-slate-500">선택한 날짜의 수업이 없습니다.</p>}
  <button type="button" onClick={onAdd} className="w-full rounded-xl border border-dashed border-sky-400 p-3 font-semibold text-sky-800">＋ 새 일정 등록</button>
 </section>;
}
