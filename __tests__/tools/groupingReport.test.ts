/**
 * Writes the grouping-suggestion report for a COPY of a notebook database.
 * Skipped unless both variables are set; the database is opened read-only.
 *
 *   GROUPING_REPORT_DB=/path/to/copy/vocanote.sqlite \
 *   GROUPING_REPORT_OUT=/path/to/report-dir \
 *   npx jest __tests__/tools/groupingReport.test.ts
 *
 * Nothing is linked, changed or deleted: the report is data for the user.
 */
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import {
  GroupingSuggestion,
  ReasonCode,
  suggestGroups,
} from '../../src/domain/vocabulary/groupingSuggestions';
import { parsePartOfSpeech } from '../../src/domain/vocabulary/partOfSpeech';

const DB = process.env.GROUPING_REPORT_DB;
const OUT = process.env.GROUPING_REPORT_OUT;

const REASON_VI: Record<ReasonCode, string> = {
  form_marker: 'nghĩa có dấu hiệu dạng (các/đang/được/dạng V3/hơn/nhất)',
  no_form_marker: 'nghĩa không có dấu hiệu dạng',
  meaning_equal: 'nghĩa trùng với từ gốc',
  meaning_contained: 'nghĩa nằm trọn trong nghĩa từ gốc',
  meaning_overlaps: 'nghĩa chỉ trùng một phần',
  irregular_form: 'dạng bất quy tắc',
  form_ambiguous: 'không xác định được dạng',
  word_class_differs: 'khác loại từ với từ gốc',
  member_unclassified: 'bản ghi chưa phân loại',
  head_unclassified: 'từ gốc chưa phân loại',
  several_heads: 'có nhiều từ gốc khả dĩ',
  unclassified_copy: 'bản chưa phân loại của cùng từ',
  phrase_vs_noun: 'cùng cụm, một bản noun một bản phrase',
  same_entry: 'cùng từ, loại từ và nghĩa',
  one_letter_apart: 'chính tả lệch một chữ cái',
  plural_of_uncountable: 'số nhiều của danh từ không đếm được',
};

/** Decisions the user already made; the engine does not know them. */
const DECISIONS: Record<string, string> = {
  '28ab1a4d': 'GIỮ RIÊNG (người dùng quyết định ngày 05/11: giữ cả hai "sitting")',
  a5d618e3: 'ĐỀ XUẤT GIỮ RIÊNG (tính từ có nghĩa riêng "đủ trình độ")',
};

const LINK_VI = { variant: 'Biến thể ngữ pháp', duplicate: 'Bản trùng cần ẩn', misspelling: 'Lỗi chính tả cần ẩn' };

const run = DB && OUT ? describe : describe.skip;

run('grouping report (read-only)', () => {
  it('writes the report', () => {
    const db = new Database(DB!, { readonly: true, fileMustExist: true });
    const rows = db
      .prepare(
        `SELECT w.id, w.word, w.normalized_word, w.meaning, w.part_of_speech,
                (SELECT COUNT(*) FROM quiz_answers a WHERE a.word_id = w.id) AS qa
           FROM words w ORDER BY w.created_at, w.id`,
      )
      .all() as Array<{ id: string; word: string; normalized_word: string; meaning: string; part_of_speech: string | null; qa: number }>;
    db.close();

    const entries = rows.map(r => ({
      id: r.id,
      word: r.word,
      normalizedWord: r.normalized_word,
      meaning: r.meaning,
      partOfSpeech: parsePartOfSpeech(r.part_of_speech),
    }));
    const byId = new Map(rows.map(r => [r.id, r]));
    const report = suggestGroups(entries);

    const status = (s: GroupingSuggestion) =>
      DECISIONS[s.memberId.slice(0, 8)] ??
      (s.confidence === 'safe' ? 'AN TOÀN – chọn sẵn, chờ xác nhận (chưa áp dụng)' : 'CẦN DUYỆT TAY (chưa áp dụng)');
    const describeRow = (id: string) => {
      const r = byId.get(id)!;
      return { id, word: r.word, pos: r.part_of_speech ?? '∅', meaning: r.meaning, quizAnswers: r.qa };
    };

    const lines = report.suggestions.map(s => ({
      member: describeRow(s.memberId),
      head: describeRow(s.headId),
      linkType: s.linkType,
      formType: s.formType,
      confidence: s.confidence,
      reasons: s.reasons,
      status: status(s),
    }));

    // Main-list counts, with the exact rows behind each step.
    const visible = (hidden: Set<string>) => new Set(rows.filter(r => !hidden.has(r.id)).map(r => r.normalized_word));
    const multi = [...new Set(rows.map(r => r.normalized_word))].filter(w => rows.filter(r => r.normalized_word === w).length > 1);
    const safe = new Set(report.suggestions.filter(s => s.confidence === 'safe').map(s => s.memberId));
    const reviewed = new Set(
      report.suggestions.filter(s => s.confidence === 'review' && !DECISIONS[s.memberId.slice(0, 8)]).map(s => s.memberId),
    );
    const step0 = visible(new Set());
    const step1 = visible(safe);
    const step2 = visible(new Set([...safe, ...reviewed]));
    const gone = (a: Set<string>, b: Set<string>) => [...a].filter(w => !b.has(w)).sort();

    fs.mkdirSync(OUT!, { recursive: true });
    fs.writeFileSync(path.join(OUT!, 'grouping_suggestions.json'), JSON.stringify({ source: DB, suggestions: lines, notes: report.notes }, null, 1));

    const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['status', 'confidence', 'link_type', 'form_type', 'member_id', 'member_word', 'member_pos', 'member_meaning', 'member_quiz_answers', 'head_id', 'head_word', 'head_pos', 'head_meaning', 'head_quiz_answers', 'reasons'];
    const csv = [header.join(',')].concat(
      lines.map(l =>
        [l.status, l.confidence, l.linkType, l.formType, l.member.id, l.member.word, l.member.pos, l.member.meaning, l.member.quizAnswers, l.head.id, l.head.word, l.head.pos, l.head.meaning, l.head.quizAnswers, l.reasons.join('|')]
          .map(csvCell)
          .join(','),
      ),
    );
    fs.writeFileSync(path.join(OUT!, 'grouping_suggestions.csv'), csv.join('\n') + '\n');

    const md: string[] = [];
    md.push('# Gợi ý nhóm từ gốc và biến thể (chỉ là đề xuất, chưa áp dụng)', '');
    md.push(`Nguồn: bản sao chỉ đọc \`${DB}\` – ${rows.length} bản ghi.`, '');
    const table = (title: string, items: typeof lines) => {
      md.push(`## ${title} (${items.length})`, '');
      md.push('| Bản ghi (ID) | Loại từ | Nghĩa | Quiz | → Từ gốc (ID) | Liên kết | Dạng | Lý do | Trạng thái |');
      md.push('|---|---|---|---|---|---|---|---|---|');
      for (const l of items) {
        md.push(
          `| ${l.member.word} \`${l.member.id}\` | ${l.member.pos} | ${l.member.meaning} | ${l.member.quizAnswers} | ${l.head.word} \`${l.head.id}\` (${l.head.pos}: ${l.head.meaning}) | ${LINK_VI[l.linkType]} | ${l.formType ?? '—'} | ${l.reasons.map(r => REASON_VI[r]).join('; ')} | ${l.status} |`,
        );
      }
      md.push('');
    };
    table('An toàn', lines.filter(l => l.confidence === 'safe'));
    table('Cần duyệt', lines.filter(l => l.confidence === 'review' && !DECISIONS[l.member.id.slice(0, 8)]));
    table('Phát hiện thêm – đề xuất giữ riêng', lines.filter(l => DECISIONS[l.member.id.slice(0, 8)]));
    md.push('## Ghi chú (không đề xuất liên kết)', '');
    const NOTE_VI = {
      lookalike: 'Nhìn giống dạng của từ khác nhưng khác nghĩa/loại từ – giữ riêng',
      senses_of_one_word: 'Nhiều loại từ của cùng một từ – một mục, nhiều nghĩa',
      same_lemma_no_base: 'Các dạng của một từ chưa có trong sổ – không tự tạo từ gốc',
      unclassified_senses: 'Cùng từ, cùng chưa phân loại, khác nghĩa',
    };
    for (const n of report.notes) {
      md.push(`- **${NOTE_VI[n.reason]}**${n.lemma ? ` (gốc: ${n.lemma})` : ''}: ${n.ids.map(i => `${byId.get(i)!.word} \`${i.slice(0, 8)}\` "${byId.get(i)!.meaning}"`).join(' · ')}`);
    }
    md.push('', '## Số mục trên danh sách chính', '');
    md.push(`- Hôm nay: **${rows.length}** dòng (mỗi nghĩa một dòng).`);
    md.push(`- Gom theo từ: **${step0.size}** mục. ${rows.length - step0.size} dòng là nghĩa thứ hai của ${multi.length} từ: ${multi.sort().join(', ')}.`);
    md.push(`- Ẩn ${safe.size} biến thể an toàn: **${step1.size}** mục. Mất khỏi danh sách: ${gone(step0, step1).join(', ')}.`);
    md.push(`- Ẩn thêm ${reviewed.size} đề xuất cần duyệt: **${step2.size}** mục. Mất thêm: ${gone(step1, step2).join(', ')}.`);
    md.push('', 'Không bản ghi nào bị xoá: các dòng bị ẩn vẫn giữ ID và lịch sử quiz.');
    fs.writeFileSync(path.join(OUT!, 'grouping_report.md'), md.join('\n') + '\n');

    expect(rows.length).toBeGreaterThan(0);
  });
});
