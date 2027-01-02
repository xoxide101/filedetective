/* Book sections: friendly shelf names over real library classification, for organizing the books.
   Where a book goes, in order of trust (the first that answers wins, and the reason is kept to show):
     1 set by hand,
     2 the Library of Congress subjects (BISAC, such as "COMPUTERS / Programming / Object Oriented"),
     3 its Dewey number (the Library of Congress first, then Open Library or the book itself),
     4 its name: computing words beat everyday words ("Java Cookbook" is programming), then the publisher
       (O'Reilly, Packt… make computing books), then the everyday subject words,
     5 the folder it sits in, by the same name rules,
     6 a Dewey number guessed from the name.
   Browser and Node. API: window.FileCraftSections */
(function (root) {
  'use strict';

  /* Alphabetical. dewey: number prefixes, the longest matching prefix wins. */
  const SECTIONS = [
    { id: 'adult', name: 'Adult & Erotica', dewey: ['306.7'] },
    { id: 'art', name: 'Art, Drawing & Painting', dewey: ['70', '71', '73', '74', '75', '76', '745.6'] },
    { id: 'bio', name: 'Biography & Memoir', dewey: ['92'] },
    { id: 'business', name: 'Business, Money & Marketing', dewey: ['33', '65'] },
    { id: 'media', name: 'Cinema, TV & Music', dewey: ['78', '791.4'] },
    { id: 'comics', name: 'Comics & Manga', dewey: ['741.5'] },
    { id: 'ai', name: 'Computing: AI & Data', dewey: ['006.3'] },
    { id: 'hardware', name: 'Computing: Hardware & Retro', dewey: ['004', '621.39'] },
    { id: 'office', name: 'Computing: Office & Windows', dewey: ['005.5', '005.43'] },
    { id: 'code', name: 'Computing: Programming', dewey: ['000', '001', '003', '005'] },
    { id: 'security', name: 'Computing: Security & Networks', dewey: ['004.6', '005.8'] },
    { id: 'cooking', name: 'Cooking & Food', dewey: ['641'] },
    { id: 'crafts', name: 'Crafts, DIY & Hobbies', dewey: ['68', '745', '746'] },
    { id: 'design', name: 'Design, 3D & Graphics', dewey: ['006.6', '006.7', '744'] },
    { id: 'education', name: 'Education, Languages & Reference', dewey: ['0', '37', '4'] },
    { id: 'engineering', name: 'Engineering & Technology', dewey: ['6', '62', '66', '67'] },
    { id: 'fantasy', name: 'Fiction: Fantasy & Sci-Fi', dewey: [] },
    { id: 'fiction', name: 'Fiction: General & Novels', dewey: ['8'] },
    { id: 'health', name: 'Health, Body & Mind', dewey: ['15', '61'] },
    { id: 'history', name: 'History & Military', dewey: ['90', '93', '94', '95', '96', '97', '98', '99', '355', '356', '357', '358', '359'] },
    { id: 'home', name: 'Home, Garden & Architecture', dewey: ['63', '635', '64', '72'] },
    { id: 'humour', name: 'Humour & Jokes', dewey: ['808.87', '817', '827'] },
    { id: 'magazines', name: 'Magazines', dewey: [] },
    { id: 'science', name: 'Nature, Science & Maths', dewey: ['5'] },
    { id: 'photo', name: 'Photography', dewey: ['77'] },
    { id: 'religion', name: 'Religion & Philosophy', dewey: ['1', '2'] },
    { id: 'society', name: 'Society, Politics & Law', dewey: ['3'] },
    { id: 'sports', name: 'Sports, Games & Puzzles', dewey: ['79', '793', '794', '795'] },
    { id: 'travel', name: 'Travel & Places', dewey: ['91'] },
    { id: 'vehicles', name: 'Vehicles & Transport', dewey: ['629', '388'] },
  ];
  const BY_ID = new Map(SECTIONS.map((s) => [s.id, s]));
  const UNSORTED = { id: '', name: 'Unsorted' };

  /* ---------- Dewey: longest prefix wins ---------- */
  const PREFIXES = [].concat(...SECTIONS.map((s) => s.dewey.map((p) => [p, s.id]))).sort((a, b) => b[0].length - a[0].length);
  function byDewey(ddc) {
    const d = String(ddc || '').replace(/[^\d.]/g, '');
    if (!/^\d{3}/.test(d)) return '';
    const hit = PREFIXES.find(([p]) => d.startsWith(p));
    return hit ? hit[1] : '';
  }

  /* ---------- BISAC subject headings, as the Library of Congress gives them ---------- */
  const BISAC = [
    [/^COMPUTERS\b.*(artificial intelligence|machine learning|data science|data (modeling|processing)|neural|natural language)/i, 'ai'],
    [/^COMPUTERS\b.*(security|network|cloud|internet|certification|system administration|web servers)/i, 'security'],
    [/^COMPUTERS\b.*(desktop applications|spreadsheets|word processing|operating systems|microsoft office)/i, 'office'],
    [/^COMPUTERS\b.*(hardware|electronics|embedded|history)/i, 'hardware'],
    [/^COMPUTERS\b.*(graphics|image processing|design|games|animation|3d|cad)/i, 'design'],
    [/^COMPUTERS\b/i, 'code'],
    [/^FICTION\b.*(fantasy|science fiction|dystopian|cyberpunk)/i, 'fantasy'],
    [/^(FICTION|JUVENILE FICTION|POETRY|LITERARY|DRAMA)\b/i, 'fiction'],
    [/^COMICS\b/i, 'comics'],
    [/^COOKING\b/i, 'cooking'],
    [/^(CRAFTS|ANTIQUES)\b/i, 'crafts'],
    [/^ART\b/i, 'art'],
    [/^DESIGN\b/i, 'design'],
    [/^PHOTOGRAPHY\b/i, 'photo'],
    [/^(MUSIC|PERFORMING ARTS)\b/i, 'media'],
    [/^BIOGRAPHY\b/i, 'bio'],
    [/^BUSINESS\b/i, 'business'],
    [/^(EDUCATION|FOREIGN LANGUAGE|LANGUAGE ARTS|REFERENCE|STUDY AIDS|JUVENILE NONFICTION)\b/i, 'education'],
    [/^(GAMES|SPORTS)\b/i, 'sports'],
    [/^(GARDENING|HOUSE|ARCHITECTURE)\b/i, 'home'],
    [/^(HEALTH|MEDICAL|PSYCHOLOGY|SELF-HELP|FAMILY)\b/i, 'health'],
    [/^HISTORY\b/i, 'history'],
    [/^HUMOR\b/i, 'humour'],
    [/^(MATHEMATICS|SCIENCE|NATURE)\b/i, 'science'],
    [/^(PHILOSOPHY|RELIGION|BIBLES|BODY, MIND)\b/i, 'religion'],
    [/^(LAW|POLITICAL|SOCIAL SCIENCE|TRUE CRIME)\b/i, 'society'],
    [/^(TRANSPORTATION|TECHNOLOGY & ENGINEERING \/ (automotive|aeronautics))/i, 'vehicles'],
    [/^TECHNOLOGY\b/i, 'engineering'],
    [/^TRAVEL\b/i, 'travel'],
  ];
  function byBisac(list) {
    for (const s of [].concat(list || [])) {
      const hit = BISAC.find(([re]) => re.test(String(s)));
      if (hit) return { id: hit[1], subject: String(s) };
    }
    return null;
  }

  /* ---------- names: computing words first, then publishers, then everyday subjects ---------- */
  const COMPUTING = [
    ['ai', /\b(machine learning|deep learning|neural net\w*|llms?|generative ai|artificial intelligence|data scien\w*|pandas|tensorflow|pytorch|nlp|natural language processing)\b/i],
    ['security', /\b(cyber ?security|security|hack\w*|penetration|kali|network\w*|cisco|ccna|comptia|cloud|aws|azure|devops|docker|kubernetes|ansible)\b/i],
    ['office', /\b(excel|microsoft word|ms word|word (xp|20\d\d|365)|powerpoint|outlook|microsoft access|access (20\d\d|365)|office ?365|microsoft office|windows( \d+| server| xp| 7| 8| 10| 11)?|macos)\b/i],
    ['hardware', /\b(raspberry pi|arduino|esp32|electronics|atari|commodore|amiga|c64|zx spectrum|retro ?comput\w*|hardware)\b/i],
    ['design', /\b(photoshop|gimp|inkscape|illustrator|blender|3d|cad|autocad|fusion 360|unity|unreal|godot|game dev\w*|animation|vulkan|opengl|roblox|after effects|premiere)\b/i],
    ['code', /\b(python|java|javascript|typescript|c\+\+|c#|\.net|php|perl|ruby|rust|golang|go programming|kotlin|scala|swift|haskell|sql|mysql|linux|bash|powershell|regex|git|react|node\.?js|angular|django|flask|html|css|android|ios|flutter|algorithms?|programm\w*|coding|developers?|software)\b/i],
  ];
  const PUBLISHERS = /\b(o'?reilly|packt|apress|manning|no starch|wrox|sams|pragmatic|addison[- ]wesley|microsoft press|pearson it|springer)\b/i;
  const EVERYDAY = [
    ['magazines', /\b(magazines?|mags?)\b/i],
    ['comics', /\b(comics?|manga|marvel|graphic novels?|asterix)\b/i],
    ['adult', /\b(erotic\w*|adult|nudes?|playboy|penthouse|boudoir)\b/i],
    ['cooking', /\b(cook\w*|recipes?|baking|soups?|kitchen|grill\w*|vegan|bbq)\b/i],
    ['photo', /\b(photograph\w*|camera|lightroom)\b/i],
    ['art', /\b(drawing|painting|sketch\w*|watercolou?r|calligraph\w*|lettering|illustrat\w*|colou?ring)\b/i],
    ['crafts', /\b(diy|do-it-yourself|crafts?|knit\w*|crochet|sewing|woodwork\w*|quilt\w*|origami|lego|magic tricks?)\b/i],
    ['fantasy', /\b(fantasy|science fiction|sci-?fi|cyberpunk|dystop\w*)\b/i],
    ['humour', /\b(jokes?|humou?r|funny|comedy)\b/i],
    ['media', /\b(cinema|movies?|films?|music|guitar|piano|songs?)\b/i],
    ['business', /\b(business|money|marketing|financ\w*|invest\w*|freelanc\w*|sales|entrepreneur\w*|accounting|trading|bitcoin|crypto\w*)\b/i],
    ['health', /\b(health|medicine|medical|fitness|yoga|self-help|psycholog\w*|meditat\w*|anatomy|nutrition)\b/i],
    ['history', /\b(history|military|wwii|ww2|civili[sz]ation|ancient)\b/i],
    ['religion', /\b(religio\w*|bible|philosoph\w*|spiritual\w*|buddh\w*|tarot)\b/i],
    ['home', /\b(garden\w*|home|house|architect\w*|construction|interior)\b/i],
    ['vehicles', /\b(cars?|automotive|motorcycles?|aircraft|trains?|boats?)\b/i],
    ['travel', /\b(travel|lonely planet)\b/i],
    ['sports', /\b(sports?|chess|puzzles?|crosswords?|sudoku|golf|football)\b/i],
    ['science', /\b(science|physics|chemistry|biology|math\w*|astronom\w*|nature|geolog\w*)\b/i],
    ['education', /\b(english|french|spanish|german|language|education|dictionary|encyclopa?edia|quickstudy|barcharts|for dummies|idiot'?s guide|grammar|exam)\b/i],
    ['bio', /\b(biograph\w*|memoir|autobiograph\w*)\b/i],
    ['fiction', /\b(novels?|fiction|thriller|mystery|horror|romance)\b/i],
  ];
  const words = (s) => String(s || '').replace(/[_.]+/g, ' ').replace(/\s+/g, ' ');
  /* The first rule that matches in the text, with the words that decided it. */
  function byName(text) {
    const t = words(text);
    if (!t.trim()) return null;
    for (const [id, re] of COMPUTING) { const m = re.exec(t); if (m) return { id, why: '“' + m[0] + '”' }; }
    const pub = PUBLISHERS.exec(t);
    if (pub) return { id: 'code', why: 'publisher ' + pub[0] };
    for (const [id, re] of EVERYDAY) { const m = re.exec(t); if (m) return { id, why: '“' + m[0] + '”' }; }
    return null;
  }

  const out = (id, why) => { const s = BY_ID.get(id) || UNSORTED; return { id: s.id, name: s.name, why }; };

  /* Which section a book goes in, and why. */
  function sectionOf(item) {
    const it = item || {};
    if (it.section && BY_ID.has(it.section)) return out(it.section, 'set by you');
    if (it.shelf === 'magazines' || it.shelf === 'newspapers') return out('magazines', 'on the ' + (it.shelf === 'newspapers' ? 'Newspapers' : 'Magazines') + ' shelf');
    if (it.shelf === 'comics') return out('comics', 'on the Comics shelf');
    const bisac = byBisac(it.bisac);
    if (bisac) return out(bisac.id, 'Library of Congress subject: ' + bisac.subject);
    if (it.dewey && it.deweySource !== 'guessed') {
      const id = byDewey(it.dewey);
      if (id) return out(id, 'Dewey ' + it.dewey + (it.deweyWhere ? ' (' + it.deweyWhere + ')' : it.deweySource === 'file' ? ' (from the book)' : it.deweySource === 'typed' ? ' (typed by you)' : ''));
    }
    const name = byName([it.title, it.series, it.publisher, String(it.name || '').replace(/\.[^.]+$/, '')].filter(Boolean).join(' '));
    if (name) return out(name.id, 'name: ' + name.why);
    const dirs = String(it.path || '').replace(/\\/g, '/').split('/').slice(0, -1).reverse();
    for (const d of dirs) { const f = byName(d); if (f) return out(f.id, 'folder “' + d + '”: ' + f.why); }
    if (it.dewey) { const id = byDewey(it.dewey); if (id) return out(id, 'Dewey ' + it.dewey + ' GUESSED from the name'); }
    return out('', 'nothing to go by yet: run Text, ISBN & Dewey');
  }

  const api = { SECTIONS, UNSORTED, byDewey, byBisac, byName, sectionOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftSections = api;
})(typeof window !== 'undefined' ? window : globalThis);
