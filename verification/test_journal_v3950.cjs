// Run: AQTEST_DIR=<compiled lib dir> node verification/test_journal_v3950.cjs
const assert=require('assert/strict');
const base=process.env.AQTEST_DIR||__dirname;
const J=require(base+'/aiJournal.js');
const S=require(base+'/journalSource.js');
const A=require(base+'/journalAvailability.js');
let n=0;const ok=(name,fn)=>{fn();console.log('PASS',++n,name)};

// --- decodeJournalJson
ok('loose json with prose+fence',()=>{const v=J.decodeJournalJson('설명\n```json\n{"a":1,}\n```');assert.deepEqual(v,{a:1})});
ok('loose json with surrounding text',()=>{const v=J.decodeJournalJson('결과: {"a":[1,2],} 끝');assert.deepEqual(v,{a:[1,2]})});

// --- prompts
const pA=J.journalPrompt('A','aqua',true),pB=J.journalPrompt('B','aqua',true),pC=J.journalPrompt('C','aqua',true),pD=J.journalPrompt('D','aqua',true);
ok('style A prompt sensory integration',()=>{assert.ok(pA.includes('전정감각')&&pA.includes('고유수용감각')&&pA.includes('놀이 주도성')&&pA.includes('감각 방어'))});
ok('style B prompt rehab biomechanics',()=>{assert.ok(pB.includes('생체역학')&&pB.includes('관절가동범위(ROM)')&&pB.includes('운동 기획(Motor Planning)')&&pB.includes('체간·코어 안정화'))});
ok('style D prompt ABA',()=>{assert.ok(pD.includes('ABC 분석')&&pD.includes('과제분석(Task Analysis)')&&pD.includes('촉구 소거(Prompt Fading)')&&pD.includes('DRA')&&pD.includes('FCT')&&pD.includes('일반화(Generalization')&&pD.includes('반응 지연(response latency)'))});
ok('style D keeps SOURCE_FIRST_RULES and parent rules',()=>{assert.ok(pD.includes('절대 규칙')&&pD.includes('물 효과는 본문 전체에서 최대 1회')&&pD.includes('ordered_units'))});
ok('style C uses oral prompt + ordered contract',()=>{assert.ok(pC.includes('연하재활')&&pC.includes('ordered_units'))});
ok('styles differ',()=>{assert.notEqual(pA,pB);assert.notEqual(pB,pD)});
ok('JOURNAL_STYLES includes D label',()=>{assert.equal(J.JOURNAL_STYLES.find(x=>x.value==='D').label,'🧩 수중ABA형 (행동분석·전문)')});
ok('style helpers',()=>{assert.equal(J.storedStyleFallback('D'),'B');assert.equal(J.isJournalStyle('D'),true);assert.equal(J.isJournalStyle('X'),false);assert.equal(J.isStyleConstraintError({code:'23514'}),true);assert.equal(J.isStyleConstraintError({message:'violates check constraint "x_style_check"'}),true);assert.equal(J.isStyleConstraintError({code:'42501',message:'permission denied'}),false)});
ok('style constraint recognizes Korean custom RPC exceptions',()=>{for(const message of ['원문 저장 정보를 확인해주세요.','저장 정보를 확인해주세요.','문체 정보를 확인해주세요.','문체 값이 올바르지 않습니다.','p_style 값이 허용되지 않았습니다.'])assert.equal(J.isStyleConstraintError({code:'P0001',message}),true,message)});
ok('style constraint ignores unrelated Korean errors',()=>{for(const message of ['로그인이 만료되었습니다. 다시 로그인해주세요.','권한이 없습니다.','메모 길이는 4000자를 초과할 수 없습니다.','원문 저장 중 알 수 없는 오류가 발생했습니다.'])assert.equal(J.isStyleConstraintError({code:'P0001',message}),false,message)});
ok('finalizeParentMessage strips emoji for D',()=>{assert.equal(J.finalizeParentMessage('오늘 😊 수업 잘했어요 ✨','김하은','D',true).includes('😊'),false)});

// --- normalizeSoapDetailed
ok('soap object all present',()=>{const r=J.normalizeSoapDetailed({S:'s',O:'o',A:'a',P:'p'});assert.equal(r.text,'S: s\nO: o\nA: a\nP: p');assert.equal(r.warnings.length,0)});
ok('soap object missing field salvaged with warning',()=>{const r=J.normalizeSoapDetailed({S:'s',O:'o',A:'a'});assert.ok(r.text.includes('P: 미기록.'));assert.equal(r.warnings.length,1)});
ok('soap string parsed',()=>{const r=J.normalizeSoapDetailed('S: 아픔 없음\nO: 3회 수행\nA: 안정적\nP: 리듬 연습');assert.equal(r.text,'S: 아픔 없음\nO: 3회 수행\nA: 안정적\nP: 리듬 연습')});
ok('soap string missing section salvaged',()=>{const r=J.normalizeSoapDetailed('S: 좋음\nO: 수행\nA: 해석');assert.ok(r.text.includes('P: 미기록.'));assert.ok(r.warnings.length>0)});
ok('soap string with no headers throws retryable code',()=>{assert.throws(()=>J.normalizeSoapDetailed('오늘 열심히 했어요'),e=>e.code==='AI_FORMAT_SOAP')});
ok('soap missing entirely throws schema code',()=>{assert.throws(()=>J.normalizeSoapDetailed(undefined),e=>e.code==='AI_GENERATION_SCHEMA')});
ok('soap markdown headers parsed loosely',()=>{const r=J.normalizeSoapDetailed('**S:** 좋음\n**O:** 수행\n**A:** 해석\n**P:** 계획');assert.ok(r.text.includes('S: 좋음'))});

// --- reconstructOrderedParent / parseOrderedJournal
const units=S.memoUnits('발차기 3회를 했어요.\n\n감각패드 위를 걸었어요.');
const good={tags:['수중보행','근력 강화 운동'],ordered_units:[{index:0,paragraph:'발차기 3회를 했어요.',clinical_meaning:'하지 근력을 연습했어요. 다음에는 리듬을 살펴봐요.'},{index:1,paragraph:'감각패드 위를 걸었어요.',clinical_meaning:'발바닥 촉각을 느꼈어요. 다음에는 속도를 조절해 봐요.'}],home_coaching:'집에서도 한 발 서기를 해보세요.',clinical_record:{S:'미기록.',O:'발차기 3회, 감각패드 보행',A:'하지 근력 연습 중',P:'리듬 확인'}};
ok('good ordered parse',()=>{const r=S.parseOrderedJournal(JSON.stringify(good),units,{style:'B'});assert.ok(r.parent_message.startsWith('발차기 3회를 했어요.'));assert.ok(r.parent_message.includes('집에서도'));assert.equal(r.tags.length,2);assert.equal(r.expansion_warnings.length,0)});
ok('more entries than units merged not thrown',()=>{const x={...good,ordered_units:[{index:0,paragraph:'발차기 3회.',clinical_meaning:'a. b.'},{index:1,paragraph:'감각패드 왼발.',clinical_meaning:'c. d.'},{index:1,paragraph:'감각패드 오른발.',clinical_meaning:'e. f.'}]};const r=S.parseOrderedJournal(JSON.stringify(x),units);assert.ok(r.parent_message.includes('왼발')&&r.parent_message.includes('오른발'));assert.ok(r.expansion_warnings.some(w=>w.includes('문단 수'))) });
ok('fewer entries than units fills source not thrown',()=>{const x={...good,ordered_units:[{index:0,paragraph:'발차기 3회를 했어요.',clinical_meaning:'a. b.'}]};const r=S.parseOrderedJournal(JSON.stringify(x),units);assert.ok(r.parent_message.includes('감각패드 위를 걸었어요.'));assert.ok(r.expansion_warnings.some(w=>w.includes('원문을 그대로'))) });
ok('out of order index sorted with warning',()=>{const x={...good,ordered_units:[good.ordered_units[1],good.ordered_units[0]]};const r=S.parseOrderedJournal(JSON.stringify(x),units);assert.ok(r.parent_message.indexOf('발차기')<r.parent_message.indexOf('감각패드'));assert.ok(r.expansion_warnings.some(w=>w.includes('재정렬')))});
ok('quote omission becomes warning',()=>{const u=S.memoUnits('보드 잡고 "또 해!"라고 말했어요.');const x={...good,ordered_units:[{index:0,paragraph:'보드를 잡고 다시 해보았어요.',clinical_meaning:'도전했어요. 좋았어요.'}],tags:['물 적응·호흡 조절']};const r=S.parseOrderedJournal(JSON.stringify(x),u);assert.ok(r.expansion_warnings.some(w=>w.includes('발화')))});
ok('measure change/invented becomes warning',()=>{const u=S.memoUnits('보행 거리 10m, 발차기 3회, 무게 7kg');const x={...good,ordered_units:[{index:0,paragraph:'보행 거리 15m와 발차기 5회를 했어요.',clinical_meaning:'근력 연습. 다음 확인.'}],tags:['수중보행']};const r=S.parseOrderedJournal(JSON.stringify(x),u);assert.ok(r.expansion_warnings.some(w=>w.includes('다른 값')));assert.ok(r.expansion_warnings.some(w=>w.includes('7kg')||w.includes('무게'))) });
ok('effect assertion still hard fails',()=>{const x={...good,ordered_units:[{index:0,paragraph:'발차기 3회로 완치되었어요.',clinical_meaning:'치료 효과가 입증. 확인.'},good.ordered_units[1]]};assert.throws(()=>S.parseOrderedJournal(JSON.stringify(x),units),e=>e.code==='AI_EFFECT_ASSERTION')});
ok('legacy parent_message accepted',()=>{const x={tags:['수중보행'],parent_message:'오늘은 3회 걸었어요.',home_coaching:'집에서 걸어요',clinical_record:{S:'미기록',O:'걸음 3회',A:'해석',P:'계획'}};const r=S.parseOrderedJournal(JSON.stringify(x),units);assert.ok(r.parent_message.startsWith('오늘은 3회 걸었어요.'));assert.ok(r.expansion_warnings.some(w=>w.includes('전체 문안')))});
ok('no ordered_units no parent_message throws omission',()=>{const x={tags:['수중보행'],clinical_record:{S:'a',O:'b',A:'c',P:'d'}};assert.throws(()=>S.parseOrderedJournal(JSON.stringify(x),units),e=>e.code==='AI_ACTIVITY_OMISSION')});
ok('empty tags derived from text',()=>{const x={...good,tags:[]};x.ordered_units=[{index:0,paragraph:'선행사건 뒤에 촉구로 발차기 3회를 했어요.',clinical_meaning:'과제분석과 강화가 필요해요. 다음 확인.'},good.ordered_units[1]];const r=S.parseOrderedJournal(JSON.stringify(x),units,{style:'D'});assert.ok(r.tags.length>0);assert.ok(r.tags.includes('과제분석·촉구 지원'));assert.ok(r.expansion_warnings.some(w=>w.includes('태그'))) });
ok('string clinical_record inside ordered json',()=>{const x={...good,clinical_record:'S: 좋음\nO: 수행\nA: 해석\nP: 계획'};const r=S.parseOrderedJournal(JSON.stringify(x),units);assert.ok(r.clinical_record.startsWith('S: 좋음'))});
ok('reconstruct direct handles strings',()=>{const r=S.reconstructOrderedParent(['발차기 3회를 했어요.','감각패드 위를 걸었어요.'],units);assert.ok(r.parent.includes('감각패드'))});

(async()=>{
 // --- upstream retries (mock fetch)
 process.env.AI_JOURNAL_PROVIDER='openai';process.env.OPENAI_API_KEY='sk-test-key';
 delete process.env.AI_JOURNAL_FALLBACK_PROVIDER;
 const okBody=JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"ok":1}'}}]});
 let calls=0;const setQueue=q=>{calls=0;global.fetch=async()=>{calls++;const f=q.shift();if(!f)throw Error('unexpected fetch');return f();}};
 const log=()=>{};
 setQueue([()=>new Response(JSON.stringify({error:{code:'rate_limit_exceeded',type:'requests',message:'Rate limit reached'}}),{status:429}),()=>new Response(okBody,{status:200})]);
 const r1=await A.generateJournalUpstream('sys',{a:1},new AbortController().signal,Date.now()+20000,log);
 assert.equal(calls,2);assert.equal(r1.data.choices[0].finish_reason,'stop');console.log('PASS',++n,'429 rate limit retried with backoff');

 setQueue([()=>new Response('oops',{status:503}),()=>new Response('oops',{status:503}),()=>new Response(okBody,{status:200})]);
 const r2=await A.generateJournalUpstream('sys',{a:1},new AbortController().signal,Date.now()+20000,log);
 assert.equal(calls,3);assert.equal(r2.provider,'openai');console.log('PASS',++n,'503 transient retried up to success');

 setQueue([()=>new Response('oops',{status:500}),()=>new Response('oops',{status:500}),()=>new Response('oops',{status:500})]);
 let err=null;try{await A.generateJournalUpstream('sys',{a:1},new AbortController().signal,Date.now()+20000,log);}catch(e){err=e;}
 assert.equal(calls,3);assert.equal(err.code,'AI_PROVIDER_UNAVAILABLE');console.log('PASS',++n,'500 exhausted gives AI_PROVIDER_UNAVAILABLE');

 setQueue([()=>new Response(JSON.stringify({error:{code:'invalid_request_error',type:'invalid_request_error',message:'bad field'}}),{status:400})]);
 err=null;try{await A.generateJournalUpstream('sys',{a:1},new AbortController().signal,Date.now()+20000,log);}catch(e){err=e;}
 assert.equal(calls,1);assert.equal(err.code,'AI_PROVIDER_REQUEST');console.log('PASS',++n,'400 non-repairable fails fast');

 setQueue([()=>new Response(JSON.stringify({error:{code:'insufficient_quota',type:'insufficient_quota',message:'You exceeded your current quota'}}),{status:429})]);
 err=null;try{await A.generateJournalUpstream('sys',{a:1},new AbortController().signal,Date.now()+20000,log);}catch(e){err=e;}
 assert.equal(calls,1);assert.equal(err.code,'AI_PROVIDER_BILLING');console.log('PASS',++n,'billing 429 not retried');

 // fallback provider on persistent primary 429
 process.env.AI_JOURNAL_FALLBACK_PROVIDER='gemini';process.env.GEMINI_API_KEY='test-gemini-key';
 const rl=()=>new Response(JSON.stringify({error:{code:'rate_limit_exceeded',type:'requests',message:'Rate limit'}}),{status:429});
 setQueue([rl,rl,rl,()=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:'{"g":1}'}]}}]}),{status:200})]);
 const r3=await A.generateJournalUpstream('sys',{a:1},new AbortController().signal,Date.now()+40000,log);
 assert.equal(r3.provider,'gemini');assert.equal(calls,4);console.log('PASS',++n,'fallback provider used after primary 429');

 // onlyProvider option stays on gemini
 setQueue([()=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:'{"g":2}'}]}}]}),{status:200})]);
 const r4=await A.generateJournalUpstream('sys',{a:1},new AbortController().signal,Date.now()+40000,log,{onlyProvider:'gemini'});
 assert.equal(r4.provider,'gemini');assert.equal(calls,1);console.log('PASS',++n,'onlyProvider correction retry stays on provider');

 console.log('ALL OK',n);
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
