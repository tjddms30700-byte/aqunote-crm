'use client';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Check,RefreshCw,RotateCcw,Trash2,X} from 'lucide-react';
import OfficeCareActions from './OfficeCareActions';
import {supabase} from '@/lib/supabase';
import {saveActualAttendance} from '@/lib/actualMembershipUsage';
import {loadMemberMemberships} from '@/lib/memberMembershipQuery';
import {signatureMembershipDecision} from '@/lib/signatureMembership';
import {displayRemaining,membershipBalance} from '@/lib/membershipBalance';
import {totalOf} from '@/lib/membershipFifo';

const choices=[['present','출석'],['absent','노쇼'],['sick','병결'],['personal','개인사정'],['carryover','이월'],['cancel','취소']] as const;
type Status=typeof choices[number][0];
const signers=[['parent','학부모'],['self','본인'],['staff','직원']] as const;
type Signer=typeof signers[number][0];
function normalizeStatus(value:string):Status {
 const mapped=({done:'present',completed:'present',noshow:'absent',carried_over:'carryover',cancelled:'cancel'} as Record<string,string>)[value]||value;
 return choices.some(([v])=>v===mapped)?mapped as Status:'present';
}
export default function SignatureAttendanceModal({slot,member,date,onClose,onSaved,existingAttendance}:{slot:any;member:any;date:string;onClose:()=>void;onSaved:()=>void|Promise<void>;existingAttendance?:any}) {
 const canvas=useRef<HTMLCanvasElement>(null), dialog=useRef<HTMLDivElement>(null), pointer=useRef<number|null>(null), busy=useRef(false);
 const [mounted,setMounted]=useState(false),[saving,setSaving]=useState(false),[ink,setInk]=useState(false),[status,setStatus]=useState<Status>(()=>normalizeStatus(existingAttendance?.status||slot?.status||''));
 const [signer,setSigner]=useState<Signer>(existingAttendance?.signer_role|| (member?.member_type==='child'?'parent':'self'));
 const [previous,setPrevious]=useState<any>(existingAttendance||null),[reload,setReload]=useState(0),[balance,setBalance]=useState<{rows:any[];current:any;loading:boolean;error:boolean}>({rows:[],current:null,loading:true,error:false});
 const [error,setError]=useState('');
 const close=()=>{if(!busy.current)onClose();};
 useEffect(()=>{setMounted(true);},[]);
 useEffect(()=>{
  if(!mounted)return;
  const opener=document.activeElement as HTMLElement|null; const body=document.body.style, prior=body.overflow;body.overflow='hidden';dialog.current?.focus({preventScroll:true});
  const ctx=canvas.current?.getContext('2d');if(ctx){ctx.fillStyle='#fff';ctx.fillRect(0,0,1000,540);}
  return()=>{body.overflow=prior;opener?.focus({preventScroll:true});};
 },[mounted]);
 useEffect(()=>{
  if(existingAttendance!==undefined||!slot?.id||!member?.id)return;
  let alive=true;
  void (async()=>{const {data}=await supabase.from('attendance').select('*').eq('slot_id',slot.id).eq('member_id',member.id).is('deleted_at',null).limit(2);if(alive&&data?.length===1){setPrevious(data[0]);setStatus(normalizeStatus(data[0].status));if(signers.some(([v])=>v===data[0].signer_role))setSigner(data[0].signer_role);}})();
  return()=>{alive=false;};
 },[slot?.id,member?.id,existingAttendance]);
 useEffect(()=>{
  if(!member?.id)return;
  let alive=true; const read=async()=>{setBalance(b=>({...b,loading:true,error:false}));try{const rows=await loadMemberMemberships(member.id);if(!alive)return;const current=signatureMembershipDecision({...slot,member_id:member.id,event_date:date},rows,previous).activeMs||null;setBalance({rows,current,loading:false,error:false});}catch{if(alive)setBalance({rows:[],current:null,loading:false,error:true});}};
  void read(); return()=>{alive=false;};
 },[member?.id,date,slot?.id,slot?.membership_id,slot?.lesson_name,previous,reload]);
 function point(e:React.PointerEvent<HTMLCanvasElement>){const box=e.currentTarget.getBoundingClientRect();return [(e.clientX-box.left)*e.currentTarget.width/box.width,(e.clientY-box.top)*e.currentTarget.height/box.height] as const;}
 function start(e:React.PointerEvent<HTMLCanvasElement>){if(busy.current||pointer.current!==null||e.button!==0)return;const ctx=e.currentTarget.getContext('2d');if(!ctx)return;e.preventDefault();pointer.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);ctx.strokeStyle='#0F172A';ctx.lineWidth=4;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();ctx.moveTo(...point(e));}
 function move(e:React.PointerEvent<HTMLCanvasElement>){if(pointer.current!==e.pointerId)return;const ctx=e.currentTarget.getContext('2d');if(ctx){ctx.lineTo(...point(e));ctx.stroke();setInk(true);}}
 function end(e:React.PointerEvent<HTMLCanvasElement>){if(pointer.current===e.pointerId)pointer.current=null;}
 function reset(){if(busy.current||!canvas.current)return;const ctx=canvas.current.getContext('2d');if(ctx){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.current.width,canvas.current.height);}pointer.current=null;setInk(false);}
 async function save(remove=false){
  if(busy.current||!member?.id||!date||(!remove&&(!ink||!canvas.current)))return;
  if(remove&&!window.confirm('기존 서명을 취소하고 이 수업을 예약 상태로 되돌릴까요?'))return;
  busy.current=true;setSaving(true);setError('');
  try{
   const extra=remove?undefined:{signature:canvas.current!.toDataURL('image/png'),signer_role:signer,signed_at:new Date().toISOString()};
   const result=await saveActualAttendance({memberId:member.id,date,status:remove?null:status,slot,existing:previous,slotStatus:remove?'scheduled':undefined,signatureOnly:!remove,respectSignatureStatus:!remove,allowAutoUnique:true,deferInvalidMembership:true,extra});
   if(result.warning)window.alert(result.warning);
   await onSaved();
  }catch(e:any){setError(e?.message||'저장하지 못했습니다. 다시 시도해주세요.');}
  finally{busy.current=false;setSaving(false);}
 }
 if(!mounted)return null;
 const totals=membershipBalance(balance.rows,balance.current,member?.id);
 const count=balance.loading?'잔여 조회 중':balance.error?'잔여 조회 실패':`총 잔여 ${totals.totalRemaining}회${balance.current?` (현재권 ${displayRemaining(balance.current)}/${totalOf(balance.current)}회)`:''}`;
 const valid=Boolean(member?.id&&date);
 return createPortal(<div className="as-overlay" onClick={e=>{if(e.target===e.currentTarget)close();}}>
  <div className={`as-modal${valid?'':' as-empty'}`} ref={dialog} role="dialog" aria-modal="true" aria-labelledby="as-title" tabIndex={-1} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Tab'){const items=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]')||[]).filter(x=>x.getClientRects().length);const first=items[0],last=items[items.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}}>
   <header className="as-header"><h2 id="as-title">출석 사인</h2><button type="button" className="as-icon" aria-label="닫기" disabled={saving} onClick={close}><X size={20}/></button></header>
   {!valid?<p className="as-consent">회원 또는 수업일을 확인할 수 없습니다.</p>:<div className="as-layout">
    <div className="as-left">
     <div className="as-summary"><div><strong title={`${member.name||'회원'} · ${slot?.time_slot||''} ${slot?.lesson_name||''}`}>{member.name||'회원'}{slot?.time_slot?` · ${String(slot.time_slot).slice(0,5)}`:''}{slot?.lesson_name?` ${slot.lesson_name}`:''}</strong><span>{count}</span></div><button type="button" className="as-icon" aria-label="잔여 새로고침" title="잔여 새로고침" disabled={balance.loading||saving} onClick={()=>setReload(n=>n+1)}><RefreshCw size={15}/></button></div>
     <div role="group" aria-label="출결 상태" className="as-choice">{choices.map(([key,label])=><button type="button" className="as-control whitespace-nowrap" disabled={saving} aria-pressed={status===key} key={key} onClick={()=>setStatus(key)}>{label}</button>)}</div>
     <div role="group" aria-label="서명자" className="as-choice as-signers">{signers.map(([key,label])=><button type="button" className="as-control" disabled={saving} aria-pressed={signer===key} key={key} onClick={()=>setSigner(key)}>{label}</button>)}</div>
     <div className="as-secondary"><OfficeCareActions key={slot?.id} slotId={slot?.id} purpose="signature" compact/>{previous?.signature&&<button type="button" className="as-text" disabled={saving} onClick={()=>void save(true)}><Trash2 size={13}/>기존 서명 취소</button>}</div>
    </div>
    <div className="as-right">
     <div className="as-pad"><canvas ref={canvas} width={1000} height={540} aria-label="서명 입력" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}/>{!ink&&<span className="as-placeholder">이 영역에 서명해 주세요</span>}<button type="button" className="as-redraw as-control" disabled={saving||!ink} onClick={reset}><RotateCcw size={13}/>다시 그리기</button></div>
     <p className="as-consent">서명 시 선택한 출결 상태와 회원권 차감이 처리되며, 출석 증빙 목적으로 보관됩니다.</p>
     {error&&<p role="alert" title={error} className="as-error">{error}</p>}
     <button type="button" className="as-done" disabled={!ink||saving} onClick={()=>void save()}><Check size={18}/>{saving?'저장 중…':'서명 완료'}</button>
    </div>
   </div>}
  </div>
 </div>,document.body);
}
