# VocaNote

A personal English vocabulary notebook for Vietnamese speakers, with a fast,
colourful multiple-choice quiz. Save the words you meet, look up Vietnamese
meanings, and test yourself whenever you like — fully offline except for the
optional dictionary lookup.

- **Platforms:** Android and iOS, portrait only
- **Stack:** React Native 0.88 · TypeScript · SQLite (op-sqlite) · React Navigation
- **Backend / accounts:** no sign-up; a Supabase backup (anonymous auth)
  restores words and quiz history with a recovery code

## Features (V1)

- **Vocabulary library** — list, search (accent-insensitive: `nha` finds
  `nhà`), add, edit and delete words. Duplicates are detected regardless of
  case or spacing.
- **Dictionary lookup** — queries
  [Free Dictionary API](https://freedictionaryapi.com/) for Vietnamese
  translations, pronunciation and English definitions. Suggestions are only
  saved after you confirm them, and you can always type your own meaning.
- **Solo quiz** — 10 or 20 questions, or any length from 1 to 100 (capped at
  the words in the notebook), 15 seconds each, 4 choices in a 2×2 grid.
  Modes: English → Vietnamese, Vietnamese → English, or mixed.
- **Speed scoring** — `points = round(500 + 500 × remainingTime / totalTime)`
  for a correct answer (max 1000); wrong answers and timeouts score 0.
- **Results & review** — total score, correct/incorrect counts, accuracy, the
  words you missed, and a local history of recent rounds.

## Requirements

| Tool | Version |
| --- | --- |
| Node.js | ≥ 22.11 |
| JDK | 17 |
| Android SDK | platform 36/37, build-tools 37, NDK 27.1 |
| Xcode (iOS) | **≥ 16.1** (required by React Native 0.88) |
| CocoaPods (iOS) | ≥ 1.15 |

Set `ANDROID_HOME` and `JAVA_HOME` as described in the
[React Native environment guide](https://reactnative.dev/docs/set-up-your-environment).

## Getting started

```bash
npm install
```

### Android

```bash
npm start            # Metro bundler, in one terminal
npm run android      # build, install and launch on an emulator or device
```

Release build (signed with the debug keystore — replace it before publishing):

```bash
cd android && ./gradlew assembleRelease
# → android/app/build/outputs/apk/release/app-release.apk
```

### iOS

```bash
cd ios && pod install && cd ..
npm start
npm run ios
```

## Quality checks

```bash
npm test             # Jest: unit, repository (real SQLite) and UI flow tests
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint
```

Repository tests run real SQL through `better-sqlite3`, using the same
`SqlDatabase` interface that `op-sqlite` implements on the device.

Backup server checks need Docker (e.g. Colima) and the Supabase CLI:

```bash
supabase start -x studio,imgproxy,mailpit,edge-runtime,logflare,vector,realtime,storage-api,postgres-meta,supavisor
supabase test db     # pgTAP: RLS, privileges, recovery codes
SUPABASE_TEST_URL=http://127.0.0.1:54321 \
SUPABASE_TEST_ANON_KEY=<PUBLISHABLE_KEY from `supabase status`> \
npx jest __tests__/integration   # the app's sync code against the local stack
```

## Project structure

```text
src/
  app/            App bootstrap, navigation, theme tokens, service injection
  domain/         Pure business logic — no React, no storage
    vocabulary/   Entities, validation, accent-insensitive search
    quiz/         Question generation, session state machine, seeded RNG
    scoring/      Speed-based scoring
    backup/       Recovery code format
  data/
    database/     SqlDatabase interface, migrations, op-sqlite adapter
    repositories/ Vocabulary and quiz-history repositories
    dictionary/   Free Dictionary API client and defensive parser
    sync/         Supabase backup: auth session, API client, sync engine,
                  scheduler, CloudBackup service
  features/       Screens, components and hooks per feature
    vocabulary/   Library, Add Word, Edit Word
    quiz/         Quiz Setup, Quiz Play
    results/      Results, Review, recent history
    backup/       Backup & restore screen
  shared/         Reusable UI components, hooks, utilities
  test-utils/     better-sqlite3 adapter and test service factory
__tests__/        Jest suites (domain, data, features)
supabase/         Local Supabase config, SQL migrations and pgTAP tests
design/           Pencil design file (tokens, components, screen board, app icon)
  screens/        Captures of every V1 screen, shown on the Pencil board
```

## Data model

SQLite schema, versioned with `PRAGMA user_version` (`src/data/database/migrations.ts`):

- **words** — `id` (UUID), `word`, `normalized_word` (unique index),
  `meaning`, `phonetic`, `verification_status`, `created_at`, `updated_at`.
  `verification_status` records where the meaning came from:
  `dictionary_match` (a dictionary suggestion, unchanged), `word_found` (the
  word is in the dictionary but the meaning is the user's) or `unverified`.
  It never claims the meaning is accurate.
- **quiz_sessions** — `id` (UUID), `mode`, `question_count`, `correct_count`,
  `total_score`, `started_at`, `completed_at`.
- **quiz_answers** — one row per question with a snapshot of the prompt,
  selected and correct answers, correctness, response time and points.
  `session_id` cascades on delete; `word_id` becomes `NULL` when the word is
  deleted, so history stays readable after edits or deletions.
- **deleted_words** — ids of deleted words the backup has not removed yet.
  `words.synced` and `quiz_sessions.synced` are `0` until a row is uploaded.
- **sync_meta** — non-secret backup state: which account the `synced` flags
  refer to, the last server-confirmed sync and whether the backup moved to
  another install. Credentials are in the OS secure store, not here.

## Quiz rules

- 10, 20 or a custom number of questions (1–100), each about a different word,
  chosen at random.
- A quiz needs at least 4 words with **different meanings**; distractors never
  share the target's meaning, so every question has exactly one correct
  answer. When the notebook has fewer words than requested the round is
  shorter.
- The timer is computed from elapsed time on a monotonic clock. Answers at or
  after the 15 s deadline count as timeouts, and repeated taps are ignored.
- Leaving the app pauses the timer; the question stays hidden until the player
  taps **Resume**.

## Cloud backup

Words and quiz history are backed up to [Supabase](https://supabase.com/).
Nobody signs up: each install signs in with **Supabase Anonymous Auth**, and
a **recovery code** is the way to reach that backup from another install.
Nothing about the device (no device ID) is used as a credential.

Configuration lives in `src/app/syncConfig.ts`: the project URL and the
**publishable** key, which is designed to ship inside apps — row-level
security, not the key, decides what a request can touch. Never put a secret
or `service_role` key there. With either value empty the app is
offline-only and the backup UI is hidden.

**Getting a notebook back**

| Situation | What happens |
| --- | --- |
| Same install, app reopened | Session from the secure store; nothing to do. |
| iOS, app deleted and reinstalled | The Keychain usually survives deletion, so the install often signs back into the same account and pulls its words on launch. Apple does not guarantee this, so keep the recovery code. |
| Android, app deleted and reinstalled | Keystore items are wiped. Enter the recovery code in *Backup & restore*. |
| New phone, factory reset | Enter the recovery code. |
| Code lost and session gone | The backup cannot be reached. |

**How it works**

- SQLite remains the source of truth; adding, editing, deleting and quizzes
  work offline.
- The session (access + refresh token) and the recovery code live in the iOS
  Keychain / Android Keystore (`react-native-keychain`,
  after-first-unlock, this device only), never in SQLite or logs. Session
  work is serialised, so concurrent requests never spend the single-use
  refresh token twice; a 401 refreshes once and retries.
- Changes are pushed within two seconds of a write; launch, returning to the
  foreground and *Back up now* push, then pull and merge. Failed runs retry
  with exponential backoff (30 s → 15 min).
- Merge rules: missing rows are added, newer copies win (`updated_at`),
  unsynced local edits always win, a word deleted locally stays deleted until
  the server confirms, and a re-added word with the same spelling keeps the
  local entry and drops the server duplicate.
- *Backup & restore* shows "N changes waiting to back up" until the server
  confirms them, then "All changes backed up".
- The recovery code (`XXXX-XXXX-XXXX-XXXX`, 16 Crockford base32 characters,
  80 random bits) is issued after the first backup, hidden on screen until
  revealed, and can be shared to a safe place. *Get a new code* revokes the
  old one (e.g. if it leaked).
- *Restore a notebook* uploads local changes, then the server moves the
  backup behind the code into this install's account (newer copies win on
  clashes), hands the code over and **retires the old account**. Nothing
  local is deleted.
- The install that lost its backup is told so (`account_transferred`):
  backups there pause instead of re-uploading, its words stay on the device,
  and *Start a new backup* (or redeeming the code again) is an explicit
  choice. A code therefore always belongs to exactly one install.
- If the stored session can no longer be refreshed, the install starts a new
  anonymous account, re-uploads everything and gets a new code; the old code
  still restores the old backup.

**Security**

- RLS on `words`, `quiz_sessions` and `quiz_answers`: every policy is
  `user_id = private.active_uid()` (the caller, unless retired), for reads
  and writes alike, so rows cannot be read, changed, deleted or inserted for
  another user. The `anon` role has no access.
- `sync_*` functions are `security invoker` (RLS applies) and refuse batches
  over 500 words / 200 sessions. `create_recovery_code` and
  `redeem_recovery_code` are `security definer` because moving a backup
  crosses accounts; they take the caller from `auth.uid()`, never from a
  parameter.
- Code hashes (SHA-256), redemption attempts and retired accounts live in the
  `private` schema, which the API does not expose. Redemption allows five
  failed attempts per account per hour, on top of Supabase's per-IP limit on
  anonymous sign-ins; with 80-bit codes guessing is not practical.
- Anyone holding the recovery code can take over the backup — the app says
  so next to the code.

**Deploying the schema**

```bash
supabase login
supabase link --project-ref <project-ref>
supabase migration list            # what the project already has
supabase db push --dry-run         # what would run
supabase db push
```

Keep anonymous sign-ins enabled and the per-IP rate limit for them
(*Authentication → Rate Limits*). Do not turn on CAPTCHA for sign-ins: the
app does not send a CAPTCHA token yet.

## Dictionary integration

`GET https://freedictionaryapi.com/api/v1/entries/en/{word}?translations=true`

- The word is validated and URL-encoded before the request; requests time out
  after 10 seconds.
- Unknown words (404, or `200` with an empty `entries` list), missing
  Vietnamese translations, network failures, timeouts, rate limiting (429),
  server errors and malformed responses each get a clear message — and the
  meaning can always be entered by hand.
- Vietnamese coverage in Wiktionary is sparse; many common words have no
  Vietnamese translation, so manual entry is a first-class path.

## Design

The visual identity is "highlighter on notebook paper": warm paper
background, deep ink-navy brand colour and a yellow highlighter accent, with a
dark stage and four bright answer colours (coral, blue, violet, green) for the
quiz. Type is set in [Be Vietnam Pro](https://github.com/bettergui/BeVietnamPro)
(SIL Open Font License, `assets/licenses/`), chosen for its Vietnamese
diacritics. Tokens live in `src/app/theme/tokens.ts` and mirror the variables
in `design/voca-note.design.pen`.

## V2 boundaries (multiplayer — not implemented)

V2 adds two-player rooms where a server combines five words from each player
into one ten-question quiz and scores it authoritatively. V1 is shaped so this
can be added without rewriting the core:

- `generateQuiz` (`src/domain/quiz/generateQuiz.ts`) takes plain
  `QuizVocabularyItem`s and injectable randomness/ids, so a server can run the
  same generator and send `QuizQuestion`s to both players.
- `calculatePoints` (`src/domain/scoring/scoring.ts`) is pure and
  deterministic; the server can compute authoritative scores with it while the
  client only displays them.
- The quiz session state machine (`src/domain/quiz/quizSession.ts`) consumes
  questions without caring where they came from; a multiplayer client would
  feed it server questions and submit `QuizAnswer`s upstream.
- Screens get storage and network only through `AppServices`
  (`src/app/services.tsx`), so a remote room service can be injected beside
  the local repositories.
- Vocabulary items and quiz sessions already use UUIDs, which can be shared
  with a server without remapping.
