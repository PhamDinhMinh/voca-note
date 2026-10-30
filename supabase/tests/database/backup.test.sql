-- Row-level security, privileges and recovery codes for the V1.1 backup.
-- Run with: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(47);

-- Three anonymous accounts.
insert into auth.users (id, aud, role, is_anonymous)
values ('00000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated', true),
       ('00000000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated', true),
       ('00000000-0000-4000-8000-00000000000c', 'authenticated', 'authenticated', true);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create function pg_temp.word(p_id text, p_word text, p_meaning text, p_updated text) returns jsonb
language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'id', p_id, 'word', p_word, 'normalized_word', lower(p_word), 'meaning', p_meaning,
    'phonetic', null, 'verification_status', 'unverified',
    'created_at', '2026-10-30T01:00:00.000Z', 'updated_at', p_updated))
$$;

-- Schema-wide guarantees ------------------------------------------------------

select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  null, 'every public table has row-level security on');
select is(
  (select count(*)::int from pg_policies where schemaname = 'public' and 'anon' = any (roles)),
  0, 'no policy grants anything to anon');
select is(
  (select count(*)::int from pg_policies
    where schemaname = 'public' and (qual is null or qual not like '%active_uid%')),
  0, 'every policy is scoped to the active caller');
select ok(not has_schema_privilege('anon', 'private', 'usage'), 'anon cannot use the private schema');
select ok(not has_table_privilege('authenticated', 'private.recovery_codes', 'select'),
  'clients cannot read code hashes');
select ok(not has_function_privilege('authenticated', 'private.hash_recovery_code(text)', 'execute'),
  'clients cannot hash codes themselves');

-- Signed-out clients (anon key only) get nothing ------------------------------

set local role anon;
select throws_ok($$ select public.sync_pull() $$, '42501', null, 'anon cannot pull');
select throws_ok($$ select * from public.words $$, '42501', null, 'anon cannot read words');
select throws_ok($$ select public.create_recovery_code() $$, '42501', null,
  'anon cannot create recovery codes');
select throws_ok($$ select public.redeem_recovery_code('0000-0000-0000-0000') $$, '42501', null,
  'anon cannot redeem recovery codes');
reset role;

-- Account A backs up ----------------------------------------------------------

select pg_temp.act_as('00000000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.sync_push_words(pg_temp.word(
  '11111111-1111-4111-8111-111111111111', 'house', 'ngôi nhà', '2026-10-30T02:00:00.000Z')) $$,
  'A pushes a word');
select lives_ok($$ select public.sync_push_words(pg_temp.word(
  '11111111-1111-4111-8111-111111111111', 'house', 'cũ', '2026-10-30T01:30:00.000Z')) $$,
  'A pushes an older copy');
select is((select meaning from public.words), 'ngôi nhà', 'an older copy never overwrites a newer one');
select lives_ok($$ select public.sync_push_quiz_sessions(jsonb_build_array(jsonb_build_object(
  'id', '22222222-2222-4222-8222-222222222222', 'mode', 'en_to_vi', 'question_count', 1,
  'correct_count', 1, 'total_score', 900, 'started_at', '2026-10-30T01:00:00.000Z',
  'completed_at', '2026-10-30T01:00:10.000Z', 'answers', jsonb_build_array(jsonb_build_object(
    'id', '33333333-3333-4333-8333-333333333333',
    'word_id', '11111111-1111-4111-8111-111111111111', 'question_index', 0,
    'question_type', 'en_to_vi', 'prompt', 'house', 'selected_answer', 'ngôi nhà',
    'correct_answer', 'ngôi nhà', 'is_correct', true, 'response_time_ms', 3000,
    'points', 900, 'answered_at', '2026-10-30T01:00:03.000Z'))))) $$,
  'A pushes a quiz session');
select is(public.sync_pull() -> 'words' -> 0 ->> 'updated_at', '2026-10-30T02:00:00.000Z',
  'timestamps come back in toISOString format');
select is(jsonb_array_length(public.sync_pull() -> 'sessions' -> 0 -> 'answers'), 1,
  'sessions come back with their answers');
select throws_ok(
  $$ select public.sync_push_words((select jsonb_agg(w) from generate_series(1, 501) g,
       lateral (select pg_temp.word(gen_random_uuid()::text, 'w' || g, 'm', '2026-10-30T02:00:00.000Z') -> 0) x(w))) $$,
  '22023', 'batch_too_large', 'oversized batches are refused');
select lives_ok($$ select set_config('test.code_a1', public.create_recovery_code(), true) $$,
  'A gets a recovery code');
select lives_ok($$ select set_config('test.code_a', public.create_recovery_code(), true) $$,
  'A replaces it (e.g. it leaked)');
select matches(current_setting('test.code_a'), '^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$',
  'the code is 16 Crockford base32 characters in groups of four');
select throws_ok($$ select * from private.recovery_codes $$, '42501', null,
  'clients cannot read recovery code hashes');
reset role;

select is((select count(*)::int from private.recovery_codes
  where user_id = '00000000-0000-4000-8000-00000000000a'), 1, 'one code per account');
select isnt(
  (select encode(code_hash, 'escape') from private.recovery_codes
    where user_id = '00000000-0000-4000-8000-00000000000a'),
  replace(current_setting('test.code_a'), '-', ''),
  'only a hash of the code is stored');

-- Account B cannot see or touch A's rows --------------------------------------

select pg_temp.act_as('00000000-0000-4000-8000-00000000000b');
select is((select count(*) from public.words)::int, 0, 'B sees none of A''s words');
select is(public.sync_pull(), '{"words": [], "sessions": []}'::jsonb, 'B pulls an empty backup');
select lives_ok($$ update public.words set meaning = 'hacked' $$, 'B updating A''s words is a no-op');
select lives_ok($$ delete from public.words $$, 'B deleting A''s words is a no-op');
select lives_ok($$ select public.sync_delete_words(array['11111111-1111-4111-8111-111111111111']::uuid[]) $$,
  'B deleting A''s word id through the RPC is a no-op');
select throws_ok($$ insert into public.words (user_id, id, word, normalized_word, meaning,
    verification_status, created_at, updated_at)
  values ('00000000-0000-4000-8000-00000000000a', gen_random_uuid(), 'x', 'x', 'x',
    'unverified', now(), now()) $$, '42501', null, 'B cannot write rows owned by A');
select lives_ok($$ select public.sync_push_words(
    pg_temp.word('44444444-4444-4444-8444-444444444444', 'river', 'dòng sông', '2026-10-30T03:00:00.000Z')
    || pg_temp.word('11111111-1111-4111-8111-111111111111', 'house', 'nhà cũ của B', '2026-10-30T01:00:00.000Z')) $$,
  'B pushes its own words, one sharing an id with A''s');
reset role;
select is((select meaning from public.words
  where user_id = '00000000-0000-4000-8000-00000000000a'
    and id = '11111111-1111-4111-8111-111111111111'),
  'ngôi nhà', 'A''s word is untouched by B');

-- Wrong codes are counted and rate limited -------------------------------------

select pg_temp.act_as('00000000-0000-4000-8000-00000000000b');
select is(public.redeem_recovery_code(current_setting('test.code_a1')) ->> 'status', 'invalid_code',
  'a replaced code no longer works');
reset role;
select is((select count(*) from private.recovery_attempts
  where user_id = '00000000-0000-4000-8000-00000000000b' and not succeeded)::int, 1,
  'the failed attempt is logged');
select pg_temp.act_as('00000000-0000-4000-8000-00000000000b');
select public.redeem_recovery_code('0000-0000-0000-000' || n) from generate_series(1, 4) n;
select is(public.redeem_recovery_code(current_setting('test.code_a')) ->> 'status', 'rate_limited',
  'after five failures even the right code is refused for an hour');

-- Redeeming moves A's backup to B, hands the code over and retires A ---------

reset role;
delete from private.recovery_attempts;
select pg_temp.act_as('00000000-0000-4000-8000-00000000000b');
select is(public.redeem_recovery_code(lower(replace(current_setting('test.code_a'), '-', ' '))),
  '{"status": "restored", "words": 1, "sessions": 1}'::jsonb,
  'B redeems A''s code (case and separators do not matter)');
select is((select array_agg(word order by word) from public.words), array['house', 'river'],
  'B now has both notebooks without duplicates');
select is((select meaning from public.words where id = '11111111-1111-4111-8111-111111111111'),
  'ngôi nhà', 'on an id clash the newer copy wins');
select is(jsonb_array_length(public.sync_pull() -> 'sessions' -> 0 -> 'answers'), 1,
  'quiz answers moved with their session');

select pg_temp.act_as('00000000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.sync_pull() $$, 'P0001', 'account_transferred',
  'A is told its backup moved');
select throws_ok($$ select public.sync_push_words(pg_temp.word(
  '55555555-5555-4555-8555-555555555555', 'apple', 'quả táo', '2026-10-30T04:00:00.000Z')) $$,
  'P0001', 'account_transferred', 'A cannot upload into its retired account');
select is((select count(*) from public.words)::int, 0, 'A cannot read anything directly');
select throws_ok($$ insert into public.words (id, word, normalized_word, meaning,
    verification_status, created_at, updated_at)
  values (gen_random_uuid(), 'x', 'x', 'x', 'unverified', now(), now()) $$, '42501', null,
  'A cannot write directly either');
reset role;

select is((select user_id from private.recovery_codes)::text,
  '00000000-0000-4000-8000-00000000000b', 'the code now belongs to B');

-- The same code used again elsewhere moves the backup on, never splits it -----

select pg_temp.act_as('00000000-0000-4000-8000-00000000000c');
select is(public.redeem_recovery_code(current_setting('test.code_a')) ->> 'status', 'restored',
  'C redeems the same code later');
select is((select count(*) from public.words)::int, 2, 'C has the whole backup');
select pg_temp.act_as('00000000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.sync_pull() $$, 'P0001', 'account_transferred',
  'B is retired in turn');
reset role;
select is((select count(*) from public.words
  where user_id <> '00000000-0000-4000-8000-00000000000c')::int, 0,
  'no copy of the backup is left behind');

select * from finish();
rollback;
