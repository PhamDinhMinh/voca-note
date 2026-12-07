import type { PartOfSpeech } from '../../domain/vocabulary/types';

/**
 * TOEIC word list given on 2026-12-07 (174 lines, 157 words), as approved:
 * [list position, English, meanings]. Each meaning is [word class,
 * Vietnamese]; a word given several classes has one meaning per class, in the
 * order given. Left out: "looking for" and "organizing", the -ing forms of
 * "look for" and "organize" (both listed), so no second card repeats the
 * same entry; "moused" was never part of the list. Plural forms (gloves,
 * scarves, pants, goods, groceries, courier services) are kept as given:
 * VocaNote has no way to tie a form to its base word. Generated; do not edit
 * by hand.
 */
export const WORD_LIST_2026_12_07: ReadonlyArray<
  readonly [
    id: number,
    word: string,
    meanings: ReadonlyArray<
      readonly [partOfSpeech: PartOfSpeech, meaning: string]
    >,
  ]
> = [
  [1, 'warehouse', [['noun', 'nhà kho, kho hàng']]],
  [
    2,
    'professional',
    [
      ['adjective', 'chuyên nghiệp'],
      ['noun', 'chuyên gia, người có chuyên môn'],
    ],
  ],
  [
    3,
    'overall',
    [
      ['adjective', 'tổng thể, toàn diện'],
      ['adverb', 'nhìn chung'],
    ],
  ],
  [4, 'goods', [['noun', 'hàng hóa']]],
  [5, 'discussion', [['noun', 'cuộc thảo luận']]],
  [6, 'appointment', [['noun', 'cuộc hẹn']]],
  [7, 'meeting', [['noun', 'cuộc họp']]],
  [8, 'college', [['noun', 'trường cao đẳng, trường đại học']]],
  [9, 'modern', [['adjective', 'hiện đại']]],
  [10, 'gloves', [['noun', 'găng tay']]],
  [11, 'machine', [['noun', 'máy, thiết bị máy móc']]],
  [12, 'machinery', [['noun', 'máy móc, hệ thống máy móc']]],
  [13, 'confusing', [['adjective', 'gây bối rối, khó hiểu']]],
  [14, 'embarrassed', [['adjective', 'cảm thấy xấu hổ, ngượng ngùng']]],
  [15, 'disappointing', [['adjective', 'gây thất vọng']]],
  [
    16,
    'delight',
    [
      ['noun', 'niềm vui, sự thích thú'],
      ['verb', 'làm vui, làm thích thú'],
    ],
  ],
  [17, 'exhausting', [['adjective', 'gây mệt mỏi, kiệt sức']]],
  [18, 'annoyed', [['adjective', 'cảm thấy khó chịu, bực mình']]],
  [19, 'examine', [['verb', 'kiểm tra, xem xét']]],
  [20, 'pants', [['noun', 'quần dài']]],
  [21, 'scarves', [['noun', 'khăn quàng cổ']]],
  [22, 'get off', [['phrase', 'xuống xe, xuống tàu']]],
  [23, 'put off', [['phrase', 'trì hoãn']]],
  [24, 'postpone', [['verb', 'trì hoãn, hoãn lại']]],
  [25, 'call off', [['phrase', 'hủy bỏ']]],
  [26, 'take off', [['phrase', 'cất cánh, cởi bỏ']]],
  [27, 'entrance', [['noun', 'lối vào']]],
  [28, 'entry', [['noun', 'sự đi vào, mục nhập, bài dự thi']]],
  [29, 'receipt', [['noun', 'biên lai, sự nhận được']]],
  [30, 'receive', [['verb', 'nhận, tiếp nhận']]],
  [31, 'attractive', [['adjective', 'hấp dẫn, thu hút']]],
  [32, 'renew', [['verb', 'gia hạn, làm mới']]],
  [33, 'personnel department', [['phrase', 'phòng nhân sự']]],
  [34, 'look for', [['phrase', 'tìm kiếm']]],
  [35, 'candidate', [['noun', 'ứng viên']]],
  [36, 'behave', [['verb', 'cư xử, hành xử']]],
  [
    37,
    'further',
    [
      ['adjective', 'thêm, bổ sung'],
      ['adverb', 'xa hơn, hơn nữa'],
    ],
  ],
  [38, 'take part in', [['phrase', 'tham gia vào']]],
  [39, 'attend', [['verb', 'tham dự, có mặt']]],
  [40, 'qualification', [['noun', 'trình độ, điều kiện chuyên môn']]],
  [41, 'certificate', [['noun', 'chứng chỉ, giấy chứng nhận']]],
  [42, "bachelor's degree", [['phrase', 'bằng cử nhân']]],
  [43, "master's degree", [['phrase', 'bằng thạc sĩ']]],
  [
    44,
    'commute',
    [
      ['verb', 'đi lại giữa nhà và nơi làm việc'],
      ['noun', 'việc đi lại giữa nhà và nơi làm việc'],
    ],
  ],
  [45, 'factor', [['noun', 'yếu tố, nhân tố']]],
  [46, 'attitude', [['noun', 'thái độ, quan điểm']]],
  [47, 'toolbox', [['noun', 'hộp đựng dụng cụ']]],
  [48, 'wood', [['noun', 'gỗ']]],
  [49, 'light bulb', [['phrase', 'bóng đèn']]],
  [50, 'brick', [['noun', 'viên gạch']]],
  [
    51,
    'pile',
    [
      ['noun', 'đống, chồng'],
      ['verb', 'chất đống, xếp chồng'],
    ],
  ],
  [52, 'rug', [['noun', 'tấm thảm trải sàn']]],
  [53, 'tile', [['noun', 'gạch lát, ngói']]],
  [54, 'assistant', [['noun', 'trợ lý']]],
  [55, 'secretary', [['noun', 'thư ký']]],
  [56, 'supervisor', [['noun', 'người giám sát, quản lý trực tiếp']]],
  [57, 'accountant', [['noun', 'kế toán viên']]],
  [58, 'oversee', [['verb', 'giám sát, quản lý']]],
  [59, 'under construction', [['phrase', 'đang được xây dựng']]],
  [60, 'large scale', [['phrase', 'quy mô lớn']]],
  [61, 'large-scale', [['adjective', 'có quy mô lớn']]],
  [62, 'organize', [['verb', 'tổ chức, sắp xếp']]],
  [63, 'supposed', [['adjective', 'được cho là, được giả định']]],
  [64, 'be supposed to', [['phrase', 'được kỳ vọng, có nhiệm vụ phải làm']]],
  [65, 'annual', [['adjective', 'hằng năm']]],
  [66, 'stockholder', [['noun', 'cổ đông']]],
  [67, 'conference', [['noun', 'hội nghị']]],
  [68, 'plenty', [['pronoun', 'nhiều, một lượng dồi dào']]],
  [69, 'plenty of', [['phrase', 'nhiều, dồi dào']]],
  [70, 'involve', [['verb', 'bao gồm, liên quan đến']]],
  [71, 'industry', [['noun', 'ngành công nghiệp, ngành nghề']]],
  [72, 'graduation', [['noun', 'lễ tốt nghiệp, sự tốt nghiệp']]],
  [73, 'validity', [['noun', 'tính hợp lệ, hiệu lực']]],
  [74, 'fairly', [['adverb', 'khá, tương đối, một cách công bằng']]],
  [75, 'urgent', [['adjective', 'khẩn cấp, cấp bách']]],
  [
    76,
    'malfunction',
    [
      ['noun', 'sự trục trặc, sự cố'],
      ['verb', 'hoạt động sai, gặp trục trặc'],
    ],
  ],
  [77, 'contractor', [['noun', 'nhà thầu']]],
  [78, 'parcel', [['noun', 'bưu kiện, gói hàng']]],
  [79, 'go for', [['phrase', 'lựa chọn, cố gắng đạt được']]],
  [80, 'go up', [['phrase', 'tăng lên, đi lên']]],
  [81, 'emergency repair', [['phrase', 'sửa chữa khẩn cấp']]],
  [82, 'advertising campaign', [['phrase', 'chiến dịch quảng cáo']]],
  [83, 'courier services', [['phrase', 'dịch vụ chuyển phát']]],
  [84, 'on business', [['phrase', 'đi công tác, vì công việc']]],
  [85, 'probably', [['adverb', 'có lẽ, rất có thể']]],
  [86, 'manager', [['noun', 'người quản lý']]],
  [87, 'groceries', [['noun', 'thực phẩm và hàng tạp hóa']]],
  [88, 'resident', [['noun', 'cư dân']]],
  [89, 'pharmacy', [['noun', 'hiệu thuốc, ngành dược']]],
  [90, 'drugstore', [['noun', 'hiệu thuốc']]],
  [91, 'utility bill', [['phrase', 'hóa đơn điện, nước và dịch vụ tiện ích']]],
  [92, 'terrible', [['adjective', 'tồi tệ, kinh khủng']]],
  [93, 'appliance', [['noun', 'thiết bị, đồ gia dụng']]],
  [94, 'pharmacist', [['noun', 'dược sĩ']]],
  [
    95,
    'charge',
    [
      ['noun', 'khoản phí, sự buộc tội'],
      ['verb', 'tính phí, sạc điện, buộc tội'],
    ],
  ],
  [96, 'convenience store', [['phrase', 'cửa hàng tiện lợi']]],
  [97, 'stuck', [['adjective', 'bị mắc kẹt']]],
  [98, 'specific', [['adjective', 'cụ thể, riêng biệt']]],
  [99, 'accident', [['noun', 'tai nạn, sự cố ngoài ý muốn']]],
  [100, 'assurance', [['noun', 'sự đảm bảo, sự cam đoan']]],
  [101, 'cancellation', [['noun', 'sự hủy bỏ']]],
  [102, 'determine', [['verb', 'xác định, quyết định']]],
  [103, 'engage', [['verb', 'tham gia, thu hút, thuê']]],
  [104, 'establish', [['verb', 'thành lập, thiết lập']]],
  [105, 'obligate', [['verb', 'bắt buộc, ràng buộc nghĩa vụ']]],
  [106, 'party', [['noun', 'bên tham gia hợp đồng, bữa tiệc']]],
  [107, 'provision', [['noun', 'điều khoản, sự cung cấp']]],
  [108, 'resolve', [['verb', 'giải quyết']]],
  [109, 'negotiate', [['verb', 'đàm phán, thương lượng']]],
  [110, 'clause', [['noun', 'điều khoản, mệnh đề']]],
  [
    111,
    'breach',
    [
      ['noun', 'sự vi phạm'],
      ['verb', 'vi phạm'],
    ],
  ],
  [112, 'mutual', [['adjective', 'chung, lẫn nhau, song phương']]],
  [113, 'terminate', [['verb', 'chấm dứt, kết thúc']]],
  [114, 'obligation', [['noun', 'nghĩa vụ, trách nhiệm']]],
  [115, 'liability', [['noun', 'trách nhiệm pháp lý, khoản nợ phải trả']]],
  [116, 'warranty', [['noun', 'sự bảo hành, chế độ bảo hành']]],
  [117, 'attract', [['verb', 'thu hút, hấp dẫn']]],
  [118, 'compare', [['verb', 'so sánh']]],
  [119, 'competition', [['noun', 'sự cạnh tranh, cuộc thi']]],
  [120, 'consume', [['verb', 'tiêu thụ, sử dụng']]],
  [121, 'convince', [['verb', 'thuyết phục']]],
  [122, 'currently', [['adverb', 'hiện tại, hiện nay']]],
  [123, 'fad', [['noun', 'trào lưu nhất thời']]],
  [124, 'inspiration', [['noun', 'nguồn cảm hứng, sự truyền cảm hứng']]],
  [
    125,
    'market',
    [
      ['noun', 'thị trường'],
      ['verb', 'tiếp thị, quảng bá sản phẩm'],
    ],
  ],
  [126, 'persuasion', [['noun', 'sự thuyết phục']]],
  [127, 'productive', [['adjective', 'có năng suất, hiệu quả']]],
  [128, 'satisfaction', [['noun', 'sự hài lòng, sự thỏa mãn']]],
  [129, 'strategy', [['noun', 'chiến lược']]],
  [130, 'brand', [['noun', 'thương hiệu, nhãn hiệu']]],
  [131, 'campaign', [['noun', 'chiến dịch']]],
  [
    132,
    'target',
    [
      ['noun', 'mục tiêu, đối tượng hướng đến'],
      ['verb', 'nhắm đến, hướng đến'],
    ],
  ],
  [133, 'advertisement', [['noun', 'mẩu quảng cáo, quảng cáo']]],
  [134, 'promotion', [['noun', 'sự quảng bá, khuyến mãi, thăng chức']]],
  [135, 'publicity', [['noun', 'sự quảng bá, sự chú ý của công chúng']]],
  [
    136,
    'research',
    [
      ['noun', 'sự nghiên cứu'],
      ['verb', 'nghiên cứu'],
    ],
  ],
  [
    137,
    'characteristic',
    [
      ['noun', 'đặc điểm, đặc trưng'],
      ['adjective', 'đặc trưng, tiêu biểu'],
    ],
  ],
  [138, 'consequence', [['noun', 'hậu quả, hệ quả']]],
  [139, 'consider', [['verb', 'cân nhắc, xem xét']]],
  [
    140,
    'cover',
    [
      ['verb', 'bao phủ, bao gồm, chi trả'],
      ['noun', 'lớp phủ, bìa'],
    ],
  ],
  [141, 'expire', [['verb', 'hết hạn']]],
  [142, 'frequently', [['adverb', 'thường xuyên']]],
  [143, 'imply', [['verb', 'ngụ ý, hàm ý']]],
  [
    144,
    'promise',
    [
      ['noun', 'lời hứa'],
      ['verb', 'hứa, cam kết'],
    ],
  ],
  [145, 'protect', [['verb', 'bảo vệ']]],
  [146, 'reputation', [['noun', 'danh tiếng, uy tín']]],
  [147, 'require', [['verb', 'yêu cầu, đòi hỏi']]],
  [148, 'variety', [['noun', 'sự đa dạng, nhiều loại']]],
  [
    149,
    'guarantee',
    [
      ['noun', 'sự bảo đảm, cam kết bảo hành'],
      ['verb', 'bảo đảm, cam kết'],
    ],
  ],
  [150, 'assure', [['verb', 'cam đoan, trấn an']]],
  [151, 'coverage', [['noun', 'phạm vi bảo hiểm, phạm vi đưa tin']]],
  [152, 'defective', [['adjective', 'bị lỗi, có khuyết tật']]],
  [153, 'replacement', [['noun', 'sự thay thế, vật thay thế']]],
  [
    154,
    'refund',
    [
      ['noun', 'khoản tiền hoàn lại'],
      ['verb', 'hoàn tiền'],
    ],
  ],
  [155, 'policy', [['noun', 'chính sách, hợp đồng bảo hiểm']]],
];

/**
 * Meanings that only reword one the word already has (saved "khẩn cấp",
 * listed "khẩn cấp, cấp bách"), so adding them would be a near-duplicate.
 * Left out when the word already has a meaning; the saved entry stays as it
 * is, for the user to extend if they want.
 */
export const NEAR_DUPLICATES_2026_12_07: ReadonlyArray<
  readonly [word: string, meaning: string]
> = [
  ['qualification', 'trình độ, điều kiện chuyên môn'],
  ['supervisor', 'người giám sát, quản lý trực tiếp'],
  ['urgent', 'khẩn cấp, cấp bách'],
  ['malfunction', 'sự trục trặc, sự cố'],
  ['malfunction', 'hoạt động sai, gặp trục trặc'],
  ['productive', 'có năng suất, hiệu quả'],
];
