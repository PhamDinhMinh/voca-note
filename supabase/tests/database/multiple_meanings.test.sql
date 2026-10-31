-- Several meanings per word, word classes, and compatibility with V1.1 apps.
-- Run with: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(23);

insert into auth.users (id, aud, role, is_anonymous)
values ('00000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', true),
       ('00000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', true);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- One word as the app sends it; p_pos null leaves the key out (as V1.1 does).
create function pg_temp.word(p_id text, p_word text, p_meaning text, p_pos text, p_updated text)
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'id', p_id, 'word', p_word, 'normalized_word', lower(p_word), 'meaning', p_meaning,
    'phonetic', null, 'verification_status', 'unverified',
    'created_at', '2026-10-30T01:00:00.000Z', 'updated_at', p_updated)
    || case when p_pos is null then '{}'::jsonb
            else jsonb_build_object('part_of_speech', p_pos) end)
$$;

-- Schema ----------------------------------------------------------------------

select has_column('public', 'words', 'part_of_speech', 'words have a word class');
select col_is_null('public', 'words', 'part_of_speech', 'the word class is optional');
select ok(has_function_privilege('authenticated', 'public.sync_pull_v2()', 'execute'),
  'signed-in clients can pull v2');
select ok(not has_function_privilege('anon', 'public.sync_push_words_v2(jsonb)', 'execute'),
  'anon cannot push v2');
select ok(not has_function_privilege('anon', 'private.pull_words(uuid, boolean)', 'execute'),
  'anon cannot call the snapshot helpers');

set local role anon;
select throws_ok($$ select public.sync_pull_v2() $$, '42501', null, 'anon cannot pull v2');
reset role;

-- A current app backs up several meanings of one word -------------------------

select pg_temp.act_as('00000000-0000-4000-8000-0000000000a1');
select lives_ok($$ select public.sync_push_words_v2(
    pg_temp.word('a1000000-0000-4000-8000-000000000001', 'run', 'chạy', 'verb', '2026-10-30T02:00:00.000Z')
 || pg_temp.word('a1000000-0000-4000-8000-000000000002', 'run', 'cuộc chạy', 'noun', '2026-10-30T02:00:00.000Z')
 || pg_temp.word('a1000000-0000-4000-8000-000000000003', 'run', 'chạy', 'noun', '2026-10-30T02:00:00.000Z')
 || pg_temp.word('a1000000-0000-4000-8000-000000000004', 'house', 'ngôi nhà', null, '2026-10-30T02:00:00.000Z')) $$,
  'pushes three meanings of "run" and one unclassified word');
select is((select count(*)::int from public.words), 4, 'every meaning is stored');
select is((select part_of_speech from public.words where id = 'a1000000-0000-4000-8000-000000000004'),
  null, 'a missing word class is stored as null');
select throws_ok($$ select public.sync_push_words_v2(pg_temp.word(
    'a1000000-0000-4000-8000-000000000005', 'run', 'chạy', 'verbish', '2026-10-30T02:00:00.000Z')) $$,
  '23514', null, 'unknown word classes are refused');

select is(jsonb_array_length(public.sync_pull_v2() -> 'words'), 4, 'pull v2 returns every meaning');
select is(
  (select array_agg(w ->> 'part_of_speech' order by w ->> 'id')
     from jsonb_array_elements(public.sync_pull_v2() -> 'words') w),
  array['verb', 'noun', 'noun', null], 'pull v2 returns word classes');

-- What a V1.1 app sees and does ----------------------------------------------

select is(
  (select array_agg(w ->> 'word') from jsonb_array_elements(public.sync_pull() -> 'words') w),
  array['house'], 'pull v1 leaves out words with several meanings');
select lives_ok($$ select public.sync_push_words(jsonb_build_array(
    pg_temp.word('a1000000-0000-4000-8000-000000000001', 'run', 'chạy nhanh', null,
      '2026-10-30T03:00:00.000Z') -> 0)) $$,
  'a V1.1 app edits a meaning');
select is((select meaning || '/' || part_of_speech from public.words
    where id = 'a1000000-0000-4000-8000-000000000001'),
  'chạy nhanh/verb', 'the V1.1 edit is applied and keeps the word class');
select lives_ok($$ select public.sync_push_words(pg_temp.word(
    'a1000000-0000-4000-8000-000000000006', 'river', 'dòng sông', null, '2026-10-30T03:00:00.000Z')) $$,
  'a V1.1 app adds a word');
select is((select part_of_speech from public.words where id = 'a1000000-0000-4000-8000-000000000006'),
  null, 'words from V1.1 are unclassified');

-- Updates through v2 ---------------------------------------------------------

select lives_ok($$ select public.sync_push_words_v2(
    pg_temp.word('a1000000-0000-4000-8000-000000000002', 'run', 'cuộc chạy', 'verb', '2026-10-30T01:00:00.000Z')
 || jsonb_build_array(pg_temp.word('a1000000-0000-4000-8000-000000000003', 'run', 'chạy', 'noun',
      '2026-10-30T04:00:00.000Z') -> 0 || '{"part_of_speech": null}'::jsonb)) $$,
  'pushes an older copy and a newer one that clears the word class');
select is((select part_of_speech from public.words where id = 'a1000000-0000-4000-8000-000000000002'),
  'noun', 'an older copy never overwrites a newer one');
select is((select part_of_speech from public.words where id = 'a1000000-0000-4000-8000-000000000003'),
  null, 'a newer copy can clear the word class');
reset role;

-- Another account sees none of it ---------------------------------------------

select pg_temp.act_as('00000000-0000-4000-8000-0000000000b1');
select is(public.sync_pull_v2(), '{"words": [], "sessions": []}'::jsonb, 'B pulls an empty backup');
select lives_ok($$ select public.sync_push_words_v2(pg_temp.word(
    'a1000000-0000-4000-8000-000000000001', 'run', 'hacked', 'other', '2026-10-31T00:00:00.000Z')) $$,
  'B pushes a word sharing an id with A''s');
reset role;
select is((select meaning from public.words
    where user_id = '00000000-0000-4000-8000-0000000000a1'
      and id = 'a1000000-0000-4000-8000-000000000001'),
  'chạy nhanh', 'A''s word is untouched by B');

select * from finish();
rollback;
