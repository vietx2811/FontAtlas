/**
 * Bộ chữ mẫu theo ngôn ngữ cho nút "Aa" (chọn từ danh sách thả xuống). Mỗi bộ: một dòng mẫu + một đoạn văn.
 *
 * NGUỒN (bắt buộc ghi): mọi ĐOẠN VĂN (`para`) do FontAtlas tự viết cho dự án này. Mỗi DÒNG MẪU (`line`) hoặc do
 * FontAtlas tự viết, hoặc là câu pangram/ngữ liệu truyền thống đã thuộc phạm vi công cộng (ghi ở `src`):
 *   - 'own'      : tự viết;
 *   - 'pangram'  : câu pangram quen thuộc, lưu truyền rộng rãi, không thuộc về tác phẩm nào có bản quyền;
 *   - 'classic'  : văn bản cổ thuộc phạm vi công cộng (Thiên tự văn, bài Iroha).
 * Không trích tác phẩm còn bản quyền. Chữ mẫu là nội dung, không phải chuỗi giao diện nên không dịch;
 * chỉ tên bộ (`sample.set.<id>`) được dịch vi + en.
 */
export type SampleSetId = 'en' | 'vi' | 'latinExt' | 'ru' | 'el' | 'ar' | 'he' | 'hi' | 'th' | 'ja' | 'zh' | 'ko';

export interface SampleSet {
  id: SampleSetId;
  /** Thẻ ngôn ngữ BCP 47 (để trình duyệt chọn đúng kiểu chữ Hán/Nhật…). */
  lang: string;
  /** Hướng viết; chữ Ả Rập, Do Thái viết từ phải sang trái. */
  dir: 'ltr' | 'rtl';
  src: 'own' | 'pangram' | 'classic';
  line: string;
  para: string;
}

export const SAMPLE_SETS: readonly SampleSet[] = [
  { id: 'en', lang: 'en', dir: 'ltr', src: 'pangram',
    line: 'The quick brown fox jumps over the lazy dog',
    para: 'Good typography is quiet. It carries words to the reader without asking to be noticed, and it rewards a second, slower look at the shape of every letter.' },
  { id: 'vi', lang: 'vi', dir: 'ltr', src: 'pangram',
    line: 'Do bạch kim rất quý nên sẽ để lắp vô xương',
    para: 'Chữ viết là hình hài của tiếng nói. Một bộ chữ tốt giữ nguyên dấu thanh và dấu mũ, để mỗi từ đọc lên rõ ràng, dù ở cỡ nhỏ hay cỡ lớn.' },
  { id: 'latinExt', lang: 'fr', dir: 'ltr', src: 'pangram',
    line: 'Voix ambiguë d’un cœur qui au zéphyr préfère les jattes de kiwis · Falsches Üben von Xylophonmusik quält jeden größeren Zwerg · El veloz murciélago hindú comía feliz cardillo y kiwi',
    para: 'À l’été, où que l’œil se pose, les accents guident la lecture : é, è, ê, ç, ù. Große Straßen, schöne Äpfel, über Nacht. Mañana la niña sabrá cómo escribir «piñata» sin olvidar la tilde.' },
  { id: 'ru', lang: 'ru', dir: 'ltr', src: 'pangram',
    line: 'Съешь же ещё этих мягких французских булок, да выпей чаю',
    para: 'Хороший шрифт читается легко: буквы держат ритм строки, а пробелы дают тексту дышать. Проверьте и редкие знаки — ёлка, съёмка, щётка, Й, Ы, Ъ.' },
  { id: 'el', lang: 'el', dir: 'ltr', src: 'pangram',
    line: 'Ξεσκεπάζω την ψυχοφθόρα βδελυγμία',
    para: 'Η καλή τυπογραφία δίνει στη γλώσσα ορατή μορφή. Οι τόνοι και τα διαλυτικά — ά έ ή ί ό ύ ώ ϊ ϋ — πρέπει να διαβάζονται καθαρά σε κάθε μέγεθος.' },
  { id: 'ar', lang: 'ar', dir: 'rtl', src: 'pangram',
    line: 'نص حكيم له سر قاطع وذو شأن عظيم مكتوب على ثوب أخضر وغطاء بجبل جاف',
    para: 'الخط الجيد يحمل الكلمات إلى القارئ بهدوء. تأمّل الحروف المتصلة والحركات مثل الفتحة والضمة والكسرة في كل سطر، وانظر كيف تتغير الحروف بين بداية الكلمة ووسطها ونهايتها.' },
  { id: 'he', lang: 'he', dir: 'rtl', src: 'pangram',
    line: 'דג סקרן שט בים מאוכזב ולפתע מצא חברה',
    para: 'כתב טוב נקרא בקלות. האותיות שומרות על קצב השורה, והרווחים נותנים לטקסט לנשום. בדקו גם את האותיות הסופיות: ך ם ן ף ץ.' },
  { id: 'hi', lang: 'hi', dir: 'ltr', src: 'own',
    line: 'अच्छा अक्षर पढ़ने में आसान और देखने में सुंदर होता है',
    para: 'अच्छी टाइपोग्राफ़ी भाषा को दिखने योग्य रूप देती है। मात्राएँ, संयुक्ताक्षर और शिरोरेखा हर पंक्ति में साफ़ दिखनी चाहिए: क्ष, त्र, ज्ञ, श्र, द्ध।' },
  { id: 'th', lang: 'th', dir: 'ltr', src: 'own',
    line: 'ตัวอักษรที่ดีอ่านง่ายและสวยงาม',
    para: 'ตัวพิมพ์ที่ดีทำให้ภาษามองเห็นได้ชัดเจน สระและวรรณยุกต์ เช่น เ แ โ ใ ไ และ ก่ ก้ ก๊ ก๋ ต้องวางตำแหน่งให้อ่านง่ายในทุกขนาด' },
  { id: 'ja', lang: 'ja', dir: 'ltr', src: 'classic',
    line: 'いろはにほへと ちりぬるを わかよたれそ つねならむ',
    para: 'よい書体は言葉を静かに読み手へ届けます。ひらがな、カタカナ、漢字の釣り合いを確かめてください。句読点や括弧の位置も、読みやすさの大切な一部です。' },
  { id: 'zh', lang: 'zh-Hans', dir: 'ltr', src: 'classic',
    line: '天地玄黄，宇宙洪荒',
    para: '好的字体让文字安静地抵达读者。请检查笔画的粗细、字面的大小与行距是否协调，标点符号也应当清晰可辨。' },
  { id: 'ko', lang: 'ko', dir: 'ltr', src: 'pangram',
    line: '키스의 고유조건은 입술끼리 만나야 하고 특별한 기술은 필요치 않다',
    para: '좋은 글꼴은 말을 조용히 독자에게 전해 줍니다. 자음과 모음의 균형, 받침의 위치, 문장 부호의 크기를 함께 살펴보세요.' },
];

export const sampleSetById = (id: string | null | undefined): SampleSet | undefined => SAMPLE_SETS.find(s => s.id === id);
/** Chữ mẫu đang dùng thuộc bộ nào (khớp dòng hoặc đoạn)? Chữ người dùng tự gõ thì không thuộc bộ nào. */
export const sampleSetOf = (text: string): SampleSet | undefined => SAMPLE_SETS.find(s => s.line === text || s.para === text);
