"use client";
import {useRef,useState} from 'react';
import {mobileRpc,MOBILE_CHANGED} from '@/lib/mobileWork';
export default function CommuteCard({data,onChange}:{data:any;onChange:()=>void}){
 const [row,setRow]=useState<any>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');const lock=useRef(false);
 const q=row||data?.commute,action=q?'out':'in';
 async function clock(){if(lock.current||q?.clock_out)return;if(action==='out'&&!window.confirm('지금 퇴근 시각을 기록할까요?'))return;lock.current=true;setBusy(true);setError('');try{const r=await mobileRpc('mobile_clock_tap_3949',{p_action:action});if(!r?.ok||!r.row)throw new Error('출퇴근 저장 결과를 확인하지 못했습니다.');setRow(r.row);onChange();window.dispatchEvent(new Event(MOBILE_CHANGED));}catch(e:any){setError(e.message);}finally{lock.current=false;setBusy(false);}}
 const time=(s:string)=>new Intl.DateTimeFormat('ko-KR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Seoul'}).format(new Date(s));
 return <section aria-label="원터치 출퇴근" className="sticky top-0 z-20 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><h2 className="font-bold">오늘의 출퇴근</h2><p role="status" className="my-2 text-sm">{q?`${time(q.clock_in)} 출근 완료${q.clock_out?` · ${time(q.clock_out)} 퇴근 완료`:''}`:'출근 기록 전'}</p><button type="button" disabled={busy||!!q?.clock_out} onClick={()=>void clock()} className={'min-h-12 w-full rounded-xl p-3 font-bold text-white disabled:bg-slate-400 '+(q?'bg-rose-700':'bg-emerald-700')}>{busy?'기록 중…':q?.clock_out?'오늘 출퇴근 완료':q?'🔴 퇴근하기':'🟢 출근하기'}</button>{error&&<p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}</section>;
}
