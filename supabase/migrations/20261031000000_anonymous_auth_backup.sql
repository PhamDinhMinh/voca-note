-- VocaNote V1.1 cloud backup: Supabase Anonymous Auth + recovery codes.
--
-- Model
-- - Every install signs in anonymously and owns its rows through
--   user_id = auth.uid(). Row-level security enforces that on every table.
-- - Sync functions run as the caller (security invoker), so RLS applies to
--   them as well.
-- - A recovery code is the only way to reach a backup from another install.
--   The server stores a SHA-256 hash of it. Redeeming it moves the old
--   account's rows to the caller, hands the code over and retires the old
--   account, so the install that used to own the backup can no longer read
--   or write it (it is told "account_transferred" instead).
--
-- An earlier draft keyed backups by a client-supplied device ID. It was never
-- deployed to a hosted project; the block below only cleans up local
-- databases that ran it, and refuses to drop its tables if they hold data.
--
-- Timestamps travel as ISO-8601 UTC strings with milliseconds, matching the
-- app's Date.prototype.toISOString().

do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'words' and column_name = 'device_id'
  ) then
    if exists (select 1 from public.words) or exists (select 1 from public.quiz_sessions) then
      raise exception 'device-ID backup tables contain data; migrate them before applying this migration';
    end if;
    drop table public.quiz_answers;
    drop table public.quiz_sessions;
    drop table public.words;
  end if;
end;
$$;

drop function if exists public.sync_push_words(text, jsonb);
drop function if exists public.sync_delete_words(text, uuid[]);
drop function if exists public.sync_push_quiz_sessions(text, jsonb);
drop function if exists public.sync_pull(text);
drop function if exists private.require_device_id(text);

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.words (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  word text not null check (length(word) between 1 and 200),
  normalized_word text not null check (length(normalized_word) between 1 and 200),
  meaning text not null check (length(meaning) between 1 and 1000),
  phonetic text check (length(phonetic) <= 200),
  verification_status text not null
    check (verification_status in ('dictionary_match', 'word_found', 'unverified')),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  primary key (user_id, id)
);

create table public.quiz_sessions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  mode text not null check (mode in ('en_to_vi', 'vi_to_en', 'mixed')),
  question_count integer not null check (question_count between 0 and 1000),
  correct_count integer not null check (correct_count >= 0),
  total_score integer not null check (total_score >= 0),
  started_at timestamptz not null,
  completed_at timestamptz not null,
  primary key (user_id, id)
);

create table public.quiz_answers (
  user_id uuid not null default auth.uid(),
  id uuid not null,
  session_id uuid not null,
  word_id uuid,
  question_index integer not null check (question_index >= 0),
  question_type text not null check (question_type in ('en_to_vi', 'vi_to_en')),
  prompt text not null check (length(prompt) <= 1000),
  selected_answer text check (length(selected_answer) <= 1000),
  correct_answer text not null check (length(correct_answer) <= 1000),
  is_correct boolean not null,
  response_time_ms integer not null check (response_time_ms >= 0),
  points integer not null check (points >= 0),
  answered_at timestamptz not null,
  primary key (user_id, id),
  -- Moving a session to another user (recovery) carries its answers along.
  foreign key (user_id, session_id)
    references public.quiz_sessions (user_id, id) on update cascade on delete cascade
);

create index quiz_answers_session_idx on public.quiz_answers (user_id, session_id);

-- Hashes of recovery codes, one per account. Not exposed through the API.
create table private.recovery_codes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code_hash bytea not null unique,
  created_at timestamptz not null default now()
);

-- Failed and successful redemptions, for rate limiting.
create table private.recovery_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  succeeded boolean not null,
  attempted_at timestamptz not null default now()
);

create index recovery_attempts_user_idx on private.recovery_attempts (user_id, attempted_at);

-- Accounts whose backup was moved to another install with the recovery code.
create table private.transferred_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  transferred_to uuid not null,
  transferred_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Identity helpers
-- ---------------------------------------------------------------------------

-- The caller's id, or null when signed out or retired by a recovery transfer.
-- Security definer only to read private.transferred_accounts.
create function private.active_uid() returns uuid
language sql stable security definer set search_path = '' as $$
  select auth.uid()
   where not exists (
     select 1 from private.transferred_accounts t where t.user_id = auth.uid()
   )
$$;

-- The caller's id for the sync and recovery functions; raises instead of
-- returning null so the app can tell "signed out" from "backup moved away".
create function private.require_user() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if exists (select 1 from private.transferred_accounts t where t.user_id = v_uid) then
    raise exception 'account_transferred' using errcode = 'P0001';
  end if;
  return v_uid;
end;
$$;

create function private.require_batch(p_items jsonb, p_max integer) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > p_max then
    raise exception 'batch_too_large' using errcode = '22023';
  end if;
end;
$$;

create function private.iso(ts timestamptz) returns text
language sql immutable set search_path = '' as $$
  select to_char(ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- ---------------------------------------------------------------------------
-- Row-level security: each active signed-in user sees only their own rows
-- ---------------------------------------------------------------------------

alter table public.words enable row level security;
alter table public.quiz_sessions enable row level security;
alter table public.quiz_answers enable row level security;

revoke all on public.words, public.quiz_sessions, public.quiz_answers from anon, authenticated;
grant select, insert, update, delete on public.words to authenticated;
grant select, insert, delete on public.quiz_sessions, public.quiz_answers to authenticated;

create policy "Own words" on public.words
  for all to authenticated
  using (user_id = (select private.active_uid()))
  with check (user_id = (select private.active_uid()));

create policy "Own quiz sessions" on public.quiz_sessions
  for all to authenticated
  using (user_id = (select private.active_uid()))
  with check (user_id = (select private.active_uid()));

create policy "Own quiz answers" on public.quiz_answers
  for all to authenticated
  using (user_id = (select private.active_uid()))
  with check (user_id = (select private.active_uid()));

-- ---------------------------------------------------------------------------
-- Sync functions (security invoker: RLS applies)
-- ---------------------------------------------------------------------------

-- Upserts words; an older copy never overwrites a newer one.
create function public.sync_push_words(p_words jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
begin
  perform private.require_batch(p_words, 500);
  insert into public.words as w (
    user_id, id, word, normalized_word, meaning, phonetic, verification_status,
    created_at, updated_at
  )
  select v_uid, r.id, r.word, r.normalized_word, r.meaning, r.phonetic,
         r.verification_status, r.created_at, r.updated_at
    from jsonb_to_recordset(p_words) as r (
      id uuid, word text, normalized_word text, meaning text, phonetic text,
      verification_status text, created_at timestamptz, updated_at timestamptz
    )
  on conflict (user_id, id) do update set
    word = excluded.word,
    normalized_word = excluded.normalized_word,
    meaning = excluded.meaning,
    phonetic = excluded.phonetic,
    verification_status = excluded.verification_status,
    updated_at = excluded.updated_at
  where w.updated_at <= excluded.updated_at;
end;
$$;

create function public.sync_delete_words(p_ids uuid[]) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
begin
  if cardinality(p_ids) > 500 then
    raise exception 'batch_too_large' using errcode = '22023';
  end if;
  delete from public.words where user_id = v_uid and id = any (p_ids);
end;
$$;

-- Quiz sessions are immutable once finished, so re-sending one is a no-op.
create function public.sync_push_quiz_sessions(p_sessions jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
begin
  perform private.require_batch(p_sessions, 200);
  if exists (
    select 1 from jsonb_array_elements(p_sessions) s
     where jsonb_typeof(s -> 'answers') <> 'array' or jsonb_array_length(s -> 'answers') > 100
  ) then
    raise exception 'batch_too_large' using errcode = '22023';
  end if;

  insert into public.quiz_sessions (
    user_id, id, mode, question_count, correct_count, total_score, started_at, completed_at
  )
  select v_uid, s.id, s.mode, s.question_count, s.correct_count, s.total_score,
         s.started_at, s.completed_at
    from jsonb_to_recordset(p_sessions) as s (
      id uuid, mode text, question_count integer, correct_count integer,
      total_score integer, started_at timestamptz, completed_at timestamptz
    )
  on conflict (user_id, id) do nothing;

  insert into public.quiz_answers (
    user_id, id, session_id, word_id, question_index, question_type, prompt,
    selected_answer, correct_answer, is_correct, response_time_ms, points, answered_at
  )
  select v_uid, a.id, s.id, a.word_id, a.question_index, a.question_type, a.prompt,
         a.selected_answer, a.correct_answer, a.is_correct, a.response_time_ms, a.points,
         a.answered_at
    from jsonb_to_recordset(p_sessions) as s (id uuid, answers jsonb),
         jsonb_to_recordset(s.answers) as a (
           id uuid, word_id uuid, question_index integer, question_type text, prompt text,
           selected_answer text, correct_answer text, is_correct boolean,
           response_time_ms integer, points integer, answered_at timestamptz
         )
  on conflict (user_id, id) do nothing;
end;
$$;

-- Everything the caller owns: { words: [...], sessions: [{ ..., answers: [...] }] }.
create function public.sync_pull() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
begin
  return jsonb_build_object(
    'words', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id, 'word', w.word, 'normalized_word', w.normalized_word,
        'meaning', w.meaning, 'phonetic', w.phonetic,
        'verification_status', w.verification_status,
        'created_at', private.iso(w.created_at), 'updated_at', private.iso(w.updated_at)
      ))
      from public.words w where w.user_id = v_uid
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'mode', s.mode, 'question_count', s.question_count,
        'correct_count', s.correct_count, 'total_score', s.total_score,
        'started_at', private.iso(s.started_at), 'completed_at', private.iso(s.completed_at),
        'answers', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', a.id, 'word_id', a.word_id, 'question_index', a.question_index,
            'question_type', a.question_type, 'prompt', a.prompt,
            'selected_answer', a.selected_answer, 'correct_answer', a.correct_answer,
            'is_correct', a.is_correct, 'response_time_ms', a.response_time_ms,
            'points', a.points, 'answered_at', private.iso(a.answered_at)
          ) order by a.question_index)
          from public.quiz_answers a
          where a.user_id = s.user_id and a.session_id = s.id
        ), '[]'::jsonb)
      ))
      from public.quiz_sessions s where s.user_id = v_uid
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Recovery codes (security definer: they cross account boundaries on purpose)
-- ---------------------------------------------------------------------------

-- Canonical form: uppercase Crockford base32 without separators; the easily
-- confused O, I and L are read as 0, 1 and 1.
create function private.normalize_recovery_code(p_code text) returns text
language sql immutable set search_path = '' as $$
  select translate(upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g')), 'OIL', '011')
$$;

create function private.hash_recovery_code(p_code text) returns bytea
language sql immutable set search_path = '' as $$
  select extensions.digest(private.normalize_recovery_code(p_code), 'sha256')
$$;

-- Issues a new 16-character code (80 random bits) for the caller. Any
-- previous code of the caller stops working, which is also how a leaked code
-- is revoked. The plain code is returned once and never stored.
create function public.create_recovery_code() returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_bytes bytea;
  v_code text;
begin
  loop
    v_bytes := extensions.gen_random_bytes(16);
    v_code := '';
    for i in 0..15 loop
      -- 256 is a multiple of 32, so byte % 32 is uniform.
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    begin
      insert into private.recovery_codes (user_id, code_hash)
      values (v_uid, private.hash_recovery_code(v_code))
      on conflict (user_id) do update
        set code_hash = excluded.code_hash, created_at = now();
      exit;
    exception when unique_violation then
      -- Astronomically unlikely hash collision with another account: retry.
    end;
  end loop;
  return substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-'
      || substr(v_code, 9, 4) || '-' || substr(v_code, 13, 4);
end;
$$;

-- Moves the backup that owns p_code to the caller, hands the code over (so it
-- keeps working for the next reinstall) and retires the old account. Where
-- both accounts hold the same row id, the newer word wins and the caller's
-- quiz session is kept. At most 5 failed attempts per account per hour.
--
-- Returns {"status": "restored", "words": n, "sessions": n},
-- {"status": "invalid_code"} or {"status": "rate_limited"}. Failures are
-- results rather than exceptions so the attempt log is committed.
create function public.redeem_recovery_code(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_owner uuid;
  v_words integer := 0;
  v_sessions integer := 0;
begin
  if (select count(*) from private.recovery_attempts
       where user_id = v_uid and not succeeded
         and attempted_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  select user_id into v_owner
    from private.recovery_codes
   where code_hash = private.hash_recovery_code(p_code)
   for update;

  insert into private.recovery_attempts (user_id, succeeded) values (v_uid, v_owner is not null);
  if v_owner is null then
    return jsonb_build_object('status', 'invalid_code');
  end if;

  if v_owner <> v_uid then
    -- Same word on both sides: keep the newer copy.
    delete from public.words o
     using public.words m
     where o.user_id = v_owner and m.user_id = v_uid and m.id = o.id
       and m.updated_at >= o.updated_at;
    delete from public.words m
     using public.words o
     where m.user_id = v_uid and o.user_id = v_owner and o.id = m.id;
    update public.words set user_id = v_uid where user_id = v_owner;
    get diagnostics v_words = row_count;

    -- Sessions never change once saved, so a duplicate is the same quiz.
    delete from public.quiz_sessions o
     where o.user_id = v_owner
       and exists (select 1 from public.quiz_sessions m where m.user_id = v_uid and m.id = o.id);
    update public.quiz_sessions set user_id = v_uid where user_id = v_owner;
    get diagnostics v_sessions = row_count;

    delete from private.recovery_codes where user_id = v_uid;
    update private.recovery_codes set user_id = v_uid where user_id = v_owner;
    insert into private.transferred_accounts (user_id, transferred_to)
    values (v_owner, v_uid)
    on conflict (user_id) do update set transferred_to = excluded.transferred_to,
                                        transferred_at = now();
  end if;

  return jsonb_build_object('status', 'restored', 'words', v_words, 'sessions', v_sessions);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function
  public.sync_push_words(jsonb),
  public.sync_delete_words(uuid[]),
  public.sync_push_quiz_sessions(jsonb),
  public.sync_pull(),
  public.create_recovery_code(),
  public.redeem_recovery_code(text)
from public, anon;

grant execute on function
  public.sync_push_words(jsonb),
  public.sync_delete_words(uuid[]),
  public.sync_push_quiz_sessions(jsonb),
  public.sync_pull(),
  public.create_recovery_code(),
  public.redeem_recovery_code(text)
to authenticated;

-- Helpers stay private: functions get EXECUTE for PUBLIC by default, so take
-- it back and allow only what policies and security-invoker functions call
-- as the user.
revoke execute on all functions in schema private from public, anon, authenticated;
revoke all on all tables in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function
  private.active_uid(),
  private.require_user(),
  private.require_batch(jsonb, integer),
  private.iso(timestamptz)
to authenticated;
