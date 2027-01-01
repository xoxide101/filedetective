/* FileCraft Names — make a foreign file name readable in English letters and safe on every system.
   Romanize and clean work with no network. English words use the browser's own translator
   (Chrome or Edge, on this device), or the engine chosen in FileCraftAI: a local LLM
   (Ollama, LM Studio, llama.cpp), a free API key (Google Gemini, Cloudflare Workers AI,
   Hugging Face) or Transformers.js in this browser. Browser and Node.
   API: window.FileCraftNames = { MAX_LEN, SAVE_MAX_LEN, MARK, splitExtOf, withNumber, romanize, cleanName, cleanPath, needsClean, isClean,
     planPaths, countChanges, scriptOf, latinLangOf, langOf, langFlag, langName, canTranslate, engineLabel, engineIsBrowser,
     lastEngine, translateText, englishName, englishPath } */
(function (root) {
  'use strict';

  const Han = (typeof require === 'function' && typeof module !== 'undefined')
    ? (function () { try { return require('./names-han.js'); } catch (e) { return null; } })()
    : root.FileCraftNamesHan;

  const MAX_LEN = 120;          /* Short-name option: stop long names at 120 characters, whole words, extension kept. */
  const SAVE_MAX_LEN = 255;     /* Hard limit so a name can be saved on disk (cleaned names are ASCII, one byte each). */
  const MARK = ' (FCCor)';      /* A name the system changed ends with (FCCor) before its extension(s). */
  const MULTI_EXT = ['tar.gz', 'tar.bz2', 'tar.xz', 'tar.zst', 'tar.lz', 'tar.lzma', 'tar.z'];
  const CREATE_TIMEOUT_MS = 60000;
  const TRANSLATE_TIMEOUT_MS = 30000;
  const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
  const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u0591-\u05c7\u0610-\u061c\u064b-\u065f\u0670\u06d6-\u06ed\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\ufff9-\ufffb]/g;

  function stripInvisible(s) {
    return String(s == null ? '' : s).replace(INVISIBLE, '');
  }

  /* ---------- letter maps ---------- */
  const LATIN = {
    'ß': 'ss', 'ẞ': 'SS', 'æ': 'ae', 'Æ': 'AE', 'œ': 'oe', 'Œ': 'OE', 'ø': 'o', 'Ø': 'O', 'đ': 'd', 'Đ': 'D',
    'ð': 'd', 'Ð': 'D', 'þ': 'th', 'Þ': 'Th', 'ł': 'l', 'Ł': 'L', 'ı': 'i', 'İ': 'I', 'ŋ': 'ng', 'Ŋ': 'Ng',
    'ħ': 'h', 'Ħ': 'H', 'ŧ': 't', 'Ŧ': 'T', 'ĸ': 'k', 'ƒ': 'f', 'ə': 'e', 'Ə': 'E', 'ɛ': 'e', 'Ɛ': 'E',
    'ʃ': 'sh', 'Ʃ': 'Sh', 'ʒ': 'zh', 'Ʒ': 'Zh', 'ʼ': "'", 'ʻ': "'",
  };
  const CYR = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo', 'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y',
    'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f',
    'х': 'kh', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'shch', 'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya',
    'і': 'i', 'ї': 'yi', 'є': 'ye', 'ґ': 'g', 'ў': 'u', 'ј': 'j', 'љ': 'lj', 'њ': 'nj', 'ћ': 'c', 'ђ': 'dj', 'џ': 'dz',
    'ѓ': 'gj', 'ќ': 'kj', 'ѕ': 'dz', 'ѐ': 'e', 'ѝ': 'i', 'ѣ': 'e', 'ѳ': 'f', 'ѵ': 'i',
  };
  const GRK = {
    'α': 'a', 'β': 'v', 'γ': 'g', 'δ': 'd', 'ε': 'e', 'ζ': 'z', 'η': 'i', 'θ': 'th', 'ι': 'i', 'κ': 'k', 'λ': 'l',
    'μ': 'm', 'ν': 'n', 'ξ': 'x', 'ο': 'o', 'π': 'p', 'ρ': 'r', 'σ': 's', 'ς': 's', 'τ': 't', 'υ': 'y', 'φ': 'f',
    'χ': 'ch', 'ψ': 'ps', 'ω': 'o', 'ά': 'a', 'έ': 'e', 'ή': 'i', 'ί': 'i', 'ό': 'o', 'ύ': 'y', 'ώ': 'o',
    'ϊ': 'i', 'ϋ': 'y', 'ΐ': 'i', 'ΰ': 'y',
  };
  const HEB = {
    'א': 'a', 'ב': 'b', 'ג': 'g', 'ד': 'd', 'ה': 'h', 'ו': 'v', 'ז': 'z', 'ח': 'kh', 'ט': 't', 'י': 'y', 'כ': 'k',
    'ך': 'k', 'ל': 'l', 'מ': 'm', 'ם': 'm', 'נ': 'n', 'ן': 'n', 'ס': 's', 'ע': 'a', 'פ': 'p', 'ף': 'p', 'צ': 'ts',
    'ץ': 'ts', 'ק': 'k', 'ר': 'r', 'ש': 'sh', 'ת': 't',
  };
  const ARA = {
    'ا': 'a', 'أ': 'a', 'إ': 'i', 'آ': 'a', 'ٱ': 'a', 'ب': 'b', 'پ': 'p', 'ت': 't', 'ث': 'th', 'ج': 'j', 'چ': 'ch',
    'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'dh', 'ر': 'r', 'ز': 'z', 'ژ': 'zh', 'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd',
    'ط': 't', 'ظ': 'z', 'ع': 'a', 'غ': 'gh', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ک': 'k', 'گ': 'g', 'ل': 'l', 'م': 'm',
    'ن': 'n', 'و': 'w', 'ؤ': 'u', 'ه': 'h', 'ة': 'a', 'ء': '', 'ي': 'y', 'ی': 'y', 'ى': 'a', 'ئ': 'i', 'ے': 'e',
    'ٹ': 't', 'ڈ': 'd', 'ڑ': 'r', 'ں': 'n', 'ھ': 'h', 'ۀ': 'a', 'ە': 'a', 'ۆ': 'o', 'ۇ': 'u', 'ې': 'e', 'ۈ': 'u',
    'ۋ': 'w',
  };
  const HY = {
    'ա': 'a', 'բ': 'b', 'գ': 'g', 'դ': 'd', 'ե': 'e', 'զ': 'z', 'է': 'e', 'ը': 'y', 'թ': 't', 'ժ': 'zh', 'ի': 'i',
    'լ': 'l', 'խ': 'kh', 'ծ': 'ts', 'կ': 'k', 'հ': 'h', 'ձ': 'dz', 'ղ': 'gh', 'ճ': 'ch', 'մ': 'm', 'յ': 'y', 'ն': 'n',
    'շ': 'sh', 'ո': 'o', 'չ': 'ch', 'պ': 'p', 'ջ': 'j', 'ռ': 'r', 'ս': 's', 'վ': 'v', 'տ': 't', 'ր': 'r', 'ց': 'ts',
    'ւ': 'u', 'փ': 'p', 'ք': 'k', 'օ': 'o', 'ֆ': 'f', 'և': 'ev',
  };
  const KA = {
    'ა': 'a', 'ბ': 'b', 'გ': 'g', 'დ': 'd', 'ე': 'e', 'ვ': 'v', 'ზ': 'z', 'თ': 't', 'ი': 'i', 'კ': 'k', 'ლ': 'l',
    'მ': 'm', 'ნ': 'n', 'ო': 'o', 'პ': 'p', 'ჟ': 'zh', 'რ': 'r', 'ს': 's', 'ტ': 't', 'უ': 'u', 'ფ': 'p', 'ქ': 'k',
    'ღ': 'gh', 'ყ': 'q', 'შ': 'sh', 'ჩ': 'ch', 'ც': 'ts', 'ძ': 'dz', 'წ': 'ts', 'ჭ': 'ch', 'ხ': 'kh', 'ჯ': 'j', 'ჰ': 'h',
  };
  const SYMBOLS = {
    '“': '"', '”': '"', '„': '"', '‟': '"', '‘': "'", '’': "'", '‚': "'", '‛': "'", '«': '"', '»': '"', '‹': '"', '›': '"',
    '–': '-', '—': '-', '―': '-', '−': '-', '‐': '-', '‑': '-', '‒': '-', '…': '...', '•': ' ', '·': ' ', '×': 'x', '÷': '/',
    '±': '+-', '°': ' deg', '©': '(c)', '®': '(r)', '™': 'tm', '№': 'No.', '〜': '~', '～': '~', '・': ' ', '。': '.', '、': ',',
    '「': '"', '」': '"', '『': '"', '』': '"', '【': '[', '】': ']', '〈': '<', '〉': '>', '《': '"', '》': '"',
    '！': '!', '？': '?', '：': ':', '；': ';', '，': ',', '．': '.', '￥': 'yen', '¥': 'yen', '€': 'EUR', '£': 'GBP', '¢': 'c',
    '½': '1-2', '¼': '1-4', '¾': '3-4', '′': "'", '″': '"',
  };
  const DIGITS = [
    [0x0660, 'ar'], [0x06f0, 'fa'], [0x0966, 'hi'], [0x09e6, 'bn'], [0x0a66, 'pa'], [0x0ae6, 'gu'], [0x0be6, 'ta'],
    [0x0c66, 'te'], [0x0ce6, 'kn'], [0x0d66, 'ml'], [0x0e50, 'th'], [0x0ed0, 'lo'], [0x1040, 'my'],
  ];

  /* ---------- kana ---------- */
  const HIRA = {
    'あ': 'a', 'い': 'i', 'う': 'u', 'え': 'e', 'お': 'o', 'か': 'ka', 'き': 'ki', 'く': 'ku', 'け': 'ke', 'こ': 'ko',
    'さ': 'sa', 'し': 'shi', 'す': 'su', 'せ': 'se', 'そ': 'so', 'た': 'ta', 'ち': 'chi', 'つ': 'tsu', 'て': 'te', 'と': 'to',
    'な': 'na', 'に': 'ni', 'ぬ': 'nu', 'ね': 'ne', 'の': 'no', 'は': 'ha', 'ひ': 'hi', 'ふ': 'fu', 'へ': 'he', 'ほ': 'ho',
    'ま': 'ma', 'み': 'mi', 'む': 'mu', 'め': 'me', 'も': 'mo', 'や': 'ya', 'ゆ': 'yu', 'よ': 'yo', 'ら': 'ra', 'り': 'ri',
    'る': 'ru', 'れ': 're', 'ろ': 'ro', 'わ': 'wa', 'ゐ': 'i', 'ゑ': 'e', 'を': 'o', 'ん': 'n', 'が': 'ga', 'ぎ': 'gi',
    'ぐ': 'gu', 'げ': 'ge', 'ご': 'go', 'ざ': 'za', 'じ': 'ji', 'ず': 'zu', 'ぜ': 'ze', 'ぞ': 'zo', 'だ': 'da', 'ぢ': 'ji',
    'づ': 'zu', 'で': 'de', 'ど': 'do', 'ば': 'ba', 'び': 'bi', 'ぶ': 'bu', 'べ': 'be', 'ぼ': 'bo', 'ぱ': 'pa', 'ぴ': 'pi',
    'ぷ': 'pu', 'ぺ': 'pe', 'ぽ': 'po', 'ゔ': 'vu', 'ゎ': 'wa', 'ゕ': 'ka', 'ゖ': 'ke', 'ぁ': 'a', 'ぃ': 'i', 'ぅ': 'u',
    'ぇ': 'e', 'ぉ': 'o', 'ゃ': 'ya', 'ゅ': 'yu', 'ょ': 'yo',
  };
  const COMBO = {
    'きゃ': 'kya', 'きゅ': 'kyu', 'きょ': 'kyo', 'しゃ': 'sha', 'しゅ': 'shu', 'しょ': 'sho', 'ちゃ': 'cha', 'ちゅ': 'chu',
    'ちょ': 'cho', 'にゃ': 'nya', 'にゅ': 'nyu', 'にょ': 'nyo', 'ひゃ': 'hya', 'ひゅ': 'hyu', 'ひょ': 'hyo', 'みゃ': 'mya',
    'みゅ': 'myu', 'みょ': 'myo', 'りゃ': 'rya', 'りゅ': 'ryu', 'りょ': 'ryo', 'ぎゃ': 'gya', 'ぎゅ': 'gyu', 'ぎょ': 'gyo',
    'じゃ': 'ja', 'じゅ': 'ju', 'じょ': 'jo', 'びゃ': 'bya', 'びゅ': 'byu', 'びょ': 'byo', 'ぴゃ': 'pya', 'ぴゅ': 'pyu',
    'ぴょ': 'pyo', 'ふぁ': 'fa', 'ふぃ': 'fi', 'ふぇ': 'fe', 'ふぉ': 'fo', 'てぃ': 'ti', 'でぃ': 'di', 'とぅ': 'tu',
    'どぅ': 'du', 'うぃ': 'wi', 'うぇ': 'we', 'うぉ': 'wo', 'ゔぁ': 'va', 'ゔぃ': 'vi', 'ゔぇ': 've', 'ゔぉ': 'vo',
  };
  const JAMO = {
    'ㄱ': 'g', 'ㄴ': 'n', 'ㄷ': 'd', 'ㄹ': 'r', 'ㅁ': 'm', 'ㅂ': 'b', 'ㅅ': 's', 'ㅇ': 'ng', 'ㅈ': 'j', 'ㅊ': 'ch', 'ㅋ': 'k',
    'ㅌ': 't', 'ㅍ': 'p', 'ㅎ': 'h', 'ㄲ': 'kk', 'ㄸ': 'tt', 'ㅃ': 'pp', 'ㅆ': 'ss', 'ㅉ': 'jj',
    'ㅏ': 'a', 'ㅑ': 'ya', 'ㅓ': 'eo', 'ㅕ': 'yeo', 'ㅗ': 'o', 'ㅛ': 'yo', 'ㅜ': 'u', 'ㅠ': 'yu', 'ㅡ': 'eu', 'ㅣ': 'i',
    'ㅐ': 'ae', 'ㅒ': 'yae', 'ㅔ': 'e', 'ㅖ': 'ye', 'ㅘ': 'wa', 'ㅙ': 'wae', 'ㅚ': 'oe', 'ㅝ': 'wo', 'ㅞ': 'we', 'ㅟ': 'wi', 'ㅢ': 'ui',
  };
  const HANGUL_L = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
  const HANGUL_V = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
  const HANGUL_T = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'p', 'l', 'l', 'lp', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];

  /* ---------- Devanagari ---------- */
  const DEVA_C = {
    'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny', 'ट': 't',
    'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph',
    'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
    'ळ': 'l', 'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f', 'य़': 'y',
  };
  const DEVA_V = { 'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o' };
  const DEVA_M = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e' };
  const DEVA_OTHER = { 'ं': 'n', 'ँ': 'n', 'ः': 'h', '़': '', 'ऽ': '', '।': '.' };

  /* ---------- Thai ---------- */
  const THAI_C = {
    'ก': 'k', 'ข': 'kh', 'ฃ': 'kh', 'ค': 'kh', 'ฅ': 'kh', 'ฆ': 'kh', 'ง': 'ng', 'จ': 'ch', 'ฉ': 'ch', 'ช': 'ch', 'ซ': 's',
    'ฌ': 'ch', 'ญ': 'y', 'ฎ': 'd', 'ฏ': 't', 'ฐ': 'th', 'ฑ': 'th', 'ฒ': 'th', 'ณ': 'n', 'ด': 'd', 'ต': 't', 'ถ': 'th',
    'ท': 'th', 'ธ': 'th', 'น': 'n', 'บ': 'b', 'ป': 'p', 'ผ': 'ph', 'ฝ': 'f', 'พ': 'ph', 'ฟ': 'f', 'ภ': 'ph', 'ม': 'm',
    'ย': 'y', 'ร': 'r', 'ล': 'l', 'ว': 'w', 'ศ': 's', 'ษ': 's', 'ส': 's', 'ห': 'h', 'ฬ': 'l', 'อ': 'o', 'ฮ': 'h',
  };
  const THAI_V = {
    'ะ': 'a', 'ั': 'a', 'า': 'a', 'ำ': 'am', 'ิ': 'i', 'ี': 'i', 'ึ': 'ue', 'ื': 'ue', 'ุ': 'u', 'ู': 'u', 'เ': 'e', 'แ': 'ae',
    'โ': 'o', 'ใ': 'ai', 'ไ': 'ai', 'ๅ': 'a', 'ๆ': '', '็': '', '่': '', '้': '', '๊': '', '๋': '', '์': '', 'ํ': '', 'ฺ': '',
  };

  /* ---------- Han table ---------- */
  let hanMap = null;
  function hanInit() {
    if (hanMap) return hanMap;
    hanMap = new Map();
    if (Han && Han.HAN && Han.PY && Han.JA) {
      const py = Han.PY.split(' '), ja = Han.JA.split(' ');
      for (let i = 0; i < Han.HAN.length; i++) {
        const a = py[i] === '-' ? '' : py[i], b = ja[i] === '-' ? '' : ja[i];
        if (a || b) hanMap.set(Han.HAN.charAt(i), [a, b]);
      }
    }
    return hanMap;
  }
  function isHanCp(cp) { return (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0xf900 && cp <= 0xfaff); }
  function hanReading(ch, useJa) {
    const m = hanInit();
    const r = m.get(ch);
    if (!r) return '';
    return useJa ? (r[1] || r[0]) : (r[0] || r[1]);
  }

  /* ---------- romanize ---------- */
  function mapLookup(map, ch) {
    const low = ch.toLowerCase();
    const v = map[low];
    if (v === undefined) return null;
    return ch !== low ? v.charAt(0).toUpperCase() + v.slice(1) : v;
  }
  function toHira(cp) {
    if (cp >= 0x30a1 && cp <= 0x30f6) return String.fromCodePoint(cp - 0x60);
    return String.fromCodePoint(cp);
  }
  function kanaCp(cp) { return (cp >= 0x3041 && cp <= 0x30ff) || (cp >= 0x31f0 && cp <= 0x31ff) || (cp >= 0xff66 && cp <= 0xff9f); }
  function hangulCp(cp) { return cp >= 0xac00 && cp <= 0xd7a3; }
  function digitOf(cp) {
    for (const [base] of DIGITS) {
      if (cp >= base && cp <= base + 9) return String(cp - base);
    }
    return '';
  }

  function romanize(input, opts) {
    if (input == null) return '';
    const s = stripInvisible(String(input).normalize('NFKC'));
    const chars = Array.from(s);
    const useJa = opts && opts.japanese != null ? !!opts.japanese : /[\u3041-\u30ff\u31f0-\u31ff]/.test(s);
    let out = '';
    let sokuon = false;
    let prevKana = 0;
    const emit = (txt) => {
      if (!txt) return;
      if (sokuon) {
        sokuon = false;
        if (/^ch/i.test(txt)) txt = 't' + txt;
        else if (/^[a-z]/i.test(txt)) txt = txt.charAt(0) + txt;
      }
      out += txt;
    };
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const cp = ch.codePointAt(0);
      if (cp < 0x80) { out += ch; prevKana = 0; continue; }
      if (cp === 0x30fc) { // long vowel mark
        for (let k = out.length - 1; k >= 0; k--) { if (/[aeiou]/i.test(out.charAt(k))) { emit(out.charAt(k)); break; } }
        continue;
      }
      if (cp === 0x30fb || cp === 0xff65) { out += ' '; prevKana = 0; continue; }
      if (kanaCp(cp)) {
        const norm = toHira(cp);
        // A word break between hiragana and katakana (の + ファイル -> no fairu).
        const cls = (cp >= 0x30a1 && cp <= 0x30f6) ? 2 : 1;
        if (prevKana && prevKana !== cls && out && !/ $/.test(out)) out += ' ';
        prevKana = cls;
        if (norm === 'っ') { sokuon = true; continue; }
        if (norm === '゛' || norm === '゜' || norm === 'ゝ' || norm === 'ゞ' || norm === 'ヽ' || norm === 'ヾ') continue;
        const nextCp = i + 1 < chars.length ? chars[i + 1].codePointAt(0) : 0;
        const combo = kanaCp(nextCp) ? COMBO[norm + toHira(nextCp)] : null;
        if (combo) { emit(combo); i++; continue; }
        const r = HIRA[norm];
        if (r) { emit(r); continue; }
        out += ' ';
        continue;
      }
      prevKana = 0;
      if (isHanCp(cp)) {
        const r = hanReading(ch, useJa);
        if (r) out += ' ' + r + ' ';
        else out += ' ';
        continue;
      }
      if (hangulCp(cp)) {
        const n = cp - 0xac00;
        out += HANGUL_L[Math.floor(n / 588)] + HANGUL_V[Math.floor((n % 588) / 28)] + HANGUL_T[n % 28];
        continue;
      }
      if (cp >= 0x3130 && cp <= 0x318f) { const j = JAMO[ch]; if (j !== undefined) out += j; continue; }
      if (cp >= 0x0900 && cp <= 0x097f) { // Devanagari
        if (DEVA_C[ch]) {
          let txt = DEVA_C[ch];
          const nx = chars[i + 1] || '';
          if (nx === '्') { i++; }
          else if (DEVA_M[nx] !== undefined) { txt += DEVA_M[nx]; i++; }
          else if (nx === '़') { /* nukta on next step */ }
          else txt += 'a';
          out += txt;
          continue;
        }
        if (DEVA_V[ch] || DEVA_OTHER[ch] !== undefined) { out += DEVA_V[ch] || DEVA_OTHER[ch]; continue; }
        if (DEVA_M[ch] !== undefined) { out += DEVA_M[ch]; continue; }
        if (cp >= 0x0966 && cp <= 0x096f) { out += String(cp - 0x0966); continue; }
        continue;
      }
      if (cp >= 0x0e00 && cp <= 0x0e7f) { // Thai
        if ('เแโใไ'.indexOf(ch) >= 0) {
          const nx = chars[i + 1] || '';
          if (THAI_C[nx]) { out += THAI_C[nx] + THAI_V[ch]; i++; continue; }
          out += THAI_V[ch]; continue;
        }
        if (THAI_C[ch]) { out += THAI_C[ch]; continue; }
        if (THAI_V[ch] !== undefined) { out += THAI_V[ch]; continue; }
        continue;
      }
      const digit = digitOf(cp);
      if (digit !== '') { out += digit; continue; }
      if (LATIN[ch] !== undefined) { out += LATIN[ch]; continue; }
      const cyr = mapLookup(CYR, ch);
      if (cyr !== null) { out += cyr; continue; }
      const grk = mapLookup(GRK, ch);
      if (grk !== null) { out += grk; continue; }
      const heb = mapLookup(HEB, ch);
      if (heb !== null) { out += heb; continue; }
      const ara = mapLookup(ARA, ch);
      if (ara !== null) { out += ara; continue; }
      const hy = mapLookup(HY, ch);
      if (hy !== null) { out += hy; continue; }
      const ka = mapLookup(KA, ch);
      if (ka !== null) { out += ka; continue; }
      // Latin letter with an accent (é, ñ, ü, č …): keep the base letter
      const d = ch.normalize('NFD');
      if (d.length > 1 && /^[\u0300-\u036f]+$/.test(d.slice(1))) {
        const base = d.charAt(0);
        if (base.codePointAt(0) < 0x80) { out += base; continue; }
      }
      if (SYMBOLS[ch] !== undefined) { out += SYMBOLS[ch]; continue; }
      // A mark that stands alone, or a symbol FileCraft has no letter for: separate the words.
      if (/[\u0300-\u036f\u2000-\u206f\u2e00-\u2e7f]/.test(ch)) continue;
      out += ' ';
    }
    return out;
  }

  /* ---------- safe names ---------- */
  function tidy(text) {
    let t = String(text == null ? '' : text).normalize('NFKC');
    t = stripInvisible(t);
    t = t.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, ' ');
    t = t.replace(/[^\x20-\x7e]/g, ' ');
    t = t.replace(/\s+/g, ' ').trim();
    t = t.replace(/(?:\s*-\s*){2,}/g, ' - ');
    t = t.replace(/[ .\-]+$/, '');
    t = t.replace(/\s+/g, ' ').trim();
    return t;
  }
  function splitExtOf(s) {
    const str = String(s == null ? '' : s);
    const low = str.toLowerCase();
    /* Multi extensions such as .tar.gz stay whole after the (FCCor) mark. */
    for (const m of MULTI_EXT) {
      const suffix = '.' + m;
      if (low.length > suffix.length && low.slice(-suffix.length) === suffix) return { stem: str.slice(0, str.length - suffix.length), ext: str.slice(str.length - suffix.length) };
    }
    const dot = str.lastIndexOf('.');
    if (dot > 0 && dot < str.length - 1 && /^[A-Za-z0-9]{1,12}$/.test(str.slice(dot + 1))) return { stem: str.slice(0, dot), ext: '.' + str.slice(dot + 1) };
    return { stem: str, ext: '' };
  }
  function stripMark(stem) {
    return /\(FCCor\)$/.test(stem) ? stem.replace(/ ?\(FCCor\)$/, '').replace(/[ .\-]+$/, '') : stem;
  }
  /* Name with a duplicate number: the number goes before the (FCCor) mark and the extension(s). */
  function withNumber(name, n) {
    const sp = splitExtOf(name);
    const marked = /\(FCCor\)$/.test(sp.stem);
    const base = marked ? stripMark(sp.stem) : sp.stem;
    return base + ' (' + n + ')' + (marked ? MARK : '') + sp.ext;
  }
  function cleanNameInfo(name, opts) {
    opts = opts || {};
    const rawS = String(name == null ? '' : name).normalize('NFKC').trim();
    const s = stripInvisible(rawS);
    const sp = splitExtOf(s);
    const ext = sp.ext;
    const wasMarked = /\(FCCor\)$/.test(sp.stem);
    const origNatural = (wasMarked ? stripMark(sp.stem) : sp.stem) + ext;
    let rawStem;
    if (opts.stem !== undefined && opts.stem !== null) rawStem = tidy(opts.stem);
    else rawStem = tidy(romanize(sp.stem, opts));
    let stem = stripMark(rawStem);
    if (!stem || /^\.+$/.test(stem)) stem = 'file';
    if (RESERVED.test(stem)) stem = '_' + stem;
    /* A name the system changed ends with (FCCor) before its extension(s); a marked name stays marked once. */
    const changed = (stem + ext) !== origNatural || rawS !== s;
    let keepMark = changed || wasMarked;
    const max = opts.maxLen || (opts.short ? MAX_LEN : SAVE_MAX_LEN);
    let room = Math.max(8, max - ext.length - (keepMark ? MARK.length : 0));
    let limit = 0;
    if (stem.length > room) {
      limit = max;
      /* A shortened name is a change by the system too, so make room for the mark. */
      keepMark = true;
      room = Math.max(8, max - ext.length - MARK.length);
      /* Stop at a word boundary when one is in the second half of the room, so no word is cut in two. */
      let cut = stem.slice(0, room);
      const soft = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('-'));
      if (soft >= Math.floor(room / 2)) cut = cut.slice(0, soft);
      stem = cut.replace(/[ .\-]+$/, '');
      if (!stem || /^\.+$/.test(stem)) stem = 'file';
      if (RESERVED.test(stem)) stem = '_' + stem;
    }
    return { name: stem + (keepMark ? MARK : '') + ext, shortened: limit > 0, limit: limit };
  }
  function cleanName(name, opts) { return cleanNameInfo(name, opts).name; }
  function cleanPathInfo(path, opts) {
    const parts = String(path == null ? '' : path).split('/');
    const out = [];
    let limit = 0;
    for (const p of parts) {
      if (p === '') continue;
      const r = cleanNameInfo(p, opts);
      if (r.limit) limit = Math.max(limit, r.limit);
      out.push(r.name);
    }
    return { path: out.join('/'), shortened: limit > 0, limit: limit };
  }
  function cleanPath(path, opts) { return cleanPathInfo(path, opts).path; }
  function needsClean(name) {
    const s = String(name == null ? '' : name);
    return cleanName(s) !== s;
  }
  function isClean(name) { return !needsClean(name); }

  function uniqueName(path, used) {
    const dir = path.endsWith('/');
    const body = dir ? path.slice(0, -1) : path;
    const slash = body.lastIndexOf('/');
    const folder = slash >= 0 ? body.slice(0, slash + 1) : '';
    const file = slash >= 0 ? body.slice(slash + 1) : body;
    let cand = path, n = 2;
    while (used.has(cand.toLowerCase())) { cand = folder + withNumber(file, n) + (dir ? '/' : ''); n++; }
    used.add(cand.toLowerCase());
    return cand;
  }
  function planPaths(names, opts) {
    const used = new Set();
    const out = [];
    for (const raw of names || []) {
      const oldName = String(raw == null ? '' : raw);
      const dir = /\/$/.test(oldName);
      const body = dir ? oldName.replace(/\/+$/, '') : oldName;
      const info = cleanPathInfo(body, opts);
      let cleaned = info.path;
      if (!cleaned) cleaned = 'file';
      let newName = dir ? cleaned + '/' : cleaned;
      if (dir) newName = newName.replace(/\/+$/, '') + '/';
      newName = uniqueName(newName, used);
      out.push({ oldName, newName, changed: newName !== oldName, shortened: info.shortened, limit: info.limit });
    }
    return out;
  }
  function countChanges(names, opts) {
    let n = 0;
    for (const r of planPaths(names, opts)) if (r.changed) n++;
    return n;
  }
  /* Plan clean names for a folder tree: items [{ rel, dir, name?, shortened?, limit? }]. rel uses '/' with no
     trailing slash. A folder is cleaned once and its children use the new folder name. Names in one folder
     (folders and files together) stay unique: a clash gets a number (2), (3). Returns rows in input order. */
  function planTree(items, opts) {
    const list = Array.isArray(items) ? items : [];
    const out = list.map(() => null);
    const byRel = new Map();
    const taken = new Map();
    const cleanBase = (it) => {
      if (it && it.name !== undefined && it.name !== null) return { name: String(it.name), shortened: !!it.shortened, limit: it.limit || 0 };
      const rel = String(it && it.rel || '').replace(/^\/+|\/+$/g, '');
      return cleanNameInfo(rel.slice(rel.lastIndexOf('/') + 1), opts);
    };
    const dirs = [], files = [];
    list.forEach((it, i) => { if (it && it.dir) dirs.push(i); else files.push(i); });
    const depth = (i) => String(list[i].rel || '').split('/').filter(Boolean).length;
    dirs.sort((a, b) => depth(a) - depth(b) || a - b);
    const planOne = (i) => {
      const it = list[i] || {};
      const oldRel = String(it.rel || '').replace(/^\/+|\/+$/g, '');
      const slash = oldRel.lastIndexOf('/');
      const oldParent = slash >= 0 ? oldRel.slice(0, slash) : '';
      const info = cleanBase(it);
      const cand = info.name || (it.dir ? 'folder' : 'file');
      if (!taken.has(oldParent)) taken.set(oldParent, new Set());
      const used = taken.get(oldParent);
      let name = cand, n = 2;
      while (used.has(name.toLowerCase())) { name = withNumber(cand, n); n++; }
      used.add(name.toLowerCase());
      let newParent = oldParent;
      const p = oldParent ? byRel.get(oldParent) : -1;
      if (p >= 0 && out[p]) newParent = out[p].newRel;
      const newRel = newParent ? newParent + '/' + name : name;
      out[i] = { oldRel: oldRel, newRel: newRel, dir: !!it.dir, changed: newRel !== oldRel, shortened: !!info.shortened || (info.limit || 0) > 0, limit: info.limit || 0 };
      byRel.set(oldRel, i);
    };
    for (const i of dirs) planOne(i);
    for (const i of files) planOne(i);
    return out;
  }

  /* ---------- language and English words (browser translator, on this device) ---------- */
  const LANG_NAMES = {
    en: 'English', zh: 'Chinese', ja: 'Japanese', ko: 'Korean', ru: 'Russian', uk: 'Ukrainian', el: 'Greek', he: 'Hebrew', ar: 'Arabic',
    hi: 'Hindi', bn: 'Bengali', pa: 'Punjabi', gu: 'Gujarati', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam',
    th: 'Thai', hy: 'Armenian', ka: 'Georgian',
    fr: 'French', de: 'German', es: 'Spanish', it: 'Italian', pt: 'Portuguese', nl: 'Dutch', pl: 'Polish', sv: 'Swedish',
    da: 'Danish', cs: 'Czech', hu: 'Hungarian', ro: 'Romanian', tr: 'Turkish', vi: 'Vietnamese', id: 'Indonesian', fi: 'Finnish',
  };
  function langName(code) { return LANG_NAMES[code] || code || 'Unknown'; }
  function scriptOf(text) {
    const s = String(text == null ? '' : text);
    if (/[\u3041-\u30ff\u31f0-\u31ff\uff66-\uff9f]/.test(s)) return 'ja';
    if (/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/.test(s)) return 'ko';
    if (/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/.test(s)) return 'zh';
    if (/[\u0400-\u04ff]/.test(s)) return /[іїєґІЇЄҐўЎ]/.test(s) ? 'uk' : 'ru';
    if (/[\u0370-\u03ff]/.test(s)) return 'el';
    if (/[\u0590-\u05ff]/.test(s)) return 'he';
    if (/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff]/.test(s)) return 'ar';
    if (/[\u0900-\u097f]/.test(s)) return 'hi';
    if (/[\u0980-\u09ff]/.test(s)) return 'bn';
    if (/[\u0a00-\u0a7f]/.test(s)) return 'pa';
    if (/[\u0a80-\u0aff]/.test(s)) return 'gu';
    if (/[\u0b80-\u0bff]/.test(s)) return 'ta';
    if (/[\u0c00-\u0c7f]/.test(s)) return 'te';
    if (/[\u0c80-\u0cff]/.test(s)) return 'kn';
    if (/[\u0d00-\u0d7f]/.test(s)) return 'ml';
    if (/[\u0e00-\u0e7f]/.test(s)) return 'th';
    if (/[\u0530-\u058f]/.test(s)) return 'hy';
    if (/[\u10a0-\u10ff]/.test(s)) return 'ka';
    return '';
  }
  /* Latin-script names (French, German, Spanish, Italian and others): guess the language from
     special letters and common words. Returns '' for English or unclear names. */
  const EN_WORDS = 'the an and or but of to in on at for with from by about into over after before under between out up down off again then once here there when where why how all any both each few more most other some such no nor not only own same so than too very can will just dont should now is are was were be been being have has had do does did would could you he she it we they them his her its our your their this that these those what which who whom my me him us';
  const LATIN_LANGS = [
    { lang: 'fr', chars: 'èêëàâçùûîïôÿœæ', weak: 'é', words: 'le la les de du des un une et au aux ce cette ces mon ma mes ton ta tes son sa ses notre votre leur leurs pour avec dans sur par sans sous entre vers chez tres loin pres toi moi lui elle nous vous ils elles qui que quoi dont ou plus moins tout tous toute toutes jour nuit vie mort amour guerre monde homme femme fille garcon enfant roi reine prince princesse ville maison route mer ciel terre feu eau vent soleil lune etoile temps histoire film francais francaise bien mal grand grande petit petite beau belle nouveau nouvelle vieux vieille premier premiere dernier derniere' },
    { lang: 'de', chars: 'äöüß', words: 'der die das den dem des ein eine einen einem einer eines und oder aber mit von zu zum zur im in am an auf aus bei fur uber unter nach vor nicht kein keine ich du er sie es wir ihr mein meine dein deine sein seine ist sind war waren wie was wer wo wann warum auch noch nur sehr mehr alle alles welt mann frau kind konig konigin stadt haus nacht tag leben liebe krieg zeit geschichte film deutsch deutsche' },
    { lang: 'es', chars: 'ñ¿¡', words: 'el la los las un una unos unas de del al y o pero con sin por para en sobre entre hasta desde que quien cual como cuando donde muy mas menos todo toda todos todas este esta ese esa mi mis tu tus su sus nuestro nuestra es son era fue ser estar no si vida amor muerte guerra mundo hombre mujer nina nino rey reina ciudad casa noche dia tiempo historia pelicula espanol espanola' },
    { lang: 'it', chars: 'ìò', words: 'il lo la gli le un uno una di del della dei delle dello al alla dal nel nella con sul per tra fra che chi cui non sono era mio mia tuo tua suo sua questo questa quello quella molto piu meno tutto tutti vita amore morte guerra mondo uomo donna bambino bambina re regina citta casa notte giorno tempo storia film italiano italiana' },
    { lang: 'pt', chars: 'ãõ', words: 'os as um uma uns umas de do da dos das em no na nos nas por pelo pela para com sem sobre entre que quem qual como quando onde muito mais menos todo toda todos todas este esta esse essa meu minha teu tua seu sua nao sim sao era foi vida amor morte guerra mundo homem mulher menino menina rei rainha cidade casa noite dia tempo historia filme portugues portuguesa' },
    { lang: 'nl', chars: '', words: 'de het een en of maar met van tot op aan bij uit voor over onder naar niet geen ik jij hij zij wij jullie mijn jouw zijn haar ons onze is waren wie wat waar wanneer waarom ook nog alleen zeer meer alle alles wereld man vrouw kind koning koningin stad huis nacht dag leven liefde oorlog tijd verhaal film nederlands nederlandse' },
    { lang: 'fi', chars: 'äö', words: 'ja on ei se etta kun niin kuin mutta tai myos vain kaikki mies nainen lapsi kuningas kuningatar kaupunki talo yo paiva elama rakkaus sota aika tarina elokuva suomi suomalainen minun sinun han me te he ovat oli mika kuka missa milloin miksi' },
    { lang: 'hu', chars: 'őű', weak: 'áéíóöúü', words: 'az egy es de hogy nem is van volt lesz mint mi ez ezek azok nagy kis jo rossz uj regi ember no ferfi gyerek kiraly kiralyno varos haz ejszaka nappal nap elet halal szerelem szeret vagyok vagy nincs igen haboru vilag ido tortenet film magyar' },
    { lang: 'pl', chars: 'ąćęłńóśźż', words: 'na do nie sie jest jak co to ze za od po przez dla ale lub czy ten ta te moj moja twoja jego jej ich nasz nowy nowa stary stara swiat czlowiek kobieta dziecko krol krolowa miasto dom noc dzien zycie milosc wojna czas historia film polski polska' },
    { lang: 'sv', chars: 'åäö', words: 'och att det den en ett som pa av for med till fran inte jag du han hon vi ni de min mitt din ditt hans hennes var ar vara vad vem nar varfor ocksa bara mycket mer alla allt varld man kvinna barn kung drottning stad hus natt dag liv karlek krig tid historia film svensk svenska' },
    { lang: 'da', chars: 'æø', words: 'og at det den et som pa af for med til fra ikke jeg du han hun vi de min mit din dit hans hendes var er hvad hvem nar hvorfor ogsa kun meget mere alle alt verden mand kvinde barn konge dronning by hus nat dag liv kaerlighed krig tid historie film dansk danske' },
    { lang: 'cs', chars: 'čďěňřšťůž', words: 'se na do ze je jako co to za od po pro ale nebo ci ten ta ty muj moje tvoje jeho jeji jejich nas novy stary svet clovek zena dite kral kralovna mesto dum noc den zivot laska valka cas historie film cesky ceska' },
    { lang: 'ro', chars: 'ăâîșțşţ', words: 'si in de la cu pe din ce care nu este sunt era un o unui unei mei mea tau ta lui ei lor nostru noastra tot toata viata iubire moarte razboi lume barbat femeie copil rege regina oras casa noapte zi timp istorie film roman romana' },
    { lang: 'tr', chars: 'ğış', words: 've bir bu icin ile ne nasil neden nerede cok daha az butun her sey dunya adam kadin cocuk kral kralice sehir ev gece gun hayat ask savas zaman hikaye film turk turkce' },
    { lang: 'vi', chars: 'ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđ', words: 'va cua la co khong mot nhung nguoi con duoc trong cho voi da nay kia gi nha nuoc troi dat song nui ngay dem tinh yeu phim' },
    { lang: 'id', chars: '', words: 'dan yang di ke dari untuk dengan pada dalam tidak ada ini itu atau tetapi juga sudah belum akan bisa harus saya kamu dia kami kita mereka apa siapa mana kapan mengapa bagaimana semua dunia pria wanita anak raja ratu kota rumah malam hari hidup cinta perang waktu cerita film indonesia' },
  ];
  function stripMarks(s) {
    return String(s || '').toLowerCase().replace(/đ/g, 'd').replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/æ/g, 'ae').replace(/œ/g, 'oe')
      .normalize('NFD').replace(/[\u0300-\u036f\u0326\u0327]/g, '');
  }
  function latinLangOf(text) {
    const raw = String(text == null ? '' : text).toLowerCase();
    if (!raw || scriptOf(raw)) return '';
    const toks = stripMarks(raw).split(/[^a-z0-9]+/).filter((t) => t.length > 1);
    if (!toks.length) return '';
    const set = new Set(toks);
    let en = 0;
    for (const w of EN_WORDS.split(' ')) if (set.has(w)) en++;
    let best = '', bestScore = 0;
    for (const L of LATIN_LANGS) {
      let score = 0;
      for (const ch of L.chars) if (raw.indexOf(ch) >= 0) score += 2;
      if (L.weak) for (const ch of L.weak) if (raw.indexOf(ch) >= 0) score += 1;
      let wc = 0;
      for (const w of L.words.split(' ')) if (set.has(w)) wc++;
      score += Math.min(wc, 3);
      if (score > bestScore) { bestScore = score; best = L.lang; }
    }
    if (!best || bestScore <= en) return '';
    return best;
  }
  function langOf(text) { return scriptOf(text) || latinLangOf(text); }
  /* Boolean name-language flag: 'en' for English letters or words, the language code for a
     foreign name, and '' when the name has no letter or digit. */
  function langFlag(text) {
    const s = String(text == null ? '' : text);
    if (!/[0-9A-Za-z\u00c0-\u024f\u0370-\u1fff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(s)) return '';
    return langOf(s) || 'en';
  }
  function aiApi() {
    const AI = root.FileCraftAI;
    return AI && typeof AI.currentEngine === 'function' && typeof AI.translate === 'function' ? AI : null;
  }
  function engineId() {
    const AI = aiApi();
    if (!AI) return 'browser';
    if (typeof AI.getConfig === 'function') {
      try {
        const cfg = AI.getConfig();
        if (cfg && typeof cfg.engine === 'string') return cfg.engine;
      } catch (e) { /* fall through */ }
    }
    return AI.currentEngine() || 'browser';
  }
  function canTranslate() {
    const AI = aiApi();
    if (AI && engineId() !== 'browser') return typeof AI.canTranslate === 'function' ? !!AI.canTranslate() : false;
    if (typeof Translator !== 'undefined' && !!Translator && typeof Translator.create === 'function') return true;
    /* No built-in translator: the free web translator still works from a browser page with fetch. */
    return typeof window !== 'undefined' && typeof fetch === 'function';
  }
  function engineIsBrowser() { return engineId() === 'browser'; }
  function engineLabel() {
    const AI = aiApi();
    if (AI && engineId() !== 'browser' && typeof AI.engineLabel === 'function') return AI.engineLabel();
    return 'the browser built-in translator';
  }
  function withTimeout(promise, ms, message) {
    let timer = 0;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }
  const translators = new Map();
  const availCache = new Map();
  const textCache = new Map();
  const browserStalled = new Set();
  const BROWSER_STALL_MS = 5000;
  let lastEngineUsed = '';
  function lastEngine() { return lastEngineUsed; }
  /* What the browser says about its language model: 'available' (on this device), 'downloadable' or
     'downloading' (a download is needed), 'unavailable' or 'none' (no built-in translator here). */
  function builtInAvailability(lang) {
    if (browserStalled.has(lang)) return Promise.resolve('unavailable');
    if (typeof Translator === 'undefined' || !Translator || typeof Translator.create !== 'function') return Promise.resolve('none');
    if (!availCache.has(lang)) {
      const p = withTimeout(Promise.resolve().then(() => Translator.availability({ sourceLanguage: lang, targetLanguage: 'en' })), 15000, 'The browser translator did not answer.')
        .catch(() => 'unavailable');
      availCache.set(lang, p);
    }
    return availCache.get(lang);
  }
  function translatorFor(lang, status) {
    if (browserStalled.has(lang)) return Promise.reject(new Error('The browser translator is not ready.'));
    if (typeof Translator === 'undefined' || !Translator || typeof Translator.create !== 'function') return Promise.reject(new Error('This browser has no built-in translator.'));
    if (!translators.has(lang)) {
      const p = (async () => {
        const avail = await builtInAvailability(lang);
        if (avail === 'unavailable' || avail === 'none') throw new Error('The built-in translator has no ' + langName(lang) + ' to English model.');
        let lastPct = -1;
        let lastMove = Date.now();
        const started = Date.now();
        const monitor = (m) => {
          try {
            m.addEventListener('downloadprogress', (e) => {
              lastMove = Date.now();
              const pct = Math.max(0, Math.min(100, Math.round((Number(e.loaded) || 0) * 100)));
              if (pct !== lastPct) { lastPct = pct; if (typeof status === 'function') status('Getting the ' + langName(lang) + ' English model: ' + pct + '%'); }
            });
          } catch (err) { /* ignore */ }
        };
        const work = Promise.resolve().then(() => Translator.create({ sourceLanguage: lang, targetLanguage: 'en', monitor }));
        /* A ready model answers quickly and a model download shows progress. With no progress the built-in
           translator cannot start here (for example a browser that blocks the model download), so stop
           waiting and let the free web translator answer. */
        const stallMs = avail === 'available' ? 15000 : BROWSER_STALL_MS;
        let timer = 0;
        const stall = new Promise((_, reject) => {
          timer = setInterval(() => {
            if (Date.now() - lastMove > stallMs) {
              clearInterval(timer);
              if (avail !== 'available') browserStalled.add(lang);
              reject(new Error('The browser translator is not ready (the model download did not start).'));
            } else if (Date.now() - started > CREATE_TIMEOUT_MS) {
              clearInterval(timer);
              reject(new Error('The English model did not finish. Check the internet connection and try again, or use English letters.'));
            }
          }, 400);
        });
        return Promise.race([work, stall]).finally(() => clearInterval(timer));
      })();
      p.catch(() => { translators.delete(lang); });
      translators.set(lang, p);
    }
    return translators.get(lang);
  }
  /* Free web translators that work from a browser page with no key and no setup: Google's public
     translate endpoint, then MyMemory. Only the name text is sent. */
  const MY_MEMORY_CODES = { zh: 'zh-CN', he: 'iw' };
  async function webTranslate(src, lang, status) {
    if (typeof fetch !== 'function') return null;
    if (typeof status === 'function') status('Translating the name with the free web translator…');
    try {
      const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=' + encodeURIComponent(lang || 'auto') + '&tl=en&dt=t&q=' + encodeURIComponent(src);
      const res = await withTimeout(Promise.resolve().then(() => fetch(url)), 12000, 'The free web translator did not answer.');
      if (res && res.ok) {
        const j = await res.json();
        if (Array.isArray(j) && Array.isArray(j[0])) {
          const out = j[0].map((row) => (Array.isArray(row) && typeof row[0] === 'string' ? row[0] : '')).join('').trim();
          if (out) return { text: out, engine: 'Google Translate' };
        }
      }
    } catch (e) { /* try the next one */ }
    try {
      const lp = (lang ? (MY_MEMORY_CODES[lang] || lang) : 'Autodetect') + '|en';
      const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(src) + '&langpair=' + encodeURIComponent(lp);
      const res = await withTimeout(Promise.resolve().then(() => fetch(url)), 12000, 'The free web translator did not answer.');
      if (res && res.ok) {
        const j = await res.json();
        const out = j && j.responseData && typeof j.responseData.translatedText === 'string' ? j.responseData.translatedText.trim() : '';
        if (out && Number(j.responseStatus) === 200) return { text: out, engine: 'MyMemory' };
      }
    } catch (e) { /* none worked */ }
    return null;
  }
  async function translateText(text, onStatus, opts) {
    const src = String(text == null ? '' : text);
    const force = !!(opts && opts.force);
    const fresh = !!(opts && opts.fresh);
    const nonLatin = scriptOf(src);
    const lang = nonLatin || latinLangOf(src);
    if (!lang && !force) return romanize(src);
    const engine = engineId();
    const cacheKey = engine + '\n' + (lang || 'auto') + '\n' + src.toLowerCase();
    /* fresh: ask the engine again and replace the cached answer (for a per-row Try again). */
    if (!fresh && textCache.has(cacheKey)) {
      const hit = textCache.get(cacheKey);
      lastEngineUsed = (hit && hit.engine) || '';
      return (hit && hit.out !== undefined) ? hit.out : hit;
    }
    lastEngineUsed = '';
    const status = typeof onStatus === 'function' ? onStatus : function () {};
    let res;
    if (engine !== 'browser') {
      const AI = aiApi();
      if (!AI || !canTranslate()) {
        if (!nonLatin && !force) return romanize(src);
        throw new Error('The English engine is not set up. Open Language AI… and check it, or use English letters.');
      }
      if (!lang && engine === 'transformers') {
        /* Transformers.js needs a known source language: use the free web translator auto-detect. */
        const w = await webTranslate(src, '', status);
        if (!w) throw new Error('The free web translator did not answer. Check the internet connection and try again, or use English letters.');
        res = w.text;
        lastEngineUsed = 'the free web translator (' + w.engine + ')';
      } else {
        res = await AI.translate(src, { lang: lang, onStatus: status });
        lastEngineUsed = engineLabel();
      }
    } else {
      if (!canTranslate()) {
        if (!nonLatin && !force) return romanize(src);
        throw new Error('This browser has no built-in translator. Use English letters instead, or set up an engine in Language AI….');
      }
      let builtinErr = null;
      const runBuiltIn = async () => {
        const tr = await translatorFor(lang, status);
        status('Translating the name…');
        return withTimeout(Promise.resolve().then(() => tr.translate(src)), TRANSLATE_TIMEOUT_MS, 'The translation took too long. Try again, or use English letters.');
      };
      const avail = lang ? await builtInAvailability(lang) : 'none';
      if (!lang) {
        /* The name looks English or the language is not known: ask the free web translator with auto-detect. */
        const w = await webTranslate(src, '', status);
        if (!w) throw new Error('The free web translator did not answer. Check the internet connection and try again, or use English letters.');
        res = w.text;
        lastEngineUsed = 'the free web translator (' + w.engine + ')';
      } else if (avail === 'available') {
        /* The model is on this device: use the built-in translator, with the free web translator as backup. */
        try {
          res = await runBuiltIn();
          lastEngineUsed = 'the browser built-in translator';
        } catch (e) {
          builtinErr = e;
          const w = await webTranslate(src, lang, status);
          if (!w) {
            if (!nonLatin) return romanize(src);
            throw new Error((builtinErr && builtinErr.message ? builtinErr.message + ' ' : '') + 'The free web translator did not answer either. Check the internet connection and try again, or use English letters.');
          }
          res = w.text;
          lastEngineUsed = 'the free web translator (' + w.engine + ')';
        }
      } else {
        /* No model on this device yet, or no built-in translator: do not wait for a model
           download that may never start. Ask the built-in translator and the free web
           translator together and use the first answer. */
        const builtinP = runBuiltIn().then((text) => ({ text: text, builtin: true }), (e) => { builtinErr = e; return null; });
        const webP = webTranslate(src, lang, status).then((w) => (w ? { text: w.text, web: w.engine } : null), () => null);
        const first = await new Promise((resolve) => {
          let left = 2, done = false;
          const fin = (v) => { if (done) return; done = true; resolve(v); };
          builtinP.then((v) => { if (v) fin(v); else if (--left === 0) fin(null); });
          webP.then((v) => { if (v) fin(v); else if (--left === 0) fin(null); });
        });
        if (first && first.builtin) { res = first.text; lastEngineUsed = 'the browser built-in translator'; }
        else if (first && first.web) { res = first.text; lastEngineUsed = 'the free web translator (' + first.web + ')'; }
        else {
          if (!nonLatin) return romanize(src);
          throw new Error((builtinErr && builtinErr.message ? builtinErr.message + ' ' : '') + 'The free web translator did not answer either. Check the internet connection and try again, or use English letters.');
        }
      }
    }
    const out = romanize(String(res == null ? '' : res).trim()) || romanize(src);
    if (textCache.size > 3000) textCache.clear();
    textCache.set(cacheKey, { out: out, engine: lastEngineUsed });
    return out;
  }
  async function englishNameInfo(name, onStatus, opts) {
    const s = stripInvisible(String(name == null ? '' : name).normalize('NFKC')).trim();
    const sp = splitExtOf(s);
    const force = !!(opts && opts.force);
    const fresh = !!(opts && opts.fresh);
    if (!langOf(sp.stem) && !force) return cleanNameInfo(s, opts);
    const tr = await translateText(sp.stem, onStatus, { force: force, fresh: fresh });
    return cleanNameInfo(s, Object.assign({}, opts || {}, { stem: tr }));
  }
  async function englishName(name, onStatus, opts) { return (await englishNameInfo(name, onStatus, opts)).name; }
  async function englishPathInfo(path, onStatus, opts) {
    const parts = String(path == null ? '' : path).split('/').filter(Boolean);
    const out = [];
    let shortened = false;
    for (const p of parts) {
      const r = await englishNameInfo(p, onStatus, opts);
      if (r.shortened) shortened = true;
      out.push(r.name);
    }
    return { path: out.join('/'), shortened: shortened };
  }
  async function englishPath(path, onStatus, opts) { return (await englishPathInfo(path, onStatus, opts)).path; }

  const api = {
    MAX_LEN, SAVE_MAX_LEN, MARK, splitExtOf, withNumber, romanize, cleanName, cleanNameInfo, cleanPath, cleanPathInfo, needsClean, isClean, planPaths, planTree, countChanges,
    scriptOf, latinLangOf, langOf, langFlag, langName, canTranslate, engineLabel, engineIsBrowser, lastEngine, translateText, englishName, englishNameInfo, englishPath, englishPathInfo,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftNames = api;
})(typeof window !== 'undefined' ? window : globalThis);
