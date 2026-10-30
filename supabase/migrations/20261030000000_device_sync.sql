-- VocaNote cloud backup, keyed by device ID.
--
-- Each install identifies itself with a device ID that survives reinstalling
-- the app (iOS Keychain UID / Android ANDROID_ID). The server mirrors that
-- device's notebook and quiz history so a reinstall can restore them.
--
-- There are no user accounts, so the tables are closed to clients (RLS on, no
-- policies) and every read and write goes through the security-definer
-- functions below, which only ever touch rows of the device ID they are given.
-- Timestamps travel as ISO-8601 UTC strings with milliseconds, matching the
-- app's `Date.prototype.toISOString()`.

create schema if not exists private;

create table public.words (
  device_id text not null,
  id uuid not null,
  word text not null,
  normalized_word text not null,
  meaning text not null,
  phonetic text,
  verification_status text not null
    check (verification_status in ('dictionary_match', 'word_found', 'unverified')),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  primary key (device_id, id)
);

create table public.quiz_sessions (
  device_id text not null,
  id uuid not null,
  mode text not null check (mode in ('en_to_vi', 'vi_to_en', 'mixed')),
  question_count integer not null,
  correct_count integer not null,
  total_score integer not null,
  started_at timestamptz not null,
  completed_at timestamptz not null,
  primary key (device_id, id)
);

create table public.quiz_answers (
  device_id text not null,
  id uuid not null,
  session_id uuid not null,
  word_id uuid,
  question_index integer not null,
  question_type text not null check (question_type in ('en_to_vi', 'vi_to_en')),
  prompt text not null,
  selected_answer text,
  correct_answer text not null,
  is_correct boolean not null,
  response_time_ms integer not null,
  points integer not null,
  answered_at timestamptz not null,
  primary key (device_id, id),
  foreign key (device_id, session_id)
    references public.quiz_sessions (device_id, id) on delete cascade
);

create index quiz_answers_session_idx on public.quiz_answers (device_id, session_id);

alter table public.words enable row level security;
alter table public.quiz_sessions enable row level security;
alter table public.quiz_answers enable row level security;
revoke all on public.words, public.quiz_sessions, public.quiz_answers from anon, authenticated;

create function private.require_device_id(p_device_id text) returns void
language plpgsql immutable as $$
begin
  if p_device_id is null or length(p_device_id) < 8 or length(p_device_id) > 128 then
    raise exception 'invalid device id' using errcode = '22023';
  end if;
end;
$$;

create function private.iso(ts timestamptz) returns text
language sql immutable as $$
  select to_char(ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- Upserts words; an older copy never overwrites a newer one.
create function public.sync_push_words(p_device_id text, p_words jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_device_id(p_device_id);
  insert into public.words as w (
    device_id, id, word, normalized_word, meaning, phonetic, verification_status,
    created_at, updated_at
  )
  select p_device_id, r.id, r.word, r.normalized_word, r.meaning, r.phonetic,
         r.verification_status, r.created_at, r.updated_at
    from jsonb_to_recordset(p_words) as r (
      id uuid, word text, normalized_word text, meaning text, phonetic text,
      verification_status text, created_at timestamptz, updated_at timestamptz
    )
  on conflict (device_id, id) do update set
    word = excluded.word,
    normalized_word = excluded.normalized_word,
    meaning = excluded.meaning,
    phonetic = excluded.phonetic,
    verification_status = excluded.verification_status,
    updated_at = excluded.updated_at
  where w.updated_at <= excluded.updated_at;
end;
$$;

create function public.sync_delete_words(p_device_id text, p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_device_id(p_device_id);
  delete from public.words where device_id = p_device_id and id = any (p_ids);
end;
$$;

-- Quiz sessions are immutable once finished, so re-sending one is a no-op.
create function public.sync_push_quiz_sessions(p_device_id text, p_sessions jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_device_id(p_device_id);
  insert into public.quiz_sessions (
    device_id, id, mode, question_count, correct_count, total_score, started_at, completed_at
  )
  select p_device_id, s.id, s.mode, s.question_count, s.correct_count, s.total_score,
         s.started_at, s.completed_at
    from jsonb_to_recordset(p_sessions) as s (
      id uuid, mode text, question_count integer, correct_count integer,
      total_score integer, started_at timestamptz, completed_at timestamptz
    )
  on conflict (device_id, id) do nothing;

  insert into public.quiz_answers (
    device_id, id, session_id, word_id, question_index, question_type, prompt,
    selected_answer, correct_answer, is_correct, response_time_ms, points, answered_at
  )
  select p_device_id, a.id, s.id, a.word_id, a.question_index, a.question_type, a.prompt,
         a.selected_answer, a.correct_answer, a.is_correct, a.response_time_ms, a.points,
         a.answered_at
    from jsonb_to_recordset(p_sessions) as s (id uuid, answers jsonb),
         jsonb_to_recordset(s.answers) as a (
           id uuid, word_id uuid, question_index integer, question_type text, prompt text,
           selected_answer text, correct_answer text, is_correct boolean,
           response_time_ms integer, points integer, answered_at timestamptz
         )
  on conflict (device_id, id) do nothing;
end;
$$;

-- Everything stored for one device: { words: [...], sessions: [{ ..., answers: [...] }] }.
create function public.sync_pull(p_device_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_device_id(p_device_id);
  return jsonb_build_object(
    'words', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id, 'word', w.word, 'normalized_word', w.normalized_word,
        'meaning', w.meaning, 'phonetic', w.phonetic,
        'verification_status', w.verification_status,
        'created_at', private.iso(w.created_at), 'updated_at', private.iso(w.updated_at)
      ))
      from public.words w where w.device_id = p_device_id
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
          where a.device_id = s.device_id and a.session_id = s.id
        ), '[]'::jsonb)
      ))
      from public.quiz_sessions s where s.device_id = p_device_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function
  public.sync_push_words(text, jsonb),
  public.sync_delete_words(text, uuid[]),
  public.sync_push_quiz_sessions(text, jsonb),
  public.sync_pull(text)
from public;

grant execute on function
  public.sync_push_words(text, jsonb),
  public.sync_delete_words(text, uuid[]),
  public.sync_push_quiz_sessions(text, jsonb),
  public.sync_pull(text)
to anon, authenticated;
