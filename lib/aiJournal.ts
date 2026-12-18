import {SOURCE_FIRST_RULES} from './journalOrderPrompt';
import {aquaticParentRules3908} from './aquaticJournalPrompt';
import {oralJournalPrompt} from './oralJournalPrompt';
import {sensoryIntegrationPrompt,aquaticRehabPrompt,aquaticAbaPrompt} from './aquaticStylePrompts';
export type JournalStyle='A'|'B'|'C'|'D';
export const JOURNAL_STYLES = [
 {value:'A',label:'🧸 수중감각통합형 (다정·공감)'},
 {value:'B',label:'🩺 수중재활형 (전문·정중)'},
 {value:'C',label:'🥄 연하·구강기능형 (전문·가이드)'},
 {value:'D',label:'🧩 수중ABA형 (행동분석·전문)'}
] as const;
export function isJournalStyle(v:unknown):v is JournalStyle{return v==='A'||v==='B'||v==='C'||v==='D';}
// Supabase style CHECK 제약이 아직 'A','B','C'만 허용할 때 'D' 대신 저장할 호환 코드.
export function storedStyleFallback(style:JournalStyle):JournalStyle{return style==='D'?'B':style;}
// Supabase RPC가 style CHECK(23514) 대신 커스텀 한글 예외(예: '원문 저장 정보를 확인해주세요.', '문체 정보를 확인해주세요.', 'p_style ...')를
// raise exception(P0001)으로 돌려보내는 경우도 D→B 대체 저장 대상으로 본다. 로그인·권한·메모 길이 등 명백히 다른 오류는 제외한다.
const STYLE_ERROR_EXCLUDE=/로그인|로그아웃|인증|세션|토큰|권한|만료|접근\s*거부|permission|unauthorized|forbidden|jwt|not\s*authorized|too\s*long|length|길이|용량|크기|초과/i;
export function isStyleConstraintError(error:any){
 const code=String(error?.code||'');
 const msg=`${error?.message||''} ${error?.details||''}`;
 if(code==='23514'||/invalid input value for enum/i.test(msg))return true;
 if(/style/i.test(msg)&&/(check|violat|invalid|not allowed|unsupported|허용|지원하지|올바르지)/i.test(msg))return true;
 if(STYLE_ERROR_EXCLUDE.test(msg))return false;
 return /(?:원문\s*)?저장\s*정보를\s*확인|문체|p_style/i.test(msg);
}
export const JOURNAL_PLACEHOLDER='진행한 순서대로 적어주세요. 활동·도구·좌우 차이·도움 정도·아이 발화·수치·마무리를 빠짐없이 입력하면 그 순서를 유지해요.';
export const JOURNAL_PLACEHOLDER_ABA='진행한 순서대로 활동·촉구(신체/모델링/시각/언어)·반응·강화·다음 계획까지 적어주세요. ABC와 과제분석 관점으로 풀어 써요.';
export const STANDARD_TAGS=['물 적응·호흡 조절','숨 참기·잠수 놀이','균형 잡기 훈련','코어 안정화 운동','과제 집중력 훈련','수중보행','관절가동 훈련','감각통합','고유수용감각 활동','전정감각 자극','도수이완','보행교정','충격파케어','소근육 조작 활동','의사소통·상호작용','또래 순서·협동 활동','호흡 조절','근력 강화 운동','스트레칭·유연성 개선','작업치료/연하재활 · 구강기능','작업치료/연하재활 · 연하 반사','과제분석·촉구 지원','행동기능(ABC) 관찰','강화·대체행동 지도','유지·일반화 점검'];
export type JournalResult={tags:string[];parent_message:string;clinical_record:string;session_components?:{kind:string;duration_minutes:number|null}[];compat_warnings?:string[]};
export const JOURNAL_SCHEMA={type:'object',additionalProperties:false,properties:{tags:{type:'array',items:{type:'string'}},parent_message:{type:'string'},clinical_record:{type:'string'}},required:['tags','parent_message','clinical_record']};
// 모델 출력 계약은 화면/DB 계약과 분리한다. S/O/A/P를 문자열에서 추측하지 않는다.
export const JOURNAL_GENERATION_SCHEMA={
 type:'object',additionalProperties:false,
 properties:{
  tags:{type:'array',minItems:1,maxItems:7,items:{type:'string'}},
  parent_message:{type:'string'},
  clinical_record:{type:'object',additionalProperties:false,
   properties:{S:{type:'string'},O:{type:'string'},A:{type:'string'},P:{type:'string'}},
   required:['S','O','A','P']}
 },required:['tags','parent_message','clinical_record']
};
export class JournalFormatError extends Error {
 code:string;
 constructor(code:string,message:string){super(message);this.name='JournalFormatError';this.code=code;}
}
function formatError(code:string,message:string):never{throw new JournalFormatError(code,message);}
const SOAP_KEYS=['S','O','A','P'] as const;
const SOAP_EMPTY='미기록.';
// 호환 파싱: 필드 하나가 비거나 문자열 SOAP이어도 확인 가능한 부분은 살리고, 빈 항목은 '미기록.'으로 명시한다.
export function normalizeSoapDetailed(value:unknown):{text:string;warnings:string[]}{
 if(value==null||value==='')formatError('AI_GENERATION_SCHEMA','AI가 임상 기록(S/O/A/P)을 반환하지 않았습니다. 초안을 저장하지 않았습니다.');
 const raw:Record<string,string>={};
 const warnings:string[]=[];
 const finish=()=>{
  const text=SOAP_KEYS.map(k=>`${k}: ${(raw[k]||'').replace(/\s*\n\s*/g,' ').trim()||SOAP_EMPTY}`).join('\n');
  const missing=SOAP_KEYS.filter(k=>!(raw[k]||'').trim());
  if(missing.length)warnings.push(`임상 기록의 ${missing.join('/')} 항목이 비어 있어 '미기록.'으로 표시했어요. 내용을 확인해 주세요.`);
  if(text.length>10000)formatError('AI_FORMAT_LENGTH','임상 기록이 너무 깁니다. 메모를 나눠 작성해주세요.');
  return {text,warnings};
 };
 if(value&&typeof value==='object'&&!Array.isArray(value)){
  const o=value as Record<string,unknown>;
  const present=SOAP_KEYS.filter(k=>typeof o[k]==='string'&&(o[k] as string).trim());
  if(!present.length)formatError('AI_GENERATION_SCHEMA','AI가 S/O/A/P 분리 필드 대신 다른 형식을 반환했습니다. 초안을 저장하지 않았습니다.');
  for(const k of SOAP_KEYS){const v=o[k];if(typeof v==='string')raw[k]=v;else if(v!=null&&typeof v==='object')raw[k]=JSON.stringify(v);}
  return finish();
 }
 if(typeof value==='string'){
  let t=value.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  if(!t)formatError('AI_FORMAT_SOAP','SOAP의 S/O/A/P 네 항목을 확인하지 못했습니다. 메모는 유지됩니다.');
  if(!t.includes('\n')&&t.includes('\\n'))t=t.replace(/\\n/g,'\n');
  // 표제 장식과 줄바꿈만 정리한다. 누락된 임상 내용이나 측정치는 만들지 않는다.
  const re=/(?:^|\n)[ \t]*(?:#{1,3}[ \t]*)?(?:\*\*)?[ \t]*([SOAP])(?:[ \t]*[（(][^\n)）]*[)）])?[ \t]*(?:\*\*)?[ \t]*[:：\-–—][ \t]*(?:\*\*)?[ \t]*/g;
  const m=Array.from(t.matchAll(re));
  if(!m.length)formatError('AI_FORMAT_SOAP','SOAP의 S/O/A/P 네 항목을 확인하지 못했습니다. 메모는 유지됩니다.');
  if(t.slice(0,m[0].index||0).trim())warnings.push('SOAP 앞쪽의 부가 문장은 제외했어요.');
  m.forEach((h,i)=>{const key=h[1],body=t.slice((h.index||0)+h[0].length,i<m.length-1?m[i+1].index:t.length);raw[key]=(raw[key]?raw[key]+' ':'')+body;});
  if(m.map(h=>h[1]).join('')!=='SOAP'||m.length!==4)warnings.push('SOAP 항목 순서 또는 개수를 서버에서 정리했어요. 내용을 확인해 주세요.');
  return finish();
 }
 formatError('AI_FORMAT_SOAP','AI의 임상 기록 항목이 없거나 올바른 텍스트가 아닙니다.');
}
export function normalizeSoap(value:unknown):string{return normalizeSoapDetailed(value).text;}
export function normalizeTags(value:unknown):{tags:string[];dropped:number}{
 let raw:unknown[]=[];
 if(Array.isArray(value))raw=value;
 else if(typeof value==='string')raw=value.split(/[,，\n]/);
 const all=Array.from(new Set(raw.filter((t):t is string=>typeof t==='string').map(t=>t.trim().replace(/^#+\s*/,'')).filter(Boolean)));
 const tags=all.filter(t=>Array.from(t).length<=60).slice(0,7);
 return {tags,dropped:all.length-tags.length};
}
const TAG_PATTERNS:[string,RegExp][]=[
 ['물 적응·호흡 조절',/물\s*적응|호흡\s*조절|날숨|입술\s*다문|버블|후\s*불/],
 ['숨 참기·잠수 놀이',/숨\s*참|잠수/],
 ['균형 잡기 훈련',/균형|한\s*발|외발/],
 ['코어 안정화 운동',/코어|체간|복부/],
 ['과제 집중력 훈련',/집중|차례\s*기다|과제\s*수행/],
 ['수중보행',/수중\s*보행|걷기|워킹/],
 ['관절가동 훈련',/관절|가동범위|ROM|스트레칭/],
 ['감각통합',/감각\s*통합|감각\s*조절|전정|고유수용|촉각/],
 ['고유수용감각 활동',/고유수용/],
 ['전정감각 자극',/전정/],
 ['보행교정',/보행/],
 ['소근육 조작 활동',/소근육|손가락|집기|잡기/],
 ['의사소통·상호작용',/의사소통|상호작용|발화|표현/],
 ['또래 순서·협동 활동',/또래|협동/],
 ['호흡 조절',/호흡/],
 ['근력 강화 운동',/근력|저항\s*운동/],
 ['스트레칭·유연성 개선',/스트레칭|유연성/],
 ['작업치료/연하재활 · 구강기능',/구강|입술|숟가락|저작|씹/],
 ['작업치료/연하재활 · 연하 반사',/연하\s*반사|삼킴/],
 ['과제분석·촉구 지원',/과제\s*분석|촉구|모델링|시범/],
 ['행동기능(ABC) 관찰',/선행사건|ABC|행동\s*기능|회피|도피/],
 ['강화·대체행동 지도',/강화|토큰|대체\s*행동|FCT/],
 ['유지·일반화 점검',/유지|일반화/]
];
const ABA_TAGS=new Set(['과제분석·촉구 지원','행동기능(ABC) 관찰','강화·대체행동 지도','유지·일반화 점검']);
export function fallbackTags(text:string,style?:JournalStyle,max=3):string[]{
 const found=TAG_PATTERNS.filter(([,re])=>re.test(text)).map(([tag])=>tag);
 const ordered=style==='D'?[...found.filter(t=>ABA_TAGS.has(t)),...found.filter(t=>!ABA_TAGS.has(t))]:found;
 if(ordered.length)return ordered.slice(0,max);
 return [style==='C'?'작업치료/연하재활 · 구강기능':style==='D'?'과제분석·촉구 지원':'물 적응·호흡 조절'];
}
export function validateJournal(value:unknown):JournalResult{
 if(!value||typeof value!=='object'||Array.isArray(value))formatError('AI_FORMAT_OBJECT','AI 응답을 일지 객체로 확인하지 못했습니다.');
 const x=value as Record<string,unknown>;
 const {tags}=normalizeTags(x.tags);
 if(typeof x.parent_message!=='string'||!x.parent_message.trim())formatError('AI_FORMAT_PARENT','AI가 학부모 안내문을 반환하지 않았습니다. 메모는 유지됩니다.');
 const parent=x.parent_message.replace(/\r\n?/g,'\n').trim();
 if(parent.length>100000)formatError('AI_FORMAT_LENGTH','카톡이 기술적 저장 상한 100,000자를 초과했습니다. 내용을 자르거나 기본 초안으로 바꾸지 않았습니다.');
 const soap=normalizeSoapDetailed(x.clinical_record);
 return {tags,parent_message:parent,clinical_record:soap.text,...(soap.warnings.length?{compat_warnings:soap.warnings}:{}),...(Array.isArray(x.session_components)?{session_components:x.session_components as {kind:string;duration_minutes:number|null}[]}:{})};
}
// JSON 앞뒤의 설명·코드펜스·후행 쉼표를 정리해서 객체를 읽는다. 실패하면 AI_JSON_PARSE(자동 보정 재시도 대상).
export function decodeJournalJson(text:unknown):unknown{
 if(typeof text!=='string'||!text.trim())formatError('AI_EMPTY_RESPONSE','AI가 답변 텍스트를 반환하지 않았습니다. 메모는 유지됩니다.');
 let t=(text as string).replace(/^\uFEFF/,'').trim();
 const fence=t.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/i);if(fence&&fence[1].includes('{'))t=fence[1].trim();
 const tryParse=(s:string)=>{try{return {ok:true as const,value:JSON.parse(s)};}catch{return {ok:false as const};}};
 let r=tryParse(t);if(r.ok)return r.value;
 const a=t.indexOf('{'),b=t.lastIndexOf('}');
 if(a>=0&&b>a){const slice=t.slice(a,b+1);r=tryParse(slice);if(r.ok)return r.value;
  const repaired=slice.replace(/,\s*([}\]])/g,'$1').replace(/[\u201C\u201D]/g,'"');r=tryParse(repaired);if(r.ok)return r.value;}
 formatError('AI_JSON_PARSE','AI 답변의 JSON이 불완전합니다. 메모는 유지됩니다.');
}
export function parseJournalResponse(text:unknown):JournalResult{
 return validateJournal(decodeJournalJson(text));
}
export function parseGeneratedJournalResponse(text:unknown):JournalResult{
 const value=decodeJournalJson(text);
 if(!value||typeof value!=='object'||Array.isArray(value))formatError('AI_GENERATION_SCHEMA','AI가 정해진 일지 데이터 구조를 반환하지 않았습니다. 초안을 저장하지 않았습니다.');
 return validateJournal(value);
}
export function hasBatchim(name:string){const c=Array.from(name.trim()).at(-1)||'';const n=c.charCodeAt(0)-0xAC00;return n>=0&&n<11172?n%28!==0:false;}
export function withJosa(name:string,pair:'이가'|'은는'|'을를'){const parts={이가:['이','가'],은는:['은','는'],을를:['을','를']};return name+parts[pair][hasBatchim(name)?0:1];}
export function friendlyName(name:string){let n=name.trim();const clean=n.replace(/[A-Z]$/,'');if(/^[가-힣]{3,5}$/.test(clean)){n=/^(남궁|황보|제갈|선우|독고|서문|사공)/.test(clean)?clean.slice(2):clean.slice(1);}return n+(hasBatchim(n)?'이':'');}
export const JOURNAL_MEMBER_TOKEN='{{MEMBER_NAME}}';
const journalNameMarker=/\{\{[ \t]*MEMBER_NAME[ \t]*\}\}|\{[ \t]*(?:회원[ \t]*(?:이름|명)|친근[ \t]*이름)[ \t]*\}|회원[ \t]*(?:이름|명(?![단령]))|친근[ \t]*이름/gi;
const journalNameWithParticle=new RegExp('(?:'+journalNameMarker.source+')'+'(?:(이/가|은/는|을/를|에게서|에게|한테|까지|부터|처럼|이는|이가|이를|이|가|은|는|을|를|의|도|만|아|야)(?![가-힣]))?','gi');
export function restoreJournalName(text:string,name:string,child=false,adultHonorific=false){
 const full=name.trim(),nick=child?friendlyName(full):full&&adultHonorific?full+'님':full;
 return text.replace(journalNameWithParticle,(_,particle:string|undefined)=>{
  if(!nick)return '회원';if(!particle)return nick;
  if(/^(?:의|에게서|에게|한테|까지|부터|처럼|도|만)$/.test(particle))return nick+particle;
  if(particle==='아'||particle==='야'){const given=child&&nick.endsWith('이')&&hasBatchim(nick.slice(0,-1))?nick.slice(0,-1):nick;return given+(hasBatchim(given)?'아':'야');}
  return withJosa(nick,/^(?:은|는|은\/는|이는)$/.test(particle)?'은는':/^(?:을|를|을\/를|이를)$/.test(particle)?'을를':'이가');
 });
}
export function personalizeJournal(text:string,name:string){return text.replace(journalNameWithParticle,(matched)=>restoreJournalName(matched,name,/친근/.test(matched)));}
export function maskJournalName(text:string,name:string,child:boolean){
 const full=name.trim();if(!full)return text;
 let t=text.split(full).join(JOURNAL_MEMBER_TOKEN);if(!child)return t;
 const nick=friendlyName(full),given=nick.endsWith('이')&&hasBatchim(nick.slice(0,-1))?nick.slice(0,-1):nick;
 if(given===full||Array.from(given).length<2)return t;
 for(const alias of [...new Set([nick,given])].sort((a,b)=>b.length-a.length)){
  const escaped=alias.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const re=new RegExp('(^|[^가-힣A-Za-z0-9])'+escaped+'(?=(?:[ \t]*(?:회원[ \t]*)?님)?(?:이|가|은|는|을|를|의|에게서|에게|한테|도|만|와|과|랑|아|야)?(?:$|[^가-힣A-Za-z0-9]))','g');
  t=t.replace(re,(_,prefix)=>prefix+JOURNAL_MEMBER_TOKEN);
 }
 return t;
}
export const CLINICAL_THEMES={sensory:['전정','고유수용','촉각','감각 조절','각성 수준'],motor:['운동 기획','Motor Planning','코어','체간','둔근','대퇴','자세 조절'],breathing:['비강','날숨','호기','흉곽','복부','호흡'],aquatic:['부력','정수압','유체 저항','물의 저항','추진','발차기']} as const;
export function messageThemeCount(text:string){return Object.values(CLINICAL_THEMES).filter(words=>words.some(w=>text.toLowerCase().includes(w.toLowerCase()))).length;}
// Parent-message formatting only: never change clinical SOAP or stored source memo.
export function narrativeParentMessage(text:string,name:string,child:boolean){
 let t=text.replace(/\r\n?/g,'\n').replace(/['‘’‚‛＇]/g,'');
 const full=name.trim(),nick=friendlyName(full);
 const escapeName=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const given=nick.endsWith('이')&&hasBatchim(nick.slice(0,-1))?nick.slice(0,-1):nick;
 const markerWithTitle=new RegExp('(?:'+journalNameMarker.source+')[ \t]*(?:회원[ \t]*)?님','gi');
 t=t.replace(markerWithTitle,()=>JOURNAL_MEMBER_TOKEN);
 const aliases=[...new Set(child?[full,nick,given]:[full])].filter(Boolean).sort((a,b)=>b.length-a.length);
 if(aliases.length){
  const namedTitle=new RegExp('(^|[^가-힣A-Za-z0-9])(?:'+aliases.map(escapeName).join('|')+')[ \t]*(?:회원[ \t]*)?님','g');
  t=t.replace(namedTitle,(_,prefix)=>prefix+JOURNAL_MEMBER_TOKEN);
 }
 t=restoreJournalName(t,name,child,true);
 if(child&&full&&nick!==full){const escaped=full.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const pattern=new RegExp('(^|[^가-힣A-Za-z0-9])'+escaped+'(이/가|은/는|을/를|이는|이가|이를|은|는|이|가|을|를|의|아|야)?(?=$|[^가-힣A-Za-z0-9])','g');
  t=t.replace(pattern,(_,before,particle)=>{if(!particle)return before+nick;if(particle==='의')return before+nick+'의';if(particle==='아'||particle==='야'){const given=nick.endsWith('이')?nick.slice(0,-1):nick;return before+given+(hasBatchim(given)?'아':'야');}const pair=particle==='은/는'||particle==='은'||particle==='는'||particle==='이는'?'은는':particle==='을/를'||particle==='을'||particle==='를'||particle==='이를'?'을를':'이가';return before+withJosa(nick,pair);});
 }
 t=t.replace(/^[ \t]*(?:#{1,4}[ \t]*)?(?:[🌱🔄🤍📌💡🏠✨\uFE0F][ \t]*)*(?:\*\*)?(?:오늘의?[ \t]*관찰[ \t]*포인트|앞으로[ \t]*(?:함께[ \t]*)?도와줄[ \t]*(?:부분|점)|가정[ \t]*연계(?:[ \t]*(?:활동|안내|홈티))?)(?:\*\*)?[ \t]*(?:(?:[:：])[ \t]*|$)/gm,'');
 t=t.replace(/임을[ \t]+시사합니다(?=[.!?。！？\s]|$)/g,'인 것으로 보여요').replace(/(을|를)[ \t]+시사합니다(?=[.!?。！？\s]|$)/g,'$1 보여줍니다').replace(/시사합니다(?=[.!?。！？\s]|$)/g,'보여줍니다');
 return t.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g,'\n\n').trim();
}
export function finalizeParentMessage(text:string,name:string,style:JournalStyle,child:boolean=true){let t=narrativeParentMessage(text,name,child);if(style==='B'||style==='D')t=t.replace(/\p{Extended_Pictographic}[\uFE0F\u200D]?/gu,'').replace(/[:;]\s*[-~]?\s*[)(]|\^\^/g,'');return t.replace(/[\p{Regional_Indicator}\uFE0F\u200D\u20E3]/gu,style==='B'||style==='D'?'':'$&').replace(/\r\n?/g,'\n').trim();}
const ORDERED_OUTPUT_RULES=`[출력 JSON — 서버가 순서대로 재구성]
JSON 객체 하나만 출력한다. 필드: tags(오늘 실제 활동 태그 1~7개), ordered_units(배열 — 각 항목 {"index":정수,"paragraph":"...","clinical_meaning":"..."}), home_coaching(문자열), clinical_record({"S":"...","O":"...","A":"...","P":"..."} 객체, 네 필드 모두 비어 있지 않은 문자열).
ordered_units는 입력 memo_units와 같은 개수·같은 index·같은 순서로 만든다. 각 단위의 paragraph에는 그 활동의 사실 서술, clinical_meaning에는 전문 설명 2~3문장을 둔다. home_coaching에는 가정 연계와 부모 반응 말 예시를 둔다.`;
const ABA_OUTPUT_RULES=`[출력 JSON — 서버가 3파트 제목으로 조립]
JSON 객체 하나만 출력한다. 필드: tags(오늘 실제 활동 태그 1~7개), ordered_units(배열 — 각 항목 {"index":정수,"paragraph":"...","clinical_meaning":"..."}, 입력 memo_units와 같은 개수·같은 index·같은 순서), home_coaching(문자열), clinical_record({"S":"...","O":"...","A":"...","P":"..."} 객체, 네 필드 모두 비어 있지 않은 문자열).
서버가 ordered_units의 paragraph를 순서대로 이어 붙여 '오늘의 ${JOURNAL_MEMBER_TOKEN}' 파트를, clinical_meaning을 모아 '수업의 의미' 파트를, home_coaching으로 '집에서 함께해 주세요' 파트를 각각의 제목 아래에 배치한다. 첫 제목은 '오늘의 ${JOURNAL_MEMBER_TOKEN}' 형태로 서버가 회원 이름(아동은 친근한 이름)을 자동으로 채운다. 세 파트 제목과 번호(1·2·3, ①②③, •, -)는 JSON 문자열 안에 직접 쓰지 않는다. 단위별 paragraph·clinical_meaning은 이어 붙였을 때 중복이나 어색한 끊김 없이 한 편의 글로 읽히도록 쓴다.`;
export function journalPrompt(style:JournalStyle,track:string,child:boolean){
 if(style==='C')return oralJournalPrompt(child)+`\n\n${ORDERED_OUTPUT_RULES}`;
 const styleBlock=style==='A'?sensoryIntegrationPrompt(child):style==='B'?aquaticRehabPrompt(child):aquaticAbaPrompt(child);
 return SOURCE_FIRST_RULES+`

[대상과 말투]
실제 담당자가 최종 검토할 알림장과 SOAP 초안이다. 이름이 필요하면 입력에 있는 ${JOURNAL_MEMBER_TOKEN} 표기만 그대로 사용한다. 회원 이름·회원이름·친근이름으로 풀어 쓰거나 실제 이름을 추정하지 않는다. ${child?"아동 이름 뒤에 님, 회원님을 절대 붙이지 않는다. 자리표시자 뒤에는 이/가, 은/는, 에게, 도 등 필요한 조사만 붙인다.":"성인은 이름 뒤에 님을 한 번만 붙여 정중하게 부른다."} 보호자 카톡에는 ‘~임을 시사합니다’ 대신 ‘~하는 모습이 보였어요’, ‘~가 필요해 보여요’를 써서 관찰과 해석을 구분한다. ${style==='A'?'다정한 감각통합 문체':style==='B'?'정중하고 이해하기 쉬운 수중재활 문체':'따뜻하고 격려하되 행동의 원인과 결과를 정확히 짚어주는 쉬운 한국어 수중ABA 문체'}를 쓴다. 원문 문장 그대로 복사하는 데 그치지 않고 자연스러운 사실 서술과 전문적 설명 2~3문장으로 충분히 풀어 쓴다. 길어졌다는 이유로 활동을 생략하지 않는다.
[문장 부호]
생성 본문에 직선형·곡선형 작은따옴표를 사용하지 않는다. 실제 직접 인용 대사가 필요한 경우에만 큰따옴표를 사용하고, 일반 활동명이나 강조 문구는 따옴표 없이 적는다. JSON 키와 문자열을 감싸는 큰따옴표는 형식대로 유지한다.
[추가 내용의 구분]
오늘 실제 관찰은 paragraph, 근거 있는 기능 설명과 다음에 살펴볼 방향은 clinical_meaning, 앞으로 해볼 부모 반응 말과 낮은 부담의 가정 연계는 home_coaching에 둔다. 새로 제안한 다음 방향은 확정 치료 계획/이미 수행한 활동이 아니다. 부모에게 제안한 칭찬 멘트는 아이가 실제 말한 발화와 구분한다. 비교 호전은 의무가 아니며 미기록 성공·도구·수치를 생성하지 않는다.
[내부 SOAP]
S는 실제 주관적 호소·발화, O는 실제 관찰·측정, A는 신중한 임상적 해석과 한계, P는 다음 관찰 방향/가정 코칭 제안과 실제 합의 계획을 구분한다. 카톡에 붙인 일반 기능 설명을 실제 측정 성과로 O에 옮기지 않는다. 계획/목표를 수행 결과로 바꾸지 않는다.
[안전]
통증·사레·호흡 변화·의식 변화·명시적 금기를 삭제하거나 긍정적 성과로 바꾸지 않는다. 무감독 물놀이·잠수·숨참기·강한 압박·도수 조작·구강/연하 가정 실습·통증 참기·약물 처방을 새로 권하지 않는다. 연하 식이 질감·자세·횟수·도구 압력을 임의 처방하지 않는다. 해당 제한이 있으면 편안한 의사소통/칭찬 멘트와 담당자 개별 계획 확인에 초점을 둔다.
[태그]
오늘 실제 활동만 1~7개를 선택한다. 임상 기능 설명·다음 계획·새 가정 제안으로 오늘 활동 태그를 늘리지 않는다. 표준 태그: ${STANDARD_TAGS.join(', ')}.
${styleBlock}
${aquaticParentRules3908(child)}
${style==='D'?ABA_OUTPUT_RULES:ORDERED_OUTPUT_RULES}`;
}
