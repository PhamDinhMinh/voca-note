-- VocaNote: several meanings per word, each with an optional word class.
--
-- Additive only. One nullable column is added; existing rows stay as they
-- are, unclassified (null). Nothing is rewritten or deleted.
--
-- Duplicates (same word, word class and meaning) are detected by the app.
-- The server keeps no uniqueness rule on them: a restore may bring two equal
-- rows together, and the app decides what to keep without losing the quiz
-- history that points at them.
--
-- Apps from before this migration (V1.1) keep calling sync_push_words and
-- sync_pull and assume one row per word: when they pull a second row for a
-- word they already have, they delete it from the server. So:
-- - sync_push_words (unchanged) never touches part_of_speech, which V1.1
--   does not send, so a V1.1 edit keeps the word class;
-- - sync_pull now leaves out every word that has more than one row, so V1.1
--   never sees, and never deletes, the extra meanings.
-- Current apps use sync_push_words_v2 and sync_pull_v2, which carry
-- part_of_speech and every row.

alter table public.words
  add column part_of_speech text
  check (part_of_speech in ('noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition',
                            'conjunction', 'interjection', 'phrase', 'other'));

-- Finds the other meanings of a word for sync_pull.
create index words_user_normalized_word_idx on public.words (user_id, normalized_word);

-- ---------------------------------------------------------------------------
-- Snapshot helpers (security invoker: RLS still applies)
-- ---------------------------------------------------------------------------

create function private.pull_words(p_uid uuid, p_every_meaning boolean) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', w.id, 'word', w.word, 'normalized_word', w.normalized_word,
    'meaning', w.meaning, 'part_of_speech', w.part_of_speech, 'phonetic', w.phonetic,
    'verification_status', w.verification_status,
    'created_at', private.iso(w.created_at), 'updated_at', private.iso(w.updated_at)
  )), '[]'::jsonb)
  from public.words w
  where w.user_id = p_uid
    and (p_every_meaning or not exists (
      select 1 from public.words o
       where o.user_id = w.user_id and o.normalized_word = w.normalized_word and o.id <> w.id
    ))
$$;

create function private.pull_sessions(p_uid uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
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
  )), '[]'::jsonb)
  from public.quiz_sessions s
  where s.user_id = p_uid
$$;

-- ---------------------------------------------------------------------------
-- Sync functions (security invoker: RLS applies)
-- ---------------------------------------------------------------------------

-- For V1.1: only words with a single meaning (see the header).
create or replace function public.sync_pull() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
begin
  return jsonb_build_object(
    'words', private.pull_words(v_uid, false),
    'sessions', private.pull_sessions(v_uid)
  );
end;
$$;

-- Everything the caller owns, every meaning with its word class.
create function public.sync_pull_v2() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
begin
  return jsonb_build_object(
    'words', private.pull_words(v_uid, true),
    'sessions', private.pull_sessions(v_uid)
  );
end;
$$;

-- Upserts words with their word class (null clears it); an older copy never
-- overwrites a newer one.
create function public.sync_push_words_v2(p_words jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
begin
  perform private.require_batch(p_words, 500);
  insert into public.words as w (
    user_id, id, word, normalized_word, meaning, part_of_speech, phonetic,
    verification_status, created_at, updated_at
  )
  select v_uid, r.id, r.word, r.normalized_word, r.meaning, r.part_of_speech, r.phonetic,
         r.verification_status, r.created_at, r.updated_at
    from jsonb_to_recordset(p_words) as r (
      id uuid, word text, normalized_word text, meaning text, part_of_speech text,
      phonetic text, verification_status text, created_at timestamptz, updated_at timestamptz
    )
  on conflict (user_id, id) do update set
    word = excluded.word,
    normalized_word = excluded.normalized_word,
    meaning = excluded.meaning,
    part_of_speech = excluded.part_of_speech,
    phonetic = excluded.phonetic,
    verification_status = excluded.verification_status,
    updated_at = excluded.updated_at
  where w.updated_at <= excluded.updated_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

-- New functions get EXECUTE for PUBLIC by default; take it back. The
-- replaced sync_pull keeps the privileges it already had.
revoke all on function
  public.sync_pull_v2(),
  public.sync_push_words_v2(jsonb),
  private.pull_words(uuid, boolean),
  private.pull_sessions(uuid)
from public, anon;

grant execute on function
  public.sync_pull_v2(),
  public.sync_push_words_v2(jsonb),
  private.pull_words(uuid, boolean),
  private.pull_sessions(uuid)
to authenticated;
