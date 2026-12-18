-- ============================================================================
-- 아쿠노트 v3.95.0 · 2026-12-18 (선택 실행)
-- 1) 일지 문체 D(수중ABA형) 저장을 위한 style CHECK 제약 확인/완화
-- 2) [AI_LOCAL_QUOTA] 원인 진단용 ai_journal_claim 함수·관련 테이블 조회
--
-- ※ 이 파일은 "선택"입니다. 코드는 수중ABA(D)를 고르면 DB에 D로 저장을 시도하고,
--    DB 제약이 아직 D를 거부하면 B(수중재활) 코드로 자동 대체 저장하도록
--    이미 업그레이드되어 있습니다. D로 정확히 저장하고 싶을 때만 실행하세요.
-- ※ Supabase 대시보드 → SQL Editor에서 아래 STEP 1 진단 결과를 먼저 확인하는 것을 권장합니다.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- STEP 1-A. 문체(style) CHECK 제약 확인 (읽기 전용)
-- ----------------------------------------------------------------------------
select n.nspname as schema_name,
       c.conrelid::regclass as table_name,
       c.conname as constraint_name,
       pg_get_constraintdef(c.oid) as definition
from pg_constraint c
join pg_namespace n on n.oid = c.connamespace
where c.contype = 'c'
  and n.nspname = 'public'
  and pg_get_constraintdef(c.oid) ilike '%style%'
order by 1, 2, 3;


-- ----------------------------------------------------------------------------
-- STEP 1-B. (선택) 'style' 제약 중 'A','B','C'만 허용하는 제약에 'D'를 추가
-- 전형적인  style IN ('A','B','C')  /  style = ANY (ARRAY['A'::text,'B'::text,'C'::text])
-- 형태만 자동으로 고칩니다. 형태가 다르면 건너뛰고 NOTICE로 원문을 출력합니다.
-- ----------------------------------------------------------------------------
do $do$
declare
  r record;
  newdef text;
  changed int := 0;
begin
  for r in
    select con.conname as name,
           con.conrelid::regclass as tbl,
           pg_get_constraintdef(con.oid) as def
    from pg_constraint con
    join pg_namespace n on n.oid = con.connamespace
    where con.contype = 'c'
      and n.nspname = 'public'
      and pg_get_constraintdef(con.oid) ilike '%style%'
      and pg_get_constraintdef(con.oid) ilike '%''A''%'
      and pg_get_constraintdef(con.oid) ilike '%''B''%'
      and pg_get_constraintdef(con.oid) ilike '%''C''%'
      and pg_get_constraintdef(con.oid) not ilike '%''D''%'
  loop
    newdef := regexp_replace(r.def, '((?:ARRAY\s*\[)[^\]]*)(\])', '\1, ''D''::text\2', 'i');
    if newdef !~* '''D''' then
      newdef := regexp_replace(r.def, '((?:IN\s*\()[^\)]*)(\))', '\1, ''D''\2', 'i');
    end if;

    if newdef ~* '''D''' then
      execute format('alter table %s drop constraint %I', r.tbl, r.name);
      execute format('alter table %s add constraint %I %s', r.tbl, r.name, newdef);
      changed := changed + 1;
      raise notice 'updated % on % : %', r.name, r.tbl, newdef;
    else
      raise notice 'skipped % on % (수동 확인 필요) : %', r.name, r.tbl, r.def;
    end if;
  end loop;
  raise notice 'style D constraints updated: %', changed;
end
$do$;


-- ----------------------------------------------------------------------------
-- STEP 2. [AI_LOCAL_QUOTA] 진단 (읽기 전용)
-- ai_journal_claim 함수의 실제 정의와 관련 테이블 이름을 확인합니다.
-- 결과를 복사해 보내주시면 한도 완화 SQL을 정확히 만들어 드릴 수 있습니다.
-- ----------------------------------------------------------------------------
select p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as arguments,
       pg_get_function_result(p.oid) as returns,
       pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'ai_journal_claim';

select table_schema, table_name
from information_schema.tables
where table_schema = 'public'
  and (table_name ilike '%quota%' or table_name ilike '%claim%' or table_name ilike '%journal%')
order by 1, 2;
