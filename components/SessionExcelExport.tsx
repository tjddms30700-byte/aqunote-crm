'use client';
import {useRef,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {scanSessionExport,type ExportMember} from '@/lib/sessionExcelExport';
export default function SessionExcelExport({member,year}:{member?:ExportMember;year:string}){
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');const lock=useRef(false);
 async function download(){if(lock.current||!member)return;lock.current=true;setBusy(true);setError('');setNotice('세션기록 조회 중…');try{
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());const from=`${year}-01-01`,yearEnd=`${year}-12-31`,to=yearEnd>today?today:yearEnd;
 const r=await scanSessionExport(member,from,to,async(offset)=>{const {data,error}=await supabase.auth.getSession();if(error||!data.session)throw Error('직원 계정으로 다시 로그인해주세요.');const q=await supabase.rpc('member_session_history_3900',{p_member:member.id,p_offset:offset,p_limit:100}).setHeader('Authorization',`Bearer ${data.session.access_token}`);if(q.error)throw Error(`세션기록 조회 실패: ${q.error.message}`);return q.data;});
 if(!r.rows.length){setNotice(`${member.name} · ${year}년 조회 기간에 내보낼 기록이 없습니다.${r.withoutDate?` 일자 미확인 기록 ${r.withoutDate}건은 제외됐습니다.`:''}`);return;}
 const {utils,writeFile}=await import('xlsx');const book=utils.book_new();const add=(name:string,rows:any[][],widths:number[])=>{const sheet=utils.aoa_to_sheet(rows);sheet['!cols']=widths.map(wch=>({wch}));utils.book_append_sheet(book,sheet,name);};
 add('세션기록',[['회원명','수업일','시간','담당자','기록 상태','세션기록 본문 (SOAP·카톡·원문 포함)','활동 태그','호흡 유지(초)','보행 거리(m)','ROM(도)','MMT(점)','균형(점)','기록 키'],...r.rows],[13,13,9,14,12,74,35,12,12,11,10,10,24]);
 add('내보내기 확인',[['회원명',member.name],['조회 시작일',from],['조회 종료일',to],['내보낸 기록',r.rows.length],['본문 없는 기록',r.withoutBody],['일자 미확인(전체 이력)',r.withoutDate],['안내','엑셀 행은 세션기록 건수이며 실제 출석 횟수와 동일하지 않습니다. 날짜를 확인할 수 없는 기록은 제외했습니다.']],[27,68]);
 if(r.continuations.length)add('긴 본문 이어보기',[['회원명','수업일','기록 키','분할 순번','본문 이어보기'],...r.continuations],[13,13,24,12,74]);
 writeFile(book,`아쿠노트_세션기록_${member.name.replace(/[\\/:*?"<>|]/g,'_')}_${year}.xlsx`,{compression:true});setNotice(`${member.name} · ${year}년 세션기록 ${r.rows.length}건을 내보냈습니다.`);
 }catch(e:any){setError(e.message||'엑셀 다운로드에 실패했습니다.');setNotice('');}finally{lock.current=false;setBusy(false);}}
 return <div className="space-y-2"><button type="button" className="min-h-11 rounded-xl bg-teal-800 px-4 font-semibold text-white disabled:opacity-50" disabled={!member||busy} onClick={()=>void download()}>{busy?'엑셀 준비 중…':'엑셀(.xlsx) 다운로드'}</button><p className="text-xs text-slate-600">선택한 회원의 해당 연도 세션기록만 저장합니다. 일지 본문에 개인정보가 있을 수 있으니 공유 전에 확인하세요.</p>{notice&&<p role="status" className="text-sm">{notice}</p>}{error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}</div>;
}
