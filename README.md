# VocaNote

A personal English vocabulary notebook for Vietnamese speakers, with a fast,
colourful multiple-choice quiz. Save the words you meet, look up Vietnamese
meanings, and test yourself whenever you like — fully offline except for the
optional dictionary lookup.

- **Platforms:** Android and iOS, portrait only
- **Stack:** React Native 0.88 · TypeScript · SQLite (op-sqlite) · React Navigation
- **Backend / accounts:** none — everything stays on the device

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

## Project structure

```text
src/
  app/            App bootstrap, navigation, theme tokens, service injection
  domain/         Pure business logic — no React, no storage
    vocabulary/   Entities, validation, accent-insensitive search
    quiz/         Question generation, session state machine, seeded RNG
    scoring/      Speed-based scoring
  data/
    database/     SqlDatabase interface, migrations, op-sqlite adapter
    repositories/ Vocabulary and quiz-history repositories
    dictionary/   Free Dictionary API client and defensive parser
  features/       Screens, components and hooks per feature
    vocabulary/   Library, Add Word, Edit Word
    quiz/         Quiz Setup, Quiz Play
    results/      Results, Review, recent history
  shared/         Reusable UI components, hooks, utilities
  test-utils/     better-sqlite3 adapter and test service factory
__tests__/        Jest suites (domain, data, features)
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

## Quiz rules

- Up to 10 questions, each about a different word, chosen at random.
- A quiz needs at least 4 words with **different meanings**; distractors never
  share the target's meaning, so every question has exactly one correct
  answer. With fewer than 10 words the round is shorter.
- The timer is computed from elapsed time on a monotonic clock. Answers at or
  after the 15 s deadline count as timeouts, and repeated taps are ignored.
- Leaving the app pauses the timer; the question stays hidden until the player
  taps **Resume**.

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
