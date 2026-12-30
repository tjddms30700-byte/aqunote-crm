"use client";
import {useEffect,useMemo,useRef,useState} from 'react';
import Link from 'next/link';
import {BarChart,Bar,CartesianGrid,XAxis,YAxis,Tooltip,ResponsiveContainer} from 'recharts';
import {BarChart3,TrendingUp,Users,Wallet,Calendar,RefreshCw,ArrowUpRight,ArrowDownRight} from 'lucide-react';
import DirectorOnly from '@/components/DirectorOnly';
import HomeButton from '@/components/HomeButton';
import {supabase} from '@/lib/supabase';
import {getActiveBranchId,useBranchWatch} from '@/lib/branchContext';
import {koreanToday,readBillingPages,revenueRows,revenueSummary,revenueSeries,renewalRows} from '@/lib/billingReadModels';
const won=(v:number)=>'₩'+Number(v||0).toLocaleString('ko-KR');
export default function RevenuePage(){return <DirectorOnly><RevenueDashboard/></DirectorOnly>;}
function RevenueDashboard(){
 const [data,setData]=useState<{payments:any[];slots:any[];members:any[];memberships:any[]}>({payments:[],slots:[],members:[],memberships:[]});
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[period,setPeriod]=useState<'month'|'week'>('month'),[today,setToday]=useState(koreanToday);const version=useRef(0);
 async function load(){const token=++version.current;setLoading(true);setError('');setData({payments:[],slots:[],members:[],memberships:[]});try{
  const selected=getActiveBranchId();const branch=selected&&selected!=='ALL'?selected:null;
  const scope=(q:any,legacy=false)=>!branch?q:legacy?q.or(`branch_id.eq.${branch},branch_id.is.null`):q.eq('branch_id',branch);
  const [payments,slots,members,memberships]=await Promise.all([
   readBillingPages((from,to)=>scope(supabase.from('payments').select('*'),true).order('id').range(from,to)),
   readBillingPages((from,to)=>scope(supabase.from('schedule_slots').select('*').eq('event_type','revenue'),true).order('id').range(from,to)),
   readBillingPages((from,to)=>scope(supabase.from('members').select('*')).order('id').range(from,to)),
   readBillingPages((from,to)=>supabase.from('memberships').select('*').order('id').range(from,to))]);
  if(token!==version.current)return;const ids=new Set(members.map(m=>m.id));
  setData({payments:payments.filter(p=>!branch||p.branch_id===branch||!p.branch_id&&ids.has(p.member_id)),slots:slots.filter(s=>!branch||s.branch_id===branch||!s.branch_id&&ids.has(s.member_id)),members,memberships:memberships.filter(m=>!branch||ids.has(m.member_id))});
 }catch(e:any){if(token===version.current)setError('매출 조회 실패: '+(e.message||String(e)));}finally{if(token===version.current)setLoading(false);}}
 useEffect(()=>{void load();const timer=setInterval(()=>setToday(koreanToday()),60000);const refresh=()=>void load();window.addEventListener('aqunote-payments-changed',refresh);return()=>{version.current++;clearInterval(timer);window.removeEventListener('aqunote-payments-changed',refresh);};},[]);
 useBranchWatch(()=>void load());
 const rows=useMemo(()=>revenueRows(data.payments,data.slots,data.memberships,today),[data,today]);
 const summary=useMemo(()=>revenueSummary(rows,today),[rows,today]);const series=useMemo(()=>revenueSeries(rows,period,today),[rows,period,today]);
 const renewal=useMemo(()=>renewalRows(data.memberships,data.members,today).filter(m=>m._isExpiringSoon||m._isRemainingLow).sort((a,b)=>(a._daysToExpire??9999)-(b._daysToExpire??9999)),[data,today]);
 const ranking=useMemo(()=>{const map=new Map<string,{id:string;name:string;amount:number;count:number;last:string}>();for(const r of rows){if(!r.member_id)continue;const old=map.get(r.member_id)||{id:r.member_id,name:data.members.find(m=>m.id===r.member_id)?.name||'회원 정보 확인 필요',amount:0,count:0,last:r.date};old.amount+=r.amount;old.count++;if(r.date>old.last)old.last=r.date;map.set(r.member_id,old);}return [...map.values()].sort((a,b)=>b.amount-a.amount);},[rows,data.members]);
 const previousLabel=`${Number(summary.previousMonth.slice(5))}월 동기`;
 return <main className="ca-revenue mx-auto min-h-screen max-w-7xl px-3 py-6 text-slate-800 md:px-6 md:py-10" style={{lineHeight:1.65}}>
  <header className="mb-6 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><HomeButton/><div><h1 className="flex items-center gap-2 text-xl font-bold md:text-2xl"><BarChart3 className="h-6 w-6 text-[#0284C7]"/>매출 통계</h1><p className="text-xs text-slate-500">실제 결제일 기준 · 할인·환불·미수금 제외 · 한국 날짜 {today}</p></div></div><button onClick={()=>void load()} className="flex min-h-11 items-center gap-2 ca-admin-control px-4 text-sm"><RefreshCw className="h-4 w-4"/>새로고침</button></header>
  {error?<section role="alert" className="rounded-2xl bg-rose-50 p-5 text-rose-700">{error}<p className="mt-2 text-sm">불완전한 금액을 통계로 표시하지 않았어요. 지점·권한·연결 상태를 확인한 뒤 다시 조회해주세요.</p></section>:loading?<p role="status" className="rounded-2xl bg-white p-8 text-center text-slate-400">매출 데이터를 확인하고 있어요…</p>:<>
   <section aria-label="매출 핵심 지표" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
    <KPI title="누적 매출" value={won(summary.total)} sub="현재 지점의 유효 수납 합계" icon={Wallet}/>
    <KPI title="이번 달 매출" value={won(summary.current)} sub={`1일 ~ ${Number(today.slice(8))}일 누적`} icon={Calendar}/>
    <KPI title="전월 동기 대비" value={summary.growth===null?'비교 기준 없음':`${summary.growth>=0?'+':''}${summary.growth.toFixed(1)}%`} sub={`${previousLabel} (${summary.previousMonth}-01 ~ ${summary.previousCutoff}) ${won(summary.previous)}`} icon={TrendingUp}/>
    <KPI title="유효 결제 회원 수" value={`${summary.members}명`} sub="누적 유효 수납 회원 · 중복 제외" icon={Users}/>
   </section>
   <section className="mb-5 min-w-0 ca-admin-panel p-4 md:p-5" aria-label="매출 추이 차트">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">{period==='month'?'월별':'주별'} 매출 추이</h2><div className="mt-2"><Growth value={summary.growth} label={previousLabel}/></div></div><div role="group" aria-label="집계 단위" className="flex rounded-full bg-slate-50 p-1">{(['month','week'] as const).map(v=><button key={v} aria-pressed={period===v} onClick={()=>setPeriod(v)} className={`min-h-10 rounded-full px-4 text-sm ${period===v?'bg-[#0284C7] text-white':'text-slate-500'}`}>{v==='month'?'월별':'주별'}</button>)}</div></div>
    <div className="h-[290px] min-w-0 w-full md:h-[320px]" data-testid="revenue-bar-chart"><ResponsiveContainer width="100%" height="100%" minWidth={0}><BarChart data={series} margin={{top:12,right:4,left:0,bottom:4}} accessibilityLayer><CartesianGrid stroke="#E2E8F0" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{fill:'#64748B',fontSize:11}} minTickGap={16}/><YAxis axisLine={false} tickLine={false} tick={{fill:'#64748B',fontSize:10}} width={58} tickFormatter={(v:number)=>Math.abs(v)>=10000?`${(v/10000).toLocaleString()}만`:v.toLocaleString()}/><Tooltip cursor={{fill:'#F0F9FF'}} contentStyle={{border:'none',borderRadius:16,boxShadow:'0 4px 20px rgba(0,0,0,.08)',fontSize:12}} formatter={(value:any)=>[won(Number(value)),'실제 수납 매출']}/><Bar name="실제 수납 매출" dataKey="amount" fill="#0284C7" radius={[6,6,0,0]} maxBarSize={36} isAnimationActive={false}/></BarChart></ResponsiveContainer></div>
    <p className="mt-3 text-xs leading-relaxed text-slate-400">최근 12{period==='month'?'개월':'주'} · 매출이 없는 구간은 0원으로 표시해요. 이번 달/주는 진행 중이며, 성장률은 전월 전체가 아닌 같은 일자까지 비교해요.</p>
    <details className="mt-3 text-xs text-slate-500"><summary className="cursor-pointer">차트 수치 확인</summary><table aria-label="매출 차트 원본 수치" className="mt-2 w-full"><tbody>{series.map(v=><tr key={v.key}><th className="py-1 text-left font-normal">{v.key}</th><td className="text-right">{won(v.amount)}</td></tr>)}</tbody></table></details>
   </section>
   <section className="mb-5 ca-admin-panel p-4 md:p-5"><h2 className="mb-4 font-bold">회원별 결제 현황 <span className="text-xs font-normal text-slate-400">상위 30명 · 전체 {ranking.length}명</span></h2>{!ranking.length?<p className="py-5 text-center text-sm text-slate-400">유효한 결제 기록이 없어요.</p>:<div className="overflow-x-auto"><table aria-label="회원별 결제 현황" className="w-full text-sm"><thead className="text-xs text-slate-400"><tr><th className="pb-3 text-left">회원</th><th className="pb-3 text-right">누적 매출</th><th className="hidden pb-3 text-right sm:table-cell">건수</th><th className="hidden pb-3 text-right sm:table-cell">최근 결제일</th></tr></thead><tbody>{ranking.slice(0,30).map(m=><tr key={m.id} className="hover:bg-slate-50"><td className="py-3"><Link href={`/members/${m.id}`} className="font-medium text-[#0284C7]">{m.name}</Link></td><td className="py-3 text-right font-semibold tabular-nums">{won(m.amount)}</td><td className="hidden py-3 text-right text-slate-500 sm:table-cell">{m.count}</td><td className="hidden py-3 text-right text-slate-400 sm:table-cell">{m.last}</td></tr>)}</tbody></table></div>}</section>
   <section className="ca-admin-panel p-4 md:p-5"><div className="mb-4 flex items-center justify-between gap-3"><h2 className="font-bold">갱신 확인이 필요한 정규 회원권 <span className="text-xs font-normal text-slate-400">{renewal.length}건</span></h2><Link href="/renewals" className="flex items-center gap-1 text-xs text-[#0284C7]">갱신 관리<ArrowUpRight className="h-4 w-4"/></Link></div><p className="mb-3 text-xs text-slate-400">활동 회원 · 유효한 정규권 · 잔여 1~3회 또는 오늘부터 D-7 이내만 표시해요.</p>{!renewal.length?<p className="py-5 text-center text-sm text-slate-400">현재 확인이 필요한 회원권이 없어요.</p>:<div className="space-y-3">{renewal.slice(0,30).map(t=><div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-sm"><Link href={`/members/${t.member_id}`} className="font-semibold">{t._member.name}<span className="ml-2 text-xs font-normal text-slate-500">{t.plan_name}</span></Link><div className="flex gap-2 text-xs"><span className="rounded-full bg-sky-100 px-2 py-1 text-sky-700">잔여 {t._remaining}회</span>{t._isExpiringSoon&&<span className="rounded-full bg-amber-50 px-2 py-1 text-amber-700">D-{t._daysToExpire}</span>}</div></div>)}</div>}</section>
   <p className="mt-5 text-xs leading-relaxed text-slate-400">집계 기준: 결제 원금 − 할인 − 환불 − 미수금. 취소·전액환불·삭제·미래 결제는 제외하며, 결제 ID로 연결된 시간표 매출은 중복 합산하지 않아요. 회원 상태가 바뀌어도 과거의 유효 매출은 보존해요.</p>
  </>}
 </main>;
}
function KPI({title,value,sub,icon:Icon}:any){return <article aria-label={title} className="min-w-0 ca-admin-panel p-4 md:p-5"><div className="mb-3 flex items-center justify-between gap-2 text-xs text-slate-500"><h2>{title}</h2><Icon className="h-4 w-4 shrink-0 text-sky-500"/></div><p className="break-words text-lg font-bold tracking-tight text-slate-800 md:text-2xl">{value}</p><p className="mt-2 break-words text-[11px] leading-relaxed text-slate-400">{sub}</p></article>;}
function Growth({value,label}:{value:number|null;label:string}){if(value===null)return <span className="rounded-full bg-slate-50 px-3 py-1 text-xs text-slate-500">{label} 비교 기준 없음</span>;const Icon=value<0?ArrowDownRight:ArrowUpRight;return <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${value>0?'bg-emerald-50 text-emerald-700':value<0?'bg-rose-50 text-rose-700':'bg-slate-50 text-slate-500'}`}><Icon className="h-3 w-3"/>{label} 대비 {value>=0?'+':''}{value.toFixed(1)}%</span>;}
