import type { PartOfSpeech } from '../../domain/vocabulary/types';

/**
 * Word list given on 2026-11-04, 46 entries, kept exactly as given:
 * [list position, English, Vietnamese]. The list names no word classes, so
 * its entries are saved unclassified. Generated; do not edit by hand.
 */
export const WORD_LIST_2026_11_04: ReadonlyArray<
  readonly [id: number, word: string, meaning: string]
> = [
  [1, 'peace', 'hòa bình'],
  [2, 'merchandise', 'hàng hóa'],
  [3, 'news', 'tin tức'],
  [4, 'smell', 'mùi; ngửi'],
  [5, 'taste', 'vị; nếm'],
  [6, 'remain', 'vẫn còn; duy trì'],
  [7, 'become', 'trở thành'],
  [8, 'profitable', 'có lợi nhuận'],
  [9, 'comfortable', 'thoải mái'],
  [10, 'variable', 'có thể thay đổi; biến số'],
  [11, 'wonderful', 'tuyệt vời'],
  [12, 'creative', 'sáng tạo'],
  [13, 'confident', 'tự tin'],
  [14, 'dependent', 'phụ thuộc'],
  [15, 'independent', 'độc lập'],
  [16, 'dusty', 'đầy bụi'],
  [17, 'childish', 'trẻ con; thiếu chín chắn'],
  [18, 'selfish', 'ích kỷ'],
  [19, 'musical', 'thuộc âm nhạc'],
  [20, 'released', 'được phát hành; được thả'],
  [21, 'patient', 'bệnh nhân; kiên nhẫn'],
  [22, 'damaged', 'bị hư hỏng'],
  [23, 'extremely', 'cực kỳ'],
  [24, 'ahead of schedule', 'sớm hơn kế hoạch'],
  [25, 'put into', 'đặt vào; đưa vào'],
  [26, 'placed on', 'được đặt lên'],
  [27, 'lined up', 'được xếp thành hàng'],
  [28, 'hung on', 'được treo trên'],
  [29, 'folded', 'được gấp lại'],
  [30, 'shelf', 'kệ; giá đỡ'],
  [31, 'planted', 'được trồng'],
  [32, 'chained to', 'bị xích vào'],
  [33, 'pushed in', 'được đẩy vào'],
  [34, 'posted on', 'được dán/đăng lên'],
  [35, 'arrange', 'sắp xếp'],
  [36, 'sorted', 'được phân loại'],
  [37, 'covered with', 'được phủ bằng'],
  [38, 'empty', 'trống; rỗng'],
  [39, 'crowded', 'đông đúc'],
  [40, 'vase of flowers', 'bình hoa'],
  [41, 'the ground', 'mặt đất'],
  [42, 'produce', 'sản xuất; nông sản'],
  [43, 'serve', 'phục vụ'],
  [44, 'tablecloth', 'khăn trải bàn'],
  [45, 'fork', 'cái nĩa'],
  [46, 'pick up', 'nhặt lên; đón; lấy'],
];

/**
 * The same list with the 10 entries added later (56 in all), as approved on
 * 2026-11-04 with word classes: [list position, English, meanings]. Each
 * meaning is [word class, Vietnamese]; a word given several classes ("n / v")
 * has one meaning per class, in the order given. Agreed mappings, made
 * without changing the database: phrasal verbs, verb phrases and noun
 * phrases are 'phrase'; past participles ("V3") are 'adjective' with
 * "(dạng V3)" in the meaning. Generated; do not edit by hand.
 */
export const WORD_LIST_2026_11_04_CLASSIFIED: ReadonlyArray<
  readonly [
    id: number,
    word: string,
    meanings: ReadonlyArray<
      readonly [partOfSpeech: PartOfSpeech, meaning: string]
    >,
  ]
> = [
  [1, 'peace', [['noun', 'hòa bình']]],
  [2, 'merchandise', [['noun', 'hàng hóa']]],
  [3, 'news', [['noun', 'tin tức']]],
  [
    4,
    'smell',
    [
      ['noun', 'mùi'],
      ['verb', 'ngửi'],
    ],
  ],
  [
    5,
    'taste',
    [
      ['noun', 'vị'],
      ['verb', 'nếm'],
    ],
  ],
  [6, 'remain', [['verb', 'vẫn còn; duy trì trạng thái']]],
  [7, 'become', [['verb', 'trở thành']]],
  [8, 'profitable', [['adjective', 'có lợi nhuận']]],
  [9, 'comfortable', [['adjective', 'thoải mái']]],
  [
    10,
    'variable',
    [
      ['adjective', 'có thể thay đổi'],
      ['noun', 'biến số'],
    ],
  ],
  [11, 'wonderful', [['adjective', 'tuyệt vời']]],
  [12, 'creative', [['adjective', 'sáng tạo']]],
  [13, 'confident', [['adjective', 'tự tin']]],
  [14, 'dependent', [['adjective', 'phụ thuộc']]],
  [15, 'independent', [['adjective', 'độc lập']]],
  [16, 'dusty', [['adjective', 'đầy bụi']]],
  [17, 'childish', [['adjective', 'trẻ con; thiếu chín chắn']]],
  [18, 'selfish', [['adjective', 'ích kỷ']]],
  [
    19,
    'musical',
    [
      ['adjective', 'thuộc âm nhạc'],
      ['noun', 'vở nhạc kịch'],
    ],
  ],
  [20, 'released', [['adjective', 'được phát hành; được thả (dạng V3)']]],
  [
    21,
    'patient',
    [
      ['noun', 'bệnh nhân'],
      ['adjective', 'kiên nhẫn'],
    ],
  ],
  [22, 'damaged', [['adjective', 'bị hư hỏng (dạng V3)']]],
  [23, 'extremely', [['adverb', 'cực kỳ']]],
  [24, 'ahead of schedule', [['phrase', 'sớm hơn kế hoạch']]],
  [25, 'put into', [['phrase', 'đặt vào; đưa vào']]],
  [26, 'placed on', [['phrase', 'được đặt lên']]],
  [27, 'lined up', [['phrase', 'xếp thành hàng; được xếp thành hàng']]],
  [28, 'hung on', [['phrase', 'treo trên; được treo trên']]],
  [29, 'folded', [['adjective', 'được gấp lại (dạng V3)']]],
  [30, 'shelf', [['noun', 'kệ; giá đỡ']]],
  [31, 'planted', [['adjective', 'được trồng (dạng V3)']]],
  [32, 'chained to', [['phrase', 'bị xích vào']]],
  [33, 'pushed in', [['phrase', 'được đẩy vào']]],
  [34, 'posted on', [['phrase', 'được đăng/dán lên']]],
  [35, 'arrange', [['verb', 'sắp xếp']]],
  [36, 'sorted', [['adjective', 'được phân loại (dạng V3)']]],
  [37, 'covered with', [['phrase', 'được phủ bằng']]],
  [
    38,
    'empty',
    [
      ['adjective', 'trống'],
      ['verb', 'làm trống'],
    ],
  ],
  [39, 'crowded', [['adjective', 'đông đúc']]],
  [40, 'vase of flowers', [['phrase', 'bình hoa']]],
  [41, 'the ground', [['phrase', 'mặt đất']]],
  [
    42,
    'produce',
    [
      ['verb', 'sản xuất'],
      ['noun', 'nông sản'],
    ],
  ],
  [43, 'serve', [['verb', 'phục vụ']]],
  [44, 'tablecloth', [['noun', 'khăn trải bàn']]],
  [45, 'fork', [['noun', 'cái nĩa']]],
  [46, 'pick up', [['phrase', 'nhặt lên; đón; lấy']]],
  [47, 'urgent', [['adjective', 'khẩn cấp']]],
  [48, 'cut down on', [['phrase', 'cắt giảm; hạn chế']]],
  [49, 'go over', [['phrase', 'xem lại; kiểm tra kỹ']]],
  [
    50,
    'malfunction',
    [
      ['noun', 'sự trục trặc'],
      ['verb', 'hoạt động sai'],
    ],
  ],
  [51, 'conference', [['noun', 'hội nghị; hội thảo']]],
  [
    52,
    'decline',
    [
      ['verb', 'từ chối; suy giảm'],
      ['noun', 'sự suy giảm'],
    ],
  ],
  [53, 'rack', [['noun', 'giá đỡ; giá để đồ']]],
  [54, 'railing', [['noun', 'lan can; tay vịn']]],
  [55, 'ceiling', [['noun', 'trần nhà']]],
  [56, 'fence', [['noun', 'hàng rào']]],
];

/**
 * Meanings that only reword one the word already has ("được gấp" saved,
 * "được gấp lại" listed), so adding them would be a near-duplicate. Left out
 * when the word already has a meaning, as agreed on 2026-11-04.
 */
export const NEAR_DUPLICATES_2026_11_04: ReadonlyArray<
  readonly [word: string, meaning: string]
> = [
  ['folded', 'được gấp lại (dạng V3)'],
  ['chained to', 'bị xích vào'],
];
