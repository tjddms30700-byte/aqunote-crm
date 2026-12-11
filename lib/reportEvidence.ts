import {reportRecordText} from './reportRecords';
export type GrowthEvidence={id:string;date:string;note:string;tags:string[];source_count:number;source_ids:string[];date_to:string;summarized:boolean;period_phase?:'early'|'middle'|'late'};
export function reportParagraphs(text:string):string{
 const lines=String(text||'').replace(/\r\n?/g,'\n').split(/(\n[ \t]*\n+)/);let out='';
 for(let i=0;i<lines.length;i++){const part=lines[i];if(/^\n/.test(part)){const complete=/[.!?。！？][\"”’')\]]*$/.test(out.trimEnd());out=out.trimEnd()+(complete?'\n\n':' ');}else out+=part.replace(/\n[ \t]*/g,' ');}
 return out.trim();
}
function excerpt(text:string,budget:number):string{
 if(text.length<=budget)return text;
 const sentences=text.match(/[^.!?。！？]+(?:[.!?。！？]+[\"”’')\]]*|$)/g)?.map(s=>s.trim()).filter(Boolean)||[text];
 if(!sentences.some(s=>s.length<=budget))return text.slice(0,Math.max(20,budget-12))+' [원문 발췌 끝]';
 const chosen=new Set<number>();let size=0;const order=[0,Math.floor(sentences.length/2),sentences.length-1,...sentences.map((_,i)=>i)];
 for(const i of order){if(chosen.has(i))continue;const value=sentences[i];if(size+value.length<=budget){chosen.add(i);size+=value.length;}}
 return [...chosen].sort((a,b)=>a-b).map((i,n,arr)=>(n&&i>arr[n-1]+1?'[중간 원문 생략] ':'')+sentences[i]).join(' ');
}
/** 무료 티어 TPM(분당 토큰) 한도를 넘지 않도록 evidence JSON 전체를 이 글자 수 안으로 묶는다. */
export const EVIDENCE_MAX_CHARS=42000;
/** 80건까지만 1:1로 담고, 그 이상은 초기·중기·후기 균형 그룹으로 묶는다(최대 200 → 80). */
export const EVIDENCE_MAX_GROUPS=80;
// 총량이 넘칠 때 순서대로 적용하는 경량화 단계: 태그 수 / source_ids 유지 / 그룹 집계 머리말 / 일지 최소 발췌
const EVIDENCE_LEVELS=[{tags:8,ids:true,header:true,min:90},{tags:6,ids:true,header:true,min:80},{tags:4,ids:true,header:false,min:70},{tags:3,ids:false,header:false,min:60},{tags:2,ids:false,header:false,min:45}];
export function allReportEvidence(notes:any[],memberName:string,maxGroups=EVIDENCE_MAX_GROUPS,maxChars=EVIDENCE_MAX_CHARS):GrowthEvidence[]{
 const redact=(x:string)=>(memberName?x.split(memberName).join('회원'):x).replace(/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/g,'[연락처 제외]').replace(/\b\d{6}[-\s]?[1-8]\d{6}\b/g,'[민감정보 제외]');
 notes=[...notes].sort((a,b)=>String(a.session_date||a.date||'').localeCompare(String(b.session_date||b.date||''))||String(a.record_key||a.id||'').localeCompare(String(b.record_key||b.id||'')));
 const count=Math.min(maxGroups,notes.length);if(!count)return [];
 const day=(s:any)=>Date.parse(String(s.session_date||s.date||'').slice(0,10));const begin=day(notes[0]),end=day(notes.at(-1));
 const phase=(s:any):'early'|'middle'|'late'=>end<=begin?'middle':(day(s)-begin)/(end-begin)<1/3?'early':(day(s)-begin)/(end-begin)<2/3?'middle':'late';
 const bins=[notes.filter(s=>phase(s)==='early'),notes.filter(s=>phase(s)==='middle'),notes.filter(s=>phase(s)==='late')].filter(x=>x.length);
 const groups:any[][]=[];const slots=bins.map(()=>1);let remaining=count-bins.length;
 while(remaining>0){let index=-1,ratio=-1;bins.forEach((bin,j)=>{if(slots[j]<bin.length&&bin.length/slots[j]>ratio){index=j;ratio=bin.length/slots[j];}});if(index<0)break;slots[index]++;remaining--;}
 bins.forEach((bin,j)=>{for(let i=0;i<slots[j];i++)groups.push(bin.slice(Math.floor(i*bin.length/slots[j]),Math.floor((i+1)*bin.length/slots[j])));});
 const prepared=groups.map((group,i)=>{
  const source=group.map((s,n)=>String(s.record_key||s.legacy_key||s.id||`source-${i}-${n}`));
  const tagCounts=new Map<string,number>();for(const row of group){const tags=[row.activity_tags,row.tags,row.activities,row.labels].find(x=>Array.isArray(x)&&x.length)||[];for(const tag of tags)if(typeof tag==='string')tagCounts.set(redact(tag),(tagCounts.get(redact(tag))||0)+1);}
  const ranked=[...tagCounts].sort((a,b)=>b[1]-a[1]);const tags=ranked.slice(0,8).map(([t])=>t.slice(0,40));
  const stats=ranked.slice(0,6).map(([t,n])=>`${t} ${n}건`).join(', ')||'태그 없음';
  const raws=group.map(s=>reportParagraphs(redact(reportRecordText(s))));
  return {date:String(group[0].session_date||group[0].date||'').slice(0,10),date_to:String(group.at(-1).session_date||group.at(-1).date||'').slice(0,10),source,tags,raws,phase:phase(group[0]),
   header:group.length===1?'':`이 구간 ${group.length}개 일지 활동 태그 집계: ${stats}. 태그는 수행 성공·향상 점수가 아님. 아래는 일지별 원문 발췌이며 발췌 밖 반응은 추론하지 말 것.\n`};
 });
 const build=(level:typeof EVIDENCE_LEVELS[number]):GrowthEvidence[]=>{
  const headerOf=(p:typeof prepared[number])=>level.header?p.header:'';
  const skeleton=prepared.map((p,i)=>({id:`E${i+1}`,date:p.date,date_to:p.date_to,note:'',tags:p.tags.slice(0,level.tags),source_count:p.raws.length,source_ids:level.ids?p.source:[],summarized:p.raws.length>1,period_phase:p.phase}));
  const overhead=JSON.stringify(skeleton).length+prepared.reduce((n,p)=>n+headerOf(p).length,0);
  const render=(size:number):GrowthEvidence[]=>prepared.map((p,i)=>{
   const note=p.raws.length===1?excerpt(p.raws[0],size):headerOf(p)+p.raws.map((raw,j)=>`발췌${j+1}: `+excerpt(raw,Math.max(level.min,Math.floor(size/p.raws.length)))).join('\n');
   return {id:`E${i+1}`,date:p.date,date_to:p.date_to,note,tags:p.tags.slice(0,level.tags),source_count:p.raws.length,source_ids:level.ids?p.source:[],summarized:p.raws.length>1||note!==p.raws[0],period_phase:p.phase};
  });
  let budget=Math.max(level.min,Math.floor((maxChars-overhead)/prepared.length)),out=render(budget);
  for(let g=0;g<6&&JSON.stringify(out).length>maxChars&&budget>level.min;g++){budget=Math.max(level.min,Math.floor(budget*0.85));out=render(budget);}
  return out;
 };
 let result=build(EVIDENCE_LEVELS[0]);
 for(let i=1;i<EVIDENCE_LEVELS.length&&JSON.stringify(result).length>maxChars;i++)result=build(EVIDENCE_LEVELS[i]);
 return result;
}
