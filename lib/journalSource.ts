// Preserve generated narrative. Missing literal wording becomes a visible review notice, not a discarded draft.
import {JOURNAL_GENERATION_SCHEMA,JOURNAL_MEMBER_TOKEN,JournalFormatError,decodeJournalJson,normalizeSoapDetailed,normalizeTags,fallbackTags,type JournalResult,type JournalStyle} from './aiJournal';
import {quantities,plainNumbers} from './journalQuantities';
export {SOURCE_FIRST_RULES} from './journalOrderPrompt';
export const ORDERED_JOURNAL_SCHEMA={type:'object',additionalProperties:false,properties:{tags:JOURNAL_GENERATION_SCHEMA.properties.tags,ordered_units:{type:'array',minItems:1,maxItems:80,items:{type:'object',additionalProperties:false,properties:{index:{type:'integer'},paragraph:{type:'string'},clinical_meaning:{type:'string'}},required:['index','paragraph','clinical_meaning']}},home_coaching:{type:'string'},clinical_record:JOURNAL_GENERATION_SCHEMA.properties.clinical_record},required:['tags','ordered_units','home_coaching','clinical_record']};
export type MemoUnit={index:number;text:string};
export function memoUnits(raw:string):MemoUnit[]{const parts=raw.replace(/\r\n?/g,'\n').split(/\n[ \t]*\n+/).filter(x=>x.trim());if(parts.length>80)throw new JournalFormatError('AI_MEMO_UNITS','입력 문단이 80개를 초과합니다. 원문은 유지됩니다.');return parts.map((text,index)=>({index,text}));}
export function correctMemoTypos(text:string){return text.replace(/주숭재활/g,'수중재활').replace(/이가에게/g,'이에게');}
const compact=(s:string)=>s.normalize('NFC').replace(/\s+/g,'');
const quotes=(t:string)=>Array.from(t.matchAll(/["“]([^"”]+)["”]/g),x=>x[1]);
const FACT_ANCHORS=['발차기','팔 젓기','오른팔','왼팔','감각패드','퍼즐','탑 쌓기','마리오','돌고래','튜브','바다동물','바구니','분류','잠수','양손','물안경 없이','머리 감기','샤워','재도전'];
const ALIASES:Record<string,string[]>={'팔 젓기':['팔을 젓','팔 젓기','팔젓기'],'탑 쌓기':['탑을 쌓','탑 쌓기','탑쌓기'],'분류':['분류','나누어 담','구분해','종류별'],'양손':['양손','두 손'],'물안경 없이':['물안경 없이','물안경을 쓰지 않','물안경도 없이'],'머리 감기':['머리 감기','머리를 감','머리도 감'],'재도전':['재도전','다시 시도','다시 해']};
function anchorPosition(text:string,anchor:string){const found=(ALIASES[anchor]||[anchor]).map(a=>compact(text).indexOf(compact(a))).filter(i=>i>=0);return found.length?Math.min(...found):-1;}
function fail(code:string,message:string):never{throw new JournalFormatError(code,message+' 원문과 기존 초안은 유지되며, 기본 문구로 되돌리지 않았어요.');}
type OrderedEntry={index:number|null;paragraph:string;clinical_meaning:string};
function normalizeEntries(value:any[],warnings:string[]):OrderedEntry[]{
 let repaired=0;
 const entries=value.map((v:any):OrderedEntry=>{
  if(typeof v==='string')return {index:null,paragraph:v,clinical_meaning:''};
  if(v&&typeof v==='object'&&!Array.isArray(v)){
   const idx=Number.isInteger(v.index)?v.index:typeof v.index==='string'&&/^\d+$/.test(v.index)?Number(v.index):null;
   const paragraph=typeof v.paragraph==='string'?v.paragraph:typeof v.text==='string'?v.text:typeof v.content==='string'?v.content:'';
   let meaning='';
   if(typeof v.clinical_meaning==='string')meaning=v.clinical_meaning;
   else if(v.clinical_meaning!=null)meaning=typeof v.clinical_meaning==='object'?Object.values(v.clinical_meaning as Record<string,unknown>).filter(x=>typeof x==='string').join(' '):String(v.clinical_meaning);
   if(typeof v.paragraph!=='string'||typeof v.clinical_meaning!=='string')repaired++;
   return {index:idx,paragraph,clinical_meaning:meaning};
  }
  repaired++;
  return {index:null,paragraph:'',clinical_meaning:''};
 });
 if(repaired)warnings.push(`활동 항목 ${repaired}개의 형식이 달라 서버에서 호환 정리했어요. 원문과 대조해주세요.`);
 return entries;
}
// 문단 수·index가 어긋나도 생성문을 버리지 않고 index/위치 기준으로 병합·배분한다. 비는 문단은 원문을 그대로 남긴다.
function alignEntries(entries:OrderedEntry[],units:MemoUnit[],warnings:string[]){
 const n=units.length,m=entries.length;
 const out=units.map(()=>({paragraph:'',meaning:'',fromModel:false}));
 if(!m)return out;
 const validIndex=m>0&&entries.every(e=>e.index!=null&&e.index>=0&&e.index<n);
 const uniqueIndex=validIndex&&new Set(entries.map(e=>e.index)).size===m;
 if(m!==n)warnings.push(`AI 응답의 활동 문단 수(${m})가 입력 문단 수(${n})와 달라 서버에서 ${m>n?'병합':'재배분'}해 살렸어요. 원문과 대조해주세요.`);
 if(validIndex&&m===n&&entries.some((e,i)=>e.index!==i))warnings.push('활동 단위를 index 기준으로 순서대로 재정렬했어요. 원문 순서와 대조해주세요.');
 let mapIdx:(j:number)=>number;
 if(uniqueIndex)mapIdx=j=>entries[j].index as number;
 else if(m===n)mapIdx=j=>j;
 else if(m>n)mapIdx=j=>Math.min(n-1,Math.floor(j*n/m));
 else mapIdx=j=>m===1?0:Math.round(j*(n-1)/(m-1));
 const grouped=out.map(()=>[] as OrderedEntry[]);
 const keyed=entries.map((e,j)=>({e,j}));
 if(uniqueIndex)keyed.sort((a,b)=>(a.e.index as number)-(b.e.index as number));
 for(const {e,j} of keyed){
  const k=uniqueIndex?(e.index as number):Math.max(0,Math.min(n-1,mapIdx(j)));
  grouped[k].push(e);
 }
 grouped.forEach((g,i)=>{
  const paragraph=g.map(e=>e.paragraph.trim()).filter(Boolean).join(' ');
  const meaning=g.map(e=>e.clinical_meaning.trim()).filter(Boolean).join(' ');
  if(paragraph){out[i]={paragraph,meaning,fromModel:true};return;}
  out[i]={paragraph:correctMemoTypos(units[i].text),meaning:'',fromModel:false};
  warnings.push(`${i+1}번째 문단: AI 문장이 비어 있어 원문을 그대로 반영했어요. 확인해 주세요.`);
 });
 return out;
}
// 첫 파트 제목은 토큰형으로 두고, 서버 finalizeParentMessage→narrativeParentMessage→restoreJournalName이
// 아동은 친근이름(박지훈→지훈이), 성인은 이름(님)으로 채운다.
export const ABA_PARENT_SECTIONS=[`오늘의 ${JOURNAL_MEMBER_TOKEN}`,'수업의 의미','집에서 함께해 주세요'] as const;
// 경고 문구용 표시 이름(토큰은 실제 이름으로 바뀌므로 화면에는 읽기 쉬운 말로 보여준다).
const ABA_SECTION_WARNING_LABELS=['오늘의 회원 이름','수업의 의미','집에서 함께해 주세요'] as const;
// 보호자 카톡(D 수중ABA)에서만 쓰는 언어 점검 — 초안을 버리지 않고 검토 경고만 남긴다.
const ABA_PARENT_JARGON=/(?:ABC(?:\s*분석)?|antecedent|consequence|task\s+analysis|prompt(?:ing)?|fading|DRA|DRI|DRO|FCT|mands?|reinforcement|tokens?|maintenance|generalization|response\s+latency)(?![A-Za-z])|촉구|과제\s*분석|정적\s*강화|행동\s*기능|대체\s*행동|선행\s*사건|후속\s*결과|반응\s*지연|일반화/i;
// 모델이 제목을 직접 적었더라도 파트 안에 중복 제목이 남지 않게 시작 줄의 제목만 걷어낸다.
// 고정 제목('수업의 의미'·'집에서 함께해 주세요')은 ABA_PARENT_SECTIONS에서, 첫 파트 제목은
// 토큰형('오늘의 {{MEMBER_NAME}}')·친근이름형('오늘의 지훈이'·'오늘의 지훈님')·옛 제목('오늘의 모습')까지 함께 걷어낸다.
const ABA_SECTION_TITLE_PATTERNS:RegExp[]=[
 ...ABA_PARENT_SECTIONS.slice(1).map(title=>{
  const escaped=title.split(/\s+/).map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('[ \\t]*');
  return new RegExp('^[ \\t]*(?:#{1,4}[ \\t]*)?(?:\\[|【)?[ \\t]*(?:\\*\\*)?[ \\t]*'+escaped+'[ \\t]*(?:\\*\\*)?[ \\t]*(?:\\]|】)?[ \\t]*(?:[:：][ \\t]*|[ \\t]*(?![가-힣]))','gm');
 }),
 /^[ \t]*(?:#{1,4}[ \t]*)?(?:\[|【)?[ \t]*(?:\*\*)?[ \t]*오늘의[ \t]*(?:\{\{[ \t]*MEMBER_NAME[ \t]*\}\}|\{[ \t]*(?:회원[ \t]*(?:이름|명)|친근[ \t]*이름)[ \t]*\}|모습|회원|아이|[가-힣]{1,4}(?:이님|님|이))(?:[ \t]*님)?(?![가-힣])[ \t]*(?:\*\*)?[ \t]*(?:\]|】)?[ \t]*(?:[:：][ \t]*|[ \t]*(?![가-힣]))/gmi,
 /^[ \t]*(?:#{1,4}[ \t]*)?(?:\[|【)?[ \t]*(?:\*\*)?[ \t]*오늘의[ \t]*[가-힣]{2,4}[ \t]*(?:\*\*)?[ \t]*(?:\]|】)?[ \t]*(?=\n|$)/gm
];
function cleanAbaSection(text:string){
 let t=text.replace(/\r\n?/g,'\n').trim();
 if(!t)return '';
 for(const re of ABA_SECTION_TITLE_PATTERNS)t=t.replace(re,'');
 return t.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g,'\n\n').trim();
}
function assembleAbaParent(facts:string[],meanings:string[],home:string,warnings:string[]){
 const today=cleanAbaSection(facts.filter(Boolean).join(' '));
 const meaning=cleanAbaSection(meanings.filter(Boolean).join(' '));
 const homeText=cleanAbaSection(home);
 const parts:string[]=[];
 if(today)parts.push(`${ABA_PARENT_SECTIONS[0]}\n${today}`);else warnings.push(`수중ABA 보호자 카톡의 "${ABA_SECTION_WARNING_LABELS[0]}" 파트 내용이 비어 있어요. 확인해 주세요.`);
 if(meaning)parts.push(`${ABA_PARENT_SECTIONS[1]}\n${meaning}`);else warnings.push(`수중ABA 보호자 카톡의 "${ABA_SECTION_WARNING_LABELS[1]}" 파트 내용이 비어 있어요. 확인해 주세요.`);
 if(homeText)parts.push(`${ABA_PARENT_SECTIONS[2]}\n${homeText}`);else warnings.push(`수중ABA 보호자 카톡의 "${ABA_SECTION_WARNING_LABELS[2]}" 파트 내용이 비어 있어요. 확인해 주세요.`);
 const parent=parts.join('\n\n');
 if(meaning&&meaning.split(/(?<=[.!?。])\s+|\n+/).filter(Boolean).length<2)warnings.push('수중ABA 보호자 카톡의 "수업의 의미" 파트가 짧아요. 해석을 2문장 이상으로 충분히 담았는지 검토해 주세요.');
 const jargon=parent.match(ABA_PARENT_JARGON);
 if(jargon)warnings.push(`보호자 카톡에 ABA 전문용어('${jargon[0]}')가 보여요. 보호자가 이해하기 쉬운 한국어로 다듬어 주세요.`);
 return parent;
}
export function reconstructOrderedParent(value:any,units:MemoUnit[],home:unknown='',opts:{style?:JournalStyle}={}){
 if(!Array.isArray(value)||!value.length)fail('AI_ACTIVITY_OMISSION','AI 응답의 활동 단위 개수가 입력과 다릅니다.');
 if(!units.length)fail('AI_MEMO_UNITS','입력 문단이 비어 있습니다.');
 const warnings:string[]=[];
 const entries=normalizeEntries(value,warnings);
 const aligned=alignEntries(entries,units,warnings);
 const allNumbers=new Set(units.flatMap(u=>[...plainNumbers(u.text),...quantities(u.text).map(q=>String(q.value))]));
 const facts:string[]=[],meanings:string[]=[];
 const paragraphs=aligned.map((a,i)=>{
  const source=correctMemoTypos(units[i].text),fact=a.paragraph.trim()||source,meaning=a.meaning.trim();
  if(/완치|치료 효과가 입증|반드시 (?:좋아|향상)|확실히 (?:향상|개선)/.test(fact+' '+meaning))fail('AI_EFFECT_ASSERTION','근거 없는 치료 효과 단정이 포함되어 있습니다.');
  facts.push(fact);meanings.push(meaning);
  if(!a.fromModel)return fact;
  const expected=quantities(source),actual=quantities(fact);const expectedKeys=new Set(expected.map(q=>q.key)),actualKeys=new Set(actual.map(q=>q.key));
  for(const q of actual){
   if(expectedKeys.has(q.key))continue;
   const sameKind=expected.filter(e=>e.kind===q.kind);
   if(sameKind.length){warnings.push(`${i+1}번째 문단: 입력한 수치와 다른 값('${q.raw}')이 보여요. 원문 표기와 대조해 주세요.`);continue;}
   if(expected.some(e=>e.value===q.value&&e.kind!==q.kind)){warnings.push(`${i+1}번째 문단: 입력한 측정값의 단위가 '${q.raw}'로 바뀌었어요. 대조해 주세요.`);continue;}
   if(!allNumbers.has(String(q.value))){warnings.push(`${i+1}번째 문단: 입력하지 않은 수치 '${q.raw}'가 보여요. 사실인지 확인해 주세요.`);continue;}
   warnings.push(`${i+1}번째 문단: '${q.raw}'가 원문의 관찰과 같은 의미인지 확인해 주세요.`);
  }
  for(const q of expected)if(!actualKeys.has(q.key))warnings.push(`${i+1}번째 문단: 원문의 '${q.raw}'가 생성문에 반영됐는지 확인해 주세요. 생성문은 유지했습니다.`);
  const factNumbers=new Set([...plainNumbers(fact),...actual.map(q=>String(q.value))]);
  for(const n of plainNumbers(source))if(!factNumbers.has(n)&&!expected.some(q=>actualKeys.has(q.key)))warnings.push(`${i+1}번째 문단: 원문 숫자 '${n}'의 반영을 확인해 주세요. 생성을 중단하지 않았습니다.`);
  const coveredTokens=new Set(actual.flatMap(q=>plainNumbers(q.raw)));
  for(const n of plainNumbers(fact))if(!coveredTokens.has(n)&&!allNumbers.has(n))warnings.push(`${i+1}번째 문단: 생성문 숫자 '${n}'가 관찰 수치인지 설명용 표현인지 대조해 주세요.`);
  for(const q of quotes(source))if(!compact(fact).includes(compact(q)))warnings.push(`${i+1}번째 문단: 아이의 실제 발화 "${q}"가 그대로 담겼는지 확인해 주세요.`);
  const found=FACT_ANCHORS.filter(a2=>compact(source).includes(compact(a2)));let prev=-1;
  for(const anchor of found.sort((a2,b2)=>compact(source).indexOf(compact(a2))-compact(source).indexOf(compact(b2)))){
   const index=anchorPosition(fact,anchor);
   if(index<0){warnings.push(`${i+1}번째 문단: '${anchor}' 활동·교구가 다른 표현으로 풀렸거나 누락됐는지 원문과 대조해 주세요.`);continue;}
   if(index<prev)warnings.push(`${i+1}번째 문단: 활동 표현의 순서가 달라 보입니다. 원문 순서와 대조해 주세요.`);
   prev=Math.max(prev,index);
  }
  for(const q of quantities(meaning))if(!allNumbers.has(String(q.value)))warnings.push(`${i+1}번째 전문 설명: '${q.raw}'가 새로운 관찰 사실로 작성되지 않았는지 확인해 주세요.`);
  if(opts.style!=='D'&&found.length&&meaning&&meaning.split(/(?<=[.!?。])\s+|\n+/).filter(Boolean).length<2)warnings.push(`${i+1}번째 활동의 전문 설명이 짧아요. 2~3문장인지 검토해 주세요.`);
  return fact+(meaning?'\n\n'+meaning:'');
 });
 let homeText='';
 if(typeof home==='string')homeText=home.trim();
 else if(home!=null){
  warnings.push('가정 코칭 형식을 서버에서 문자열로 정리했어요. 확인해 주세요.');
  if(Array.isArray(home))homeText=home.filter(x=>typeof x==='string').join('\n').trim();
  else if(typeof home==='object')homeText=Object.values(home as Record<string,unknown>).filter(x=>typeof x==='string').join(' ').trim();
  else homeText=String(home).trim();
 }
 const parent=opts.style==='D'?assembleAbaParent(facts,meanings,homeText,warnings):paragraphs.join('\n\n')+(homeText?'\n\n'+homeText:'');
 if(parent.length>100000)fail('AI_FORMAT_LENGTH','카톡이 기술적 저장 상한 100,000자를 초과했습니다. 자동으로 자르거나 원문으로 대체하지 않았습니다.');
 return {parent,fallback:0,warnings:Array.from(new Set(warnings))};
}
export function parseOrderedJournal(text:string,units:MemoUnit[],opts:{style?:JournalStyle}={}):JournalResult & {source_coverage:{units:number;restored_paragraphs:number;mode:string};expansion_warnings:string[]}{
 let x:any;try{x=decodeJournalJson(text);}catch(e){if(e instanceof JournalFormatError)throw e;throw new JournalFormatError('AI_JSON_PARSE','AI 답변 형식을 읽지 못했습니다. 원문과 기존 초안은 유지됩니다.');}
 if(!x||typeof x!=='object'||Array.isArray(x))throw new JournalFormatError('AI_GENERATION_SCHEMA','AI가 정해진 일지 데이터 구조를 반환하지 않았습니다. 초안을 저장하지 않았습니다.');
 const warnings:string[]=[];
 let parent='';
 if(Array.isArray(x.ordered_units)&&x.ordered_units.length){
  const assembled=reconstructOrderedParent(x.ordered_units,units,x.home_coaching,{style:opts.style});
  parent=assembled.parent;warnings.push(...assembled.warnings);
 }else if(typeof x.parent_message==='string'&&x.parent_message.trim()){
  const home=typeof x.home_coaching==='string'&&x.home_coaching.trim()?'\n\n'+x.home_coaching.trim():'';
  parent=x.parent_message.trim()+home;
  warnings.push('활동별 문단 형식이 아닌 전체 문안으로 와서 그대로 살렸어요. 원문과 대조해 주세요.');
 }else{
  fail('AI_ACTIVITY_OMISSION','AI 응답의 활동 단위 개수가 입력과 다릅니다.');
 }
 const soap=normalizeSoapDetailed(x.clinical_record);
 warnings.push(...soap.warnings);
 let tags=normalizeTags(x.tags).tags;
 if(!tags.length){tags=fallbackTags(parent+' '+soap.text,opts.style);warnings.push('활동 태그가 비어 있어 생성문에서 표준 태그를 자동 선택했어요. 확인해 주세요.');}
 const result:JournalResult={tags,parent_message:parent.trim(),clinical_record:soap.text,...(Array.isArray(x.session_components)?{session_components:x.session_components as {kind:string;duration_minutes:number|null}[]}:{})};
 return {...result,source_coverage:{units:units.length,restored_paragraphs:0,mode:'ordered-draft-review-required'},expansion_warnings:Array.from(new Set(warnings))};
}
