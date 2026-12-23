export const REPORT_2026_NAMES=['김서윤','박수윤','박지훈','박찬율','박채은','서가온','서지용','신주은','이상혁','천예주','허유건','홍지우','황다인'];
export type ExportMember={id:string;name:string};
const keys=['notes','soap_note','clinical_record','memo','notes_short','raw_memo','ai_source_memo','kakao_draft','parent_message','parentMessage','kakao','kakao_message','kakao_text','soapNote','rawMemo','raw_memo_text','source_memo','ai_parent_message','soap_text','original_memo','comment','content','text','raw_text','raw','description','summary','soap'];
function plain(x:any):string {if(typeof x==='string')return x;if(x&&typeof x==='object'&&!Array.isArray(x))return ['S','O','A','P'].filter(k=>typeof x[k]==='string'&&x[k].trim()).map(k=>`${k}: ${x[k]}`).join('\n');return '';}
export function savedBody(row:any){return Array.from(new Set(keys.map(k=>plain(row[k])).filter(s=>s.trim()))).join('\n\n');}
const valid=(s:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s;};
function split(s:string){const parts:string[]=[];for(let i=0;i<s.length;){let end=Math.min(i+30000,s.length);if(end<s.length&&/[\uD800-\uDBFF]/.test(s[end-1]))end--;parts.push(s.slice(i,end));i=end;}return parts.length?parts:[''];}
export async function scanSessionExport(member:ExportMember,from:string,to:string,get:(offset:number)=>Promise<any[]>){
 if(!valid(from)||!valid(to)||from>to)throw Error('조회 기간을 확인해주세요.');
 const seen=new Set<string>();const rows:any[][]=[],continuations:any[][]=[];let offset=0,withoutDate=0,withoutBody=0;
 while(true){if(offset>100000)throw Error('기록 조회 한도를 초과했습니다.');const a=await get(offset);if(!Array.isArray(a)||a.length>100)throw Error('세션기록 응답을 확인할 수 없습니다.');if(!a.length)break;
 for(const r of a){if(!r||typeof r!=='object')throw Error('올바르지 않은 세션기록이 있습니다.');if(r.deleted_at)continue;if(r.member_id&&r.member_id!==member.id)throw Error('선택한 회원과 기록이 일치하지 않습니다.');const id=r.legacy_key?`legacy:${r.legacy_key}`:r.id?`db:${r.id}`:'';if(!id||seen.has(id))throw Error('기록이 조회 중 변경되었습니다. 다시 시도해주세요.');seen.add(id);
 const date=String(r.session_date||r.date||'').slice(0,10);if(!valid(date)){withoutDate++;continue;}if(date<from||date>to)continue;
 const body=savedBody(r);if(!body)withoutBody++;const parts=split(body);const tags=Array.from(new Set([r.labels,r.activities,r.tags,r.activity_tags].flatMap(x=>Array.isArray(x)?x.filter(t=>typeof t==='string'):[]))).join(', ');
 const text=(x:any)=>typeof x==='string'?x:'';const number=(x:any)=>typeof x==='number'&&Number.isFinite(x)?x:typeof x==='string'&&x.trim()&&Number.isFinite(Number(x))?Number(x):'';
 const rec=`${member.id}/${id}`;
 rows.push([member.name,date,text(r.session_time||r.time),text(r.staff_name),text(r.status),parts[0],tags,number(r.breath_hold_sec),number(r.gait_distance_m),number(r.rom_angle),number(r.mmt_score),number(r.berg_score),rec]);
 for(let i=1;i<parts.length;i++)continuations.push([member.name,date,rec,i+1,parts[i]]);
 }offset+=a.length;
 }
 rows.sort((a,b)=>String(a[1]).localeCompare(b[1])||String(a[2]).localeCompare(b[2]));return {rows,continuations,withoutDate,withoutBody};
}
