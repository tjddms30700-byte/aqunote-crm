// Run: NODE_PATH=<repo>/node_modules AQSRV_DIR=<compiled dir> node verification/test_journal_server_v3950.cjs
const assert=require('assert/strict');
const path=process.env.AQSRV_DIR||'/workspace/tmp/aqsrv';
const {NextRequest}=require('next/server');
process.env.NEXT_PUBLIC_SUPABASE_URL='https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='anon';
const supa=require('@supabase/supabase-js');
let dbMock=null;
supa.createClient=()=>dbMock;
const avail=require(path+'/journalAvailability.js');
let genImpl=null,genCalls=[];
avail.generateJournalUpstream=async(system,input,signal,deadline,onAttempt,opts)=>{genCalls.push({system,opts});return genImpl(genCalls.length,system,input);};
const {handleAiJournal}=require(path+'/aiJournalServer.js');

const body={member_id:'11111111-1111-4111-8111-111111111111',date:'2026-12-18',time:'17:00',style:'D',memo:'발차기 3회를 했어요.',consent:true,save_key:'22222222-2222-4222-8222-222222222222'};
const req=()=>new NextRequest('http://localhost/api/ai?action=journal',{method:'POST',headers:{authorization:'Bearer tok','content-type':'application/json'},body:JSON.stringify(body)});
const makeDb=(over={})=>({auth:{getUser:async()=>({data:{user:{id:'u'}},error:null})},rpc:async(name,args)=>{if(over[name])return over[name](args);if(name==='ai_journal_context')return {data:{member_name:'김하은',member_type:'child',track:'aqua',history:[]}};if(name==='journal_single_flow_3925')return {data:{session_id:'s1',raw_memo:args.p_source},error:null};if(name==='ai_journal_claim')return {error:null};return {data:null,error:null};}});
const valid=JSON.stringify({tags:['수중보행'],ordered_units:[{index:0,paragraph:'발차기 3회를 했어요.',clinical_meaning:'하지 근력을 연습했어요.'}],home_coaching:'집에서 한 발 서기',clinical_record:{S:'미기록.',O:'발차기 3회',A:'근력 연습 중',P:'리듬 확인'}});
const okData={choices:[{finish_reason:'stop',message:{content:valid}}]};
let n=0;const ok=(name)=>console.log('PASS',++n,name);

(async()=>{
 // 1) parse failure -> 1 corrective retry inside same request
 dbMock=makeDb();genCalls=[];
 genImpl=(i)=>i===1?{provider:'openai',data:{choices:[{finish_reason:'stop',message:{content:'설명 문장만 있고 JSON 없음'}}]}}:{provider:'openai',data:okData};
 let res=await handleAiJournal(req());
 let out=await res.json();
 assert.equal(res.status,200,JSON.stringify(out));
 assert.equal(genCalls.length,2);
 assert.ok(genCalls[1].system.includes('자동 보정 요청'));
 assert.deepEqual(genCalls[1].opts,{onlyProvider:'openai'});
 assert.ok(out.parent_message.includes('발차기 3회'));
 assert.ok(out.parent_message.startsWith('오늘의 하은이\n')&&out.parent_message.includes('수업의 의미')&&out.parent_message.includes('집에서 함께해 주세요'));
 assert.equal(out.parent_message.includes('{{MEMBER_NAME}}'),false);
 assert.ok(out.auto_saved);
 ok('server corrective retry after JSON parse error');

 // 2) AI_LOCAL_QUOTA: recheck once then 429 with reason
 let claimCalls=0;
 dbMock=makeDb({ai_journal_claim:()=>{claimCalls++;return {error:{code:'P0001',message:'hourly limit 5 exceeded for member'}};}});
 genCalls=[];genImpl=()=>({provider:'openai',data:okData});
 const t0=Date.now();res=await handleAiJournal(req());out=await res.json();
 assert.equal(res.status,429);assert.equal(out.code,'AI_LOCAL_QUOTA');assert.ok(out.error.includes('사유: hourly limit 5 exceeded'));assert.equal(claimCalls,2);assert.ok(Date.now()-t0>=1100);
 ok('quota failure rechecked once and reported with reason');

 // 3) style D CHECK constraint: checkpoint + result save fallback to B
 let flowCalls=[];let claimOk=0;
 dbMock=makeDb({ai_journal_claim:()=>({error:null}),journal_single_flow_3925:(a)=>{flowCalls.push(a.p_style);if(a.p_style==='D')return {error:{code:'23514',message:'new row violates check constraint "sessions_style_check"'}};return {data:{session_id:'s1',raw_memo:a.p_source},error:null};}});
 genCalls=[];genImpl=()=>({provider:'openai',data:okData});
 res=await handleAiJournal(req());out=await res.json();
 assert.equal(res.status,200,JSON.stringify(out));
 assert.deepEqual(flowCalls,['D','B','D','B']);
 assert.ok(out.quality.warnings.some(w=>w.includes('수중재활(B) 코드로 저장')));
 ok('style D constraint fallback to B on checkpoint and result save');

 // 3-b) style D Korean custom RPC exception (P0001 '원문 저장 정보를 확인해주세요.'): fallback to B, prompt stays D
 flowCalls=[];
 dbMock=makeDb({ai_journal_claim:()=>({error:null}),journal_single_flow_3925:(a)=>{flowCalls.push(a.p_style);if(a.p_style==='D')return {error:{code:'P0001',message:'원문 저장 정보를 확인해주세요.'}};return {data:{session_id:'s1',raw_memo:a.p_source},error:null};}});
 genCalls=[];genImpl=()=>({provider:'openai',data:okData});
 res=await handleAiJournal(req());out=await res.json();
 assert.equal(res.status,200,JSON.stringify(out));
 assert.deepEqual(flowCalls,['D','B','D','B']);
 assert.ok(out.quality.warnings.some(w=>w.includes('수중재활(B) 코드로 저장')));
 assert.ok(genCalls[0].system.includes('ABC 분석')&&genCalls[0].system.includes('과제분석'));
 ok('Korean custom style exception falls back to B while prompt stays ABA(D)');

 // 3-c) unrelated Korean error must not fall back to B
 flowCalls=[];
 dbMock=makeDb({journal_single_flow_3925:(a)=>{flowCalls.push(a.p_style);return {error:{code:'P0001',message:'로그인이 만료되었습니다. 다시 로그인해주세요.'}};}});
 genCalls=[];genImpl=()=>({provider:'openai',data:okData});
 res=await handleAiJournal(req());out=await res.json();
 assert.equal(res.status,503);assert.equal(out.code,'AI_SOURCE_SAVE');assert.deepEqual(flowCalls,['D']);assert.equal(genCalls.length,0);
 ok('non-style Korean error does not trigger B fallback');

 // 3-d) Korean memo-length error must not fall back to B
 flowCalls=[];
 dbMock=makeDb({journal_single_flow_3925:(a)=>{flowCalls.push(a.p_style);return {error:{code:'P0001',message:'메모 길이가 4000자를 초과했습니다.'}};}});
 genCalls=[];genImpl=()=>({provider:'openai',data:okData});
 res=await handleAiJournal(req());out=await res.json();
 assert.equal(res.status,503);assert.equal(out.code,'AI_SOURCE_SAVE');assert.deepEqual(flowCalls,['D']);
 ok('memo length error does not trigger B fallback');

 // 4) refusal -> immediate fail, no retry
 dbMock=makeDb();genCalls=[];genImpl=()=>({provider:'openai',data:{choices:[{finish_reason:'stop',message:{refusal:'no',content:null}}]}});
 res=await handleAiJournal(req());out=await res.json();
 assert.equal(res.status,502);assert.equal(out.code,'AI_RESPONSE_BLOCKED');assert.equal(genCalls.length,1);
 ok('refusal blocked without retry');

 // 5) truncated -> corrective retry with brevity hint
 dbMock=makeDb();genCalls=[];
 genImpl=(i)=>i===1?{provider:'openai',data:{choices:[{finish_reason:'length',message:{content:'{"part":'}}]}}:{provider:'openai',data:okData};
 res=await handleAiJournal(req());out=await res.json();
 assert.equal(res.status,200,JSON.stringify(out));assert.equal(genCalls.length,2);assert.ok(genCalls[1].system.includes('간결'));
 ok('truncated response corrected with concise retry');

 // 6) wrong style rejected 400
 const bad=JSON.parse(JSON.stringify(body));bad.style='E';
 const rq=new NextRequest('http://localhost/api/ai?action=journal',{method:'POST',headers:{authorization:'Bearer tok','content-type':'application/json'},body:JSON.stringify(bad)});
 res=await handleAiJournal(rq);assert.equal(res.status,400);
 ok('invalid style rejected');

 console.log('ALL OK',n);
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
