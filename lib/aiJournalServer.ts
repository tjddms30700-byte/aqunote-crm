import {QUANTITY_REVIEW_RULES} from './journalOrderPrompt';
import {randomUUID} from 'node:crypto';
import {JOURNAL_RELEASE,JOURNAL_TOTAL_MS,compactJournalHistory,generateJournalUpstream,JournalUpstreamError,journalLog} from './journalAvailability';
import {memoUnits,parseOrderedJournal} from './journalSource';
import {type NextRequest,NextResponse} from 'next/server';
import {sessionStructure,finalizeCombined} from './journalSession';
import {lessonTrack} from './lessonTrack';
import {clinicalMetrics,formatClinicalMetrics} from './journalClinical';
import {createClient} from '@supabase/supabase-js';
import {journalPrompt,JournalFormatError,finalizeParentMessage,messageThemeCount,JOURNAL_MEMBER_TOKEN,maskJournalName,restoreJournalName,isJournalStyle,storedStyleFallback,isStyleConstraintError,type JournalStyle} from './aiJournal';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store, private'}});
// 아래 형식 오류는 같은 요청 안에서 1회 자동 보정 재시도한다.
const RETRYABLE_FORMAT_CODES=new Set(['AI_EMPTY_RESPONSE','AI_JSON_PARSE','AI_GENERATION_SCHEMA','AI_FORMAT_SOAP','AI_FORMAT_OBJECT','AI_FORMAT_PARENT','AI_FORMAT_TAGS','AI_ACTIVITY_FORMAT','AI_ACTIVITY_OMISSION','AI_ACTIVITY_ORDER','AI_EFFECT_ASSERTION','AI_FORMAT_LENGTH','AI_COMBINED_SECTIONS']);
function correctionHint(code:string){
 switch(code){
  case 'AI_EMPTY_RESPONSE':
  case 'AI_JSON_PARSE': return '이전 답변에서 JSON 객체를 읽지 못했습니다. 설명 문장·코드펜스 없이 유효한 JSON 객체 하나만 출력하세요.';
  case 'AI_GENERATION_SCHEMA':
  case 'AI_FORMAT_SOAP': return 'clinical_record는 반드시 {"S":"...","O":"...","A":"...","P":"..."} 객체여야 하며 S/O/A/P 네 필드 모두 비어 있지 않은 문자열이어야 합니다.';
  case 'AI_FORMAT_OBJECT':
  case 'AI_FORMAT_PARENT':
  case 'AI_FORMAT_TAGS': return 'JSON 객체 하나에 tags(문자열 1~7개), ordered_units, home_coaching, clinical_record를 모두 포함해 출력하세요.';
  case 'AI_ACTIVITY_FORMAT':
  case 'AI_ACTIVITY_OMISSION':
  case 'AI_ACTIVITY_ORDER': return 'ordered_units는 입력 memo_units와 같은 개수·같은 index(0부터 순서대로)이며 각 항목은 index, paragraph, clinical_meaning 문자열을 모두 포함해야 합니다.';
  case 'AI_EFFECT_ASSERTION': return '완치·치료 효과 입증·반드시 호전/향상·확실히 향상 같은 근거 없는 효과 단정 표현을 쓰지 말고, 오늘 관찰과 다음 제안 수준으로 다시 쓰세요.';
  case 'AI_FORMAT_LENGTH':
  case 'AI_RESPONSE_TRUNCATED': return '문장을 조금 더 간결하게 하되 모든 memo_units의 활동·사실·발화·수치를 빠뜨리지 말고 완결된 JSON 하나만 출력하세요.';
  case 'AI_RESPONSE_INCOMPLETE': return '응답이 중간에 끝났습니다. 처음부터 끝까지 완결된 JSON 하나만 출력하세요.';
  default: return '정해진 JSON 스키마(tags, ordered_units, home_coaching, clinical_record 객체)를 정확히 지켜 다시 출력하세요.';
 }
}
function extractProviderText(provider:string,data:any):{text?:string;fail?:{code:string;message:string;status:number}}{
 if(provider==='openai'){
  const c=data?.choices?.[0];
  if(c?.message?.refusal)return {fail:{code:'AI_RESPONSE_BLOCKED',message:'AI가 이 메모의 생성을 거절했습니다. 입력 내용을 확인해주세요.',status:502}};
  if(c?.finish_reason==='length')return {fail:{code:'AI_RESPONSE_TRUNCATED',message:'AI 답변이 길이 제한으로 중단되었습니다. 다시 시도하거나 메모를 짧게 나눠 작성해주세요.',status:502}};
  if(c?.finish_reason!=='stop')return {fail:{code:'AI_RESPONSE_INCOMPLETE',message:'AI가 답변을 완료하지 못했습니다. 잠시 후 다시 시도해주세요.',status:502}};
  const content=c?.message?.content;
  const text=Array.isArray(content)?content.filter((p:any)=>p&&typeof p.text==='string').map((p:any)=>p.text).join(''):typeof content==='string'?content:'';
  return {text};
 }
 const c=data?.candidates?.[0];
 if(data?.promptFeedback?.blockReason||['SAFETY','BLOCKLIST','PROHIBITED_CONTENT','RECITATION','SPII'].includes(c?.finishReason))return {fail:{code:'AI_RESPONSE_BLOCKED',message:'Gemini의 안전 기준으로 답변이 제한되었습니다. 메모 내용을 확인해주세요.',status:502}};
 if(c?.finishReason==='MAX_TOKENS')return {fail:{code:'AI_RESPONSE_TRUNCATED',message:'Gemini 답변이 길이 제한으로 중단되었습니다. 다시 시도하거나 메모를 짧게 나눠 작성해주세요.',status:502}};
 if(c?.finishReason!=='STOP')return {fail:{code:'AI_RESPONSE_INCOMPLETE',message:'Gemini가 답변을 완료하지 못했습니다. 잠시 후 다시 시도해주세요.',status:502}};
 const text=(Array.isArray(c?.content?.parts)?c.content.parts:[]).filter((p:any)=>p&&p.thought!==true&&typeof p.text==='string').map((p:any)=>p.text).join('');
 return {text};
}
export async function handleAiJournal(req:NextRequest,diagnostic_id=randomUUID()){
 const deadline=Date.now()+JOURNAL_TOTAL_MS;
 let phase='auth',providerName='unknown',sourceSaved:any=null,styleStoredFallback=false;
 const fail=(code:string,message:string,status=502,upstream?:JournalUpstreamError)=>{
  const detail=upstream?.detail;const suffix=[detail?.http?`HTTP ${detail.http}`:'',detail?.upstream_code||''].filter(Boolean).join(' · ');
  console.warn('[ai-journal]',JSON.stringify({diagnostic_id,code,phase,provider:detail?.provider||providerName,http:detail?.http,upstream_code:detail?.upstream_code,version:JOURNAL_RELEASE}));
  return reply({error:`${message} [${code}${suffix?' · '+suffix:''}] 진단 ID: ${diagnostic_id}`,code,diagnostic_id,upstream_status:detail?.http,upstream_code:detail?.upstream_code,version:JOURNAL_RELEASE,...(sourceSaved?{raw_saved:true,session_id:sourceSaved.session_id,review_required:true}:{})},status);
 };
 try{
  const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if(!token)return reply({error:'로그인 후 다시 이용해주세요.'},401);
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url||!key)return reply({error:'서버의 Supabase 환경변수 설정을 확인해주세요.'},503);
  const db=createClient(url,key,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:auth,error:authError}=await db.auth.getUser(token);if(authError||!auth.user)return reply({error:'로그인이 만료되었습니다. 다시 로그인해주세요.'},401);
  if(Number(req.headers.get('content-length')||0)>24000)return reply({error:'입력 크기를 줄여주세요.'},413);
  const raw=await req.text();if(raw.length>16000)return reply({error:'입력 크기를 줄여주세요.'},413);
  let b:any;try{b=JSON.parse(raw);}catch{return reply({error:'요청 형식을 확인해주세요.'},400);}
  if(!b||typeof b!=='object'||Array.isArray(b))return reply({error:'요청 형식을 확인해주세요.'},400);
  if(!UUID.test(b.member_id||'')||(b.slot_id&&!UUID.test(b.slot_id))||!isJournalStyle(b.style)||typeof b.memo!=='string'||!b.memo.trim()||b.memo.length>4000||b.consent!==true||!/^\d{4}-\d{2}-\d{2}$/.test(b.date||'')||!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time||''))return reply({error:'회원·수업일·시간·문체·메모와 외부 AI 처리 확인을 점검해주세요.'},400);
  const style:JournalStyle=b.style;
  let metrics:Record<string,number|null>={};try{if(b.metrics!=null){if(typeof b.metrics!=='object'||Array.isArray(b.metrics))throw new Error('정밀 수치 형식을 확인해주세요.');metrics=clinicalMetrics(b.metrics);}}catch(e:any){return reply({error:e.message},400);}
  phase='context';const {data:ctx,error:ctxError}=await db.rpc('ai_journal_context',{p_member:b.member_id,p_slot:b.slot_id||null,p_date:b.date,p_time:b.time});
  if(ctxError)return reply({error:['PGRST202','42883','42P01'].includes(ctxError.code)?'AI 일지 DB 설치가 필요합니다. v3.80.0 SQL을 실행해주세요.':'담당 회원 또는 수업 조회 권한을 확인해주세요.'},403);
  if(lessonTrack(ctx.track)==='ground'&&style!=='C')return reply({error:'지상재활은 AI로 가공하지 않습니다. 원문 저장을 이용해주세요.',code:'GROUND_RAW_ONLY'},409);
  if(b.save_key&&!UUID.test(b.save_key))return reply({error:'저장 식별자를 확인해주세요.'},400);
  // DB의 style CHECK 제약이 아직 D를 허용하지 않으면 B(수중재활)로 대신 저장해 저장 실패를 막는다.
  // 23514 뿐 아니라 RPC가 커스텀 한글 예외('원문 저장 정보를 확인해주세요.' 등)를 돌려도 checkpoint·결과 저장을 각각 1회 B로 재시도한다.
  // 여기서 바뀌는 건 저장 코드(p_style)뿐이며, AI 프롬프트·생성은 요청한 b.style('D' 수중ABA) 그대로 유지한다.
  const saveFlow=async(args:any)=>{
   let r=await db.rpc('journal_single_flow_3925',args);
   if(r.error&&args?.p_style==='D'&&isStyleConstraintError(r.error)){
    const alt={...args,p_style:storedStyleFallback(args.p_style)};
    r=await db.rpc('journal_single_flow_3925',alt);
    if(!r.error)styleStoredFallback=true;
   }
   return r;
  };
  if(b.save_key){const checkpoint=await saveFlow({p_key:b.save_key,p_member:b.member_id,p_slot:b.slot_id||null,p_date:b.date,p_time:b.time,p_style:style,p_source:b.memo,p_result:null});if(checkpoint.error)return fail('AI_SOURCE_SAVE','원문을 세션 DB에 저장하지 못해 AI 호출을 중단했습니다. 입력 메모는 유지됩니다.',503);sourceSaved=checkpoint.data;}
  phase='quota';
  let quota=await db.rpc('ai_journal_claim',{p_member:b.member_id});
  if(quota.error&&['PGRST202','42883','42P01'].includes(quota.error.code||''))return fail('AI_LOCAL_QUOTA_SETUP','AI 일지 DB(v3.80.0 SQL)의 생성 요청 제한 함수를 찾지 못했습니다. SQL 설치 상태를 확인해주세요.',503);
  if(quota.error&&!req.signal?.aborted&&Date.now()+2500<deadline){
   // 일시적인 DB 오류·짧은 간격 재시도라면 한 번만 짧게 다시 확인한다.
   journalLog(diagnostic_id,{provider:providerName,reason:'quota_recheck'});
   await new Promise(r=>setTimeout(r,1200));
   if(!req.signal?.aborted)quota=await db.rpc('ai_journal_claim',{p_member:b.member_id});
  }
  if(quota.error){
   const reason=typeof quota.error.message==='string'?quota.error.message.replace(/\s+/g,' ').trim().slice(0,120):'';
   console.warn('[ai-journal-quota]',JSON.stringify({diagnostic_id,code:quota.error.code||'',message:reason,version:JOURNAL_RELEASE}));
   return fail('AI_LOCAL_QUOTA',`센터 시스템의 생성 요청 제한에 걸렸어요. 잠시 후 같은 버튼으로 다시 시도하거나 Supabase SQL 안내(2026-12-18)를 확인해주세요. 외부 AI 결제 한도와는 별개입니다.${reason?` (사유: ${reason})`:''}`,429);
  }
  const realName=String(ctx.member_name||''),redact=(s:string)=>{const text=maskJournalName(s,realName,ctx.member_type==='child');return text.replace(/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/g,'[연락처 제외]').replace(/\b\d{6}[-\s]?[1-8]\d{6}\b/g,'[주민번호 제외]');};
  const input={member_name:JOURNAL_MEMBER_TOKEN,memo:redact(b.memo.trim())+(Object.keys(metrics).length?'\n\n[치료사가 직접 입력한 측정값]\n'+formatClinicalMetrics(metrics):''),style,history:b.include_history===false?[]:compactJournalHistory(ctx?.history,redact)};
  const units=memoUnits(redact(b.memo));Object.assign(input,{memo_units:units});
  const structure=sessionStructure('',false);
  const nowKst=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());const preSession=b.date+' '+b.time>nowKst.slice(0,16);
  const system=journalPrompt(style,ctx.track,ctx.member_type==='child')+QUANTITY_REVIEW_RULES+(preSession?'\n[사전작성] 예약 시간이 아직 남아 있습니다. 메모의 계획은 계획/예정으로 표시하고 수행·호전·출석 완료를 만들어내지 마세요. 메모에 명시된 실제 관찰과 예정 활동을 구분하세요. SOAP O/A에 실제 관찰 근거가 없다면 관찰 전/평가 보류를 명시하세요.':'');
  Object.assign(input,{session_structure:{...structure,oral_evidence:structure.oral_evidence.map(redact),aquatic_evidence:structure.aquatic_evidence.map(redact)}});
  phase='network';
  let result:any=null,warnings:string[]=[],correction='';
  for(let attempt=1;attempt<=2;attempt++){
   const sys=system+(correction?`\n\n[자동 보정 요청 — 이전 응답 오류]\n${correction}\n설명·코드펜스 없이 유효한 JSON 객체 하나만 출력하세요.`:'');
   const gen=await generateJournalUpstream(sys,input,req.signal||new AbortController().signal,deadline,d=>journalLog(diagnostic_id,d),attempt>1&&(providerName==='openai'||providerName==='gemini')?{onlyProvider:providerName}:{});
   providerName=gen.provider;
   phase='extract';
   const extracted=extractProviderText(gen.provider,gen.data);
   if(extracted.fail){
    const f=extracted.fail,retryable=(f.code==='AI_RESPONSE_TRUNCATED'||f.code==='AI_RESPONSE_INCOMPLETE')&&attempt===1&&deadline-Date.now()>14000;
    if(retryable){journalLog(diagnostic_id,{provider:gen.provider,reason:'corrective_retry_'+f.code,http:200});correction=correctionHint(f.code);continue;}
    throw new JournalUpstreamError(f.code,f.message,f.status,{provider:gen.provider,http:200,reason:f.code});
   }
   phase='parse_validate';
   try{
    const r=parseOrderedJournal(extracted.text||'',units,{style});
    r.parent_message=finalizeParentMessage(r.parent_message,realName,style,ctx.member_type==='child');
    r.clinical_record=restoreJournalName(r.clinical_record,realName);
    const parsedWarnings=[...r.expansion_warnings];
    if(structure.combined){try{const c=finalizeCombined(r,structure,parsedWarnings);r.tags=c.tags;}catch{parsedWarnings.push('복합 세션(구강·수중) 구분을 확인해 주세요.');}}
    result=r;warnings=parsedWarnings;break;
   }catch(e:any){
    if(e instanceof JournalFormatError&&RETRYABLE_FORMAT_CODES.has(e.code)&&attempt===1&&deadline-Date.now()>14000){
     journalLog(diagnostic_id,{provider:gen.provider,reason:'corrective_retry_'+e.code,http:200});
     correction=correctionHint(e.code);continue;
    }
    throw e;
   }
  }
  if(!result)return fail('AI_JSON_PARSE','AI 답변을 처리하지 못했습니다. 메모는 유지됩니다.');
  if(req.signal?.aborted)return fail('AI_CANCELLED','일지 생성을 취소했습니다.',499);
  if(b.save_key){const stored=await saveFlow({p_key:b.save_key,p_member:b.member_id,p_slot:b.slot_id||null,p_date:b.date,p_time:b.time,p_style:style,p_source:b.memo,p_result:result});if(stored.error)return fail('AI_RESULT_SAVE','AI 생성은 완료됐지만 DB 저장 확인에 실패했습니다. 원문은 저장되어 있습니다. 저장된 원문 기록에서 다시 확인해주세요.',503);sourceSaved=stored.data;}
  if(styleStoredFallback)warnings.push('DB 문체 제약으로 이 기록은 수중재활(B) 코드로 저장됐어요. Supabase SQL 안내(2026-12-18)를 실행하면 수중ABA(D)로 저장돼요.');
  const chars=Array.from(result.parent_message).length,themes=messageThemeCount(result.parent_message);return reply({...result,...(sourceSaved?{auto_saved:true,session_id:sourceSaved.session_id,review_required:true}:{}),session_components:structure.combined?[{kind:'oral_swallow',duration_minutes:structure.oral_minutes},{kind:'aqua',duration_minutes:structure.aquatic_minutes}]:[],provider:providerName,diagnostic_id,version:JOURNAL_RELEASE,quality:{characters:chars,themes,warnings:Array.from(new Set(warnings)),review_required:true}});
 }catch(e:any){
  if(e instanceof JournalUpstreamError)return fail(e.code,e.message,e.status,e);
  if(e?.name==='AbortError')return fail('AI_TIMEOUT','AI 응답 대기시간이 초과되었습니다. 메모는 유지됩니다.',504);
  if(e instanceof JournalFormatError)return fail(e.code,e.message);
  if(phase==='network'||phase==='response_body')return fail('AI_NETWORK','AI 서버와 통신하지 못했습니다. 잠시 후 다시 시도해주세요.');
  logJournalCrash(e,diagnostic_id,phase);
  return fail('AI_INTERNAL','AI 일지 요청 처리 중 오류가 발생했습니다. 메모는 유지됩니다. 진단 ID를 관리자에게 알려주세요.',500);
 }
}

// Safe stack locations only; the exception message can contain clinical data or credentials.
function logJournalCrash(error:unknown,diagnostic_id:string,phase:string){
 const stack=error instanceof Error&&typeof error.stack==='string'?error.stack.split('\n').slice(1,20):[];
 const frames=stack.map(line=>line.match(/(?:^|[(/ ])([A-Za-z0-9_.-]+\.(?:[cm]?js|tsx?)):(\d+):(\d+)\)?\s*$/)?.slice(1).join(':')).filter(Boolean).slice(0,8);
 console.error('[ai-journal-crash]',JSON.stringify({diagnostic_id,phase,frames,version:JOURNAL_RELEASE}));
}
export async function serveAiJournal(req:NextRequest,handler=handleAiJournal){
 const diagnostic_id=randomUUID();
 try{return await handler(req,diagnostic_id);}catch(error){
  logJournalCrash(error,diagnostic_id,'route');
  return reply({code:'AI_ROUTE_INTERNAL',diagnostic_id,version:JOURNAL_RELEASE,error:`일지 API 내부 오류가 발생했습니다. [AI_ROUTE_INTERNAL] 진단 ID: ${diagnostic_id}`},500);
 }
}
