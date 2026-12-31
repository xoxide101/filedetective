/* FileCraft Names — make a foreign file name readable in English letters and safe on every system.
   Romanize and clean work with no network. English words use the browser's own translator
   (Chrome or Edge, on this device), or the engine chosen in FileCraftAI: a local LLM
   (Ollama, LM Studio, llama.cpp), a free API key (Google Gemini, Cloudflare Workers AI,
   Hugging Face) or Transformers.js in this browser. Browser and Node.
   API: window.FileCraftNames = { MAX_LEN, romanize, cleanName, cleanPath, needsClean, isClean,
     planPaths, countChanges, scriptOf, langName, canTranslate, engineLabel, translateText, englishName, englishPath } */
(function (root) {
  'use strict';

  const Han = (typeof require === 'function' && typeof module !== 'undefined')
    ? (function () { try { return require('./names-han.js'); } catch (e) { return null; } })()
    : root.FileCraftNamesHan;

  const MAX_LEN = 120;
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
    const dot = s.lastIndexOf('.');
    if (dot > 0 && dot < s.length - 1 && /^[A-Za-z0-9]{1,12}$/.test(s.slice(dot + 1))) return { stem: s.slice(0, dot), ext: '.' + s.slice(dot + 1) };
    return { stem: s, ext: '' };
  }
  function cleanName(name, opts) {
    opts = opts || {};
    const s = stripInvisible(String(name == null ? '' : name).normalize('NFKC')).trim();
    const sp = splitExtOf(s);
    const ext = sp.ext;
    let stem;
    if (opts.stem !== undefined && opts.stem !== null) stem = tidy(opts.stem);
    else stem = tidy(romanize(sp.stem, opts));
    if (!stem || /^\.+$/.test(stem)) stem = 'file';
    if (RESERVED.test(stem)) stem = '_' + stem;
    const max = opts.maxLen || MAX_LEN;
    const room = Math.max(8, max - ext.length);
    if (stem.length > room) {
      stem = stem.slice(0, room).replace(/[ .\-]+$/, '');
      if (!stem || /^\.+$/.test(stem)) stem = 'file';
      if (RESERVED.test(stem)) stem = '_' + stem;
    }
    return stem + ext;
  }
  function cleanPath(path, opts) {
    const parts = String(path == null ? '' : path).split('/');
    const out = [];
    for (const p of parts) if (p !== '') out.push(cleanName(p, opts));
    return out.join('/');
  }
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
    const dot = file.lastIndexOf('.');
    const stem = dot > 0 ? file.slice(0, dot) : file;
    const ext = dot > 0 ? file.slice(dot) : '';
    let cand = path, n = 2;
    while (used.has(cand.toLowerCase())) { cand = folder + stem + ' (' + n + ')' + ext + (dir ? '/' : ''); n++; }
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
      let cleaned = cleanPath(body, opts);
      if (!cleaned) cleaned = 'file';
      let newName = dir ? cleaned + '/' : cleaned;
      if (dir) newName = newName.replace(/\/+$/, '') + '/';
      newName = uniqueName(newName, used);
      out.push({ oldName, newName, changed: newName !== oldName });
    }
    return out;
  }
  function countChanges(names, opts) {
    let n = 0;
    for (const r of planPaths(names, opts)) if (r.changed) n++;
    return n;
  }

  /* ---------- language and English words (browser translator, on this device) ---------- */
  const LANG_NAMES = {
    zh: 'Chinese', ja: 'Japanese', ko: 'Korean', ru: 'Russian', uk: 'Ukrainian', el: 'Greek', he: 'Hebrew', ar: 'Arabic',
    hi: 'Hindi', bn: 'Bengali', pa: 'Punjabi', gu: 'Gujarati', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam',
    th: 'Thai', hy: 'Armenian', ka: 'Georgian',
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
    return typeof Translator !== 'undefined' && !!Translator && typeof Translator.create === 'function';
  }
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
  const textCache = new Map();
  function translatorFor(lang, status) {
    if (!translators.has(lang)) {
      const p = (async () => {
        let avail = 'unavailable';
        try {
          avail = await withTimeout(Promise.resolve().then(() => Translator.availability({ sourceLanguage: lang, targetLanguage: 'en' })), 15000, 'The browser translator did not answer.');
        } catch (e) { avail = 'unavailable'; }
        if (avail === 'unavailable') throw new Error('The built-in translator has no ' + langName(lang) + ' to English model.');
        let lastPct = -1;
        const monitor = (m) => {
          try {
            m.addEventListener('downloadprogress', (e) => {
              const pct = Math.max(0, Math.min(100, Math.round((Number(e.loaded) || 0) * 100)));
              if (pct !== lastPct) { lastPct = pct; if (typeof status === 'function') status('Getting the ' + langName(lang) + ' English model: ' + pct + '%'); }
            });
          } catch (err) { /* ignore */ }
        };
        return withTimeout(Promise.resolve().then(() => Translator.create({ sourceLanguage: lang, targetLanguage: 'en', monitor })), CREATE_TIMEOUT_MS, 'The English model did not finish. Check the internet connection and try again, or use English letters.');
      })();
      p.catch(() => { translators.delete(lang); });
      translators.set(lang, p);
    }
    return translators.get(lang);
  }
  async function translateText(text, onStatus) {
    const src = String(text == null ? '' : text);
    const lang = scriptOf(src);
    if (!lang) return romanize(src);
    const engine = engineId();
    const cacheKey = engine + '\n' + lang + '\n' + src.toLowerCase();
    if (textCache.has(cacheKey)) return textCache.get(cacheKey);
    const status = typeof onStatus === 'function' ? onStatus : function () {};
    let res;
    if (engine !== 'browser') {
      const AI = aiApi();
      if (!AI || !canTranslate()) throw new Error('The English engine is not set up. Open Language AI… and check it, or use English letters.');
      res = await AI.translate(src, { lang: lang, onStatus: status });
    } else {
      if (!canTranslate()) throw new Error('This browser has no built-in translator. Use English letters instead, or set up an engine in Language AI….');
      const tr = await translatorFor(lang, status);
      status('Translating the name…');
      res = await withTimeout(Promise.resolve().then(() => tr.translate(src)), TRANSLATE_TIMEOUT_MS, 'The translation took too long. Try again, or use English letters.');
    }
    const out = romanize(String(res == null ? '' : res).trim()) || romanize(src);
    if (textCache.size > 3000) textCache.clear();
    textCache.set(cacheKey, out);
    return out;
  }
  async function englishName(name, onStatus) {
    const s = stripInvisible(String(name == null ? '' : name).normalize('NFKC')).trim();
    const sp = splitExtOf(s);
    if (!scriptOf(sp.stem)) return cleanName(s);
    const tr = await translateText(sp.stem, onStatus);
    return cleanName(s, { stem: tr });
  }
  async function englishPath(path, onStatus) {
    const parts = String(path == null ? '' : path).split('/').filter(Boolean);
    const out = [];
    for (const p of parts) out.push(await englishName(p, onStatus));
    return out.join('/');
  }

  const api = {
    MAX_LEN, romanize, cleanName, cleanPath, needsClean, isClean, planPaths, countChanges,
    scriptOf, langName, canTranslate, engineLabel, translateText, englishName, englishPath,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftNames = api;
})(typeof window !== 'undefined' ? window : globalThis);
