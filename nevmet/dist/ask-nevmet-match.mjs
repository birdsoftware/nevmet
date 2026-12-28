// Each group describes one concept. Synonyms within a group count only once.
const topics = {
  1: [['bermuda', 'warm season'], ['fescue', 'cool season'], ['water use', 'less water', 'more water', 'water requirement', 'thirsty', 'drink']],
  2: [['leach fraction', 'leach requirement', 'flush salt', 'wash salt'], ['drain below', 'root zone', 'extra water', 'soil salt', 'southern nevada']],
  3: [['las vegas', 'southern nevada'], ['palm spring', 'coachella'], ['tucson', 'arizona'], ['same schedule', 'similar climate', 'transfer', 'compare climate']],
  4: [['tree', 'shade tree'], ['recommend', 'suitable', 'best', 'plant', 'select', 'what kind'], ['southern nevada', 'las vegas', 'mojave', 'desert', 'low water']],
  5: [['remove lawn', 'remove grass', 'remove turf', 'grass is removed', 'lawn is removed', 'rip out', 'rip out my grass', 'turf conversion', 'replace lawn', 'take out lawn', 'get rid of grass'], ['tree', 'root', 'oak', 'keep alive', 'keep healthy']],
  6: [['uniform', 'even coverage', 'uneven', 'dry spot', 'catch can', 'sprinkler coverage', 'water evenly'], ['irrigation', 'sprinkler', 'drip', 'salt distribution', 'salt buildup']],
  7: [['reference evapotranspiration', 'reference et', 'reference eto', 'eto', 'weather station et'], ['schedule', 'mean', 'what is', 'how use', 'runtime', 'irrigat']],
  8: [['sodic', 'exchangeable sodium', 'high sodium'], ['reclaim', 'fix', 'restore', 'treat', 'amend', 'gypsum', 'reclamation', 'soil']],
  9: [['nitrogen', 'fertilizer', 'fertiliser'], ['reduce', 'less', 'lower', 'save water', 'water demand', 'water conservation', 'water use']],
  10: [['deficit irrigation', 'deficit irrigat', 'cut back', 'water less', 'under water', 'irrigate less'], ['reuse', 'recycle', 'reclaim', 'poor quality', 'saline water', 'salty water', 'duration', 'how long']],
  11: [['saltcedar', 'salt cedar', 'tamarix', 'tamarisk'], ['invade', 'invasive', 'spread', 'riparian', 'river', 'stream']],
  12: [['carbon isotope', 'carbon 13', 'delta 13c', 'isotope ratio'], ['drought', 'tolerance', 'tolerant', 'screen', 'select', 'water use']],
  13: [['salinity threshold', 'salt threshold', 'salt tolerance', 'too much salt', 'soil salinity', 'root zone salt'], ['exceed', 'above', 'plant response', 'plant growth', 'damage', 'limit', 'happen']],
  14: [['reuse', 'recycle', 'effluent', 'reclaim'], ['leaf', 'leaves', 'foliar', 'canopy', 'canopies', 'spray tree', 'sprinkler tree']],
  15: [['satellite', 'ndvi', 'remote sensing', 'satellite imagery', 'aerial image'], ['turf', 'lawn', 'irrigat', 'schedule', 'stress', 'water']],
  16: [['tree', 'canopy'], ['turf', 'grass', 'lawn'], ['tradeoff', 'trade off', 'compare', 'water use', 'vs', 'cooling', 'shade', 'less water', 'more water']],
  17: [['crop coefficient', 'plant coefficient', 'landscape coefficient', 'kc', 'k c'], ['calculate', 'compute', 'formula', 'multiply', 'use', 'definition', 'mean', 'what is', 'irrigat']],
};

export function normalize(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z\d]+/g, ' ')
    .replace(/\bleaching\b/g, 'leach').replace(/\bremoving\b/g, 'remove')
    .replace(/\b(?:reclaimed|recycling|recycled)\b/g, 'reclaim')
    .replace(/\bbermudagrass\b/g, 'bermuda').trim();
}

function includes(text, term) {
  const phrase = normalize(term);
  return (' ' + text).includes(' ' + phrase);
}

function matchStarters(input, questions) {
  const text = normalize(input);
  const matches = questions.map(question => {
    const groups = topics[question.id];
    const paired = groups.map(group => group.filter(term => includes(text, term)));
    const hits = paired.filter(group => group.length).length;
    // A signature such as "saltcedar" outweighs generic words such as "tree".
    const signature = paired[0].some(term => term.length >= 9);
    const direct = text === normalize(question.question);
    return { question, hits, signature, score: (direct ? 100 : 0) + hits * 3 + (signature ? 2 : 0) };
  }).sort((a, b) => b.score - a.score);
  const [best, next] = matches;
  const clear = best && best.score > (next?.score ?? 0)
    && (best.hits >= 2 || (best.signature && ![4, 5, 6, 10, 14, 15, 16].includes(best.question.id)));
  return { answer: clear ? best.question : null, suggestions: matches.filter(match => match.hits).slice(0, 3).map(match => match.question) };
}

const ignored = new Set('a an the i my we me of in on at to for by can could would should does do did how what which why is are was it its that this with from use using when where tell about have all after before and or than both'.split(' '));
const synonyms = {
  evapotranspiration: 'et', sodicity: 'sodic', reclaimed: 'reclaim', reuse: 'reclaim',
  turfgrass: 'turf', lawn: 'turf', irrigating: 'irrigation', irrigate: 'irrigation',
  requirement: 'need', requirements: 'need', demand: 'need', needs: 'need',
  precipitation: 'rainfall', rain: 'rainfall', watering: 'irrigation',
  pictures: 'imagery', images: 'imagery', image: 'imagery', satellite: 'imagery',
  salinity: 'salinity', salty: 'salt', salinities: 'salinity', wetter: 'wet',
  shaded: 'shade', shading: 'shade', yearly: 'annual', grasses: 'grass',
  ran: 'run', runtime: 'runtime', minutes: 'minute', bypassed: 'skipped',
};
const generic = new Set(['water', 'soil', 'plant', 'tree', 'irrigation', 'turf', 'et', 'station', 'data', 'grass']);
const indexes = new WeakMap();

// Require the concepts that distinguish a question from its closest neighbors.
const reuseWater = /\b(reclaim|reuse|effluent|recycled|wastewater)\b/;
const fertilizer = /\b(nitrogen|nutrient\w*|fertili[sz]\w*|fertigation)\b/;
const credit = /\b(credit\w*|budget\w*|count\w*|offset\w*|deduct\w*|subtract\w*|fertili[sz]\w* (?:plan|need)\w*|(?:cut|reduce|buy less)\b.{0,30}\bfertili[sz]\w*)\b/;
const seasonal = /\b(season\w*|month\w*|spring|summer|winter|autumn|fall|over time|year\w*)\b/;
const change = /\b(chang\w*|var(?:y|ies|ied|iable|iation)|different|same|constant|fixed|fluctuat\w*)\b/;
const compare = /\b(vs|versus|differ\w*|compar\w*|distinguish\w*|same|interchangeable)\b/;
const sprinkler = /\b(sprinkl\w*|nozzles?|spray heads?)\b/;
const fieldCans = /\b(catch cans?|collection cups?|tuna (?:cans?|tins?)|empty (?:cups?|jars?|tins?))\b/;
const salinity = /\b(salt\w*|salin\w*)\b/;
const trees = /\b(trees?|oak|canopy)\b/;
const lawn = /\b(lawn|grass|turf\w*|sod)\b/;
const removeTurf = /\b(remov\w*|convert\w*|replac\w*|eliminat\w*|tear|rip|taking out)\b/;
const archive = /\b(history|archive|nevmet)\b/;
const ndvi = /\b(ndvi|vegetation index)\b/;
const intentRules = [
  [1, [/\bbermuda\b/, /\bfescue\b/, /\b(water use|consum\w*|less water|more water|thirst\w*|drinks?|irrigation need\w*|(?:lower|reduce|save)\b.{0,40}\bwater)\b/]],
  [18, [/\b(bermuda|warm season)\b/, /\b(overseed\w*|winter rye\w*|rye\w* over|rye\w* in winter)\b/]],
  [22, [lawn, /\b(bill|cost|charge\w*)\b/, /\b(species|type|kind|planted|alone|just)\b/]],
  [24, [/\b(kc|coefficient\w*)\b/, /\b(measur\w*|metered|field data)\b/, /\b(publish\w*|table|literature)\b/]],
  [38, [/\b(actual|crop|plant)\b/, /\b(et|water loss|water use)\b/, /\b(stress\w*|short of (?:soil )?moisture|(?:soil )?moisture (?:runs low|declines)|water shortage)\b/]],
  [46, [/\balfalfa\b/, /\bgrass\b/, /\b(eto|reference)\b/, /\b(coefficient\w*|kc)\b/]],
  [56, [/\b(cycle and soak|cycle soak)\b/]],
  [56, [/\b(interval\w*|split\w*|short bursts|multiple cycles)\b/, /\b(soak\w*|infiltrat\w*)\b/]],
  [59, [sprinkler, /\b(mix\w*|different|match\w*|compatible)\b/, /\b(rate\w*|rotor\w*|spray head\w*)\b/, /\b(valve|zone)\b/]],
  [61, [/\b(drip|emitters?)\b/, /\b(output|flow|rate)\b/, /\b(measur\w*|test\w*|collect\w*)\b/]],
  [64, [/\bpressure\b/, /\b(mist\w*|fog|atomiz\w*|droplets?)\b/, /\b(heads?|sprinkl\w*|nozzles?)\b/]],
  [66, [sprinkler, /\b(swapp\w*|replac\w*|new|chang\w*)\b/, /\b(schedule|run time|runtime|watering time\w*)\b/]],
  [69, [/\b(conductiv\w*|ece)\b/, /\b(soil extract|saturated soil|saturation extract|soil paste)\b/]],
  [71, [/\bsodium adsorption ratio\b/]],
  [75, [/\bgypsum\b/, salinity, /\b(only|always|necessar\w*|needed)\b/]],
  [83, [/\b(white|chalky|crust\w*)\b/, /\b(deposit\w*|crust\w*|residue)\b/, /\b(sodic\w*|sodium)\b/]],
  [94, [salinity, /\b(damp|moist|wet)\b/, /\b(wilt\w*|stress\w*|drought)\b/]],
  [102, [salinity, /\bdrip\b/, /\b(edge|perimeter|wetting front|outer)\b/]],
  [120, [trees, /\b(irrigat\w*|watering)\b/, /\b(establish\w*|takes hold|newly planted|young)\b/, /\b(chang\w*|adjust\w*|once|transition)\b/]],
  [130, [trees, /\b(power lines?|utility lines?|overhead wires?)\b/]],
  [138, [/\btucson\b/, /\b(vegas|southern nevada)\b/, /\b(monsoon|summer rain\w*|summer storm\w*)\b/]],
  [144, [/\b(sidewalk|hardscape|pavement|paving|wall\w*)\b/, /\b(heat\w*|reflect\w*)\b/, /\b(water need\w*|planting bed|adjacent beds?)\b/]],
  [149, [ndvi, /\b(low|dark|weak)\b/, /\b(irrigat\w*|dry|water\w*|drought)\b/]],
  [151, [/\b(satellite|imagery|pixel\w*)\b/, /\b(lawn|grass|turf\w*|ground cover)\b/, /\b(mix\w*|narrow|tiny|small|strip)\b/]],
  [158, [/\b(flush\w*|leach\w*)\b/, salinity, /\b(confirm\w*|verif\w*|worked|success\w*)\b/]],
  [170, [reuseWater, /\bnitrogen\b/, salinity, /\b(test|result|tell|judge|alone)\b/]],
  [172, [trees, lawn, removeTurf, /\b(before|when|stage|timing|set up)\b/, /\b(watering|irrigation)\b/]],
  [185, [lawn, removeTurf, /\b(temperature|microclimate|feel the same)\b/]],
  [189, [/\bwind\b/, /\bhours\b/, /\b(fewer|less|different)\b/, /\b(observations?|received|recorded|overall)\b/]],
  [190, [archive, /\b(dash\w*|blank\w*)\b/, /\b(zero\w*|mean|missing|unavailable)\b/]],
  [193, [/\bcrop water need\b/, /\bdays\b/, /\b(of|available|coverage)\b/]],
  [197, [/\bweek\w*\b/, /\bmonth\w*\b/, /\b(overlap\w*|cross\w*|straddl\w*)\b/, /\b(sum|add\w*|combin\w*)\b/]],
  [164, [reuseWater, fertilizer, credit, seasonal, change]],
  [163, [reuseWater, /\bnitrogen\b/, /\b(immediat\w*|available|availability|plant usable|plant available)\b/]],
  [166, [fertilizer, /\b(pounds|lbs)\b/, /\b(per acre|acreage)\b/]],
  [106, [fertilizer, /\b(mg l|mg per l|concentration|ppm)\b/, /\b(calculat\w*|estimat\w*|convert\w*|how much|how many)\b/, /\b(volume|liters|gallons|mass|load\w*|delivered|applied)\b/]],
  [165, [fertilizer, /\b(mg l|mg per l|concentration|ppm)\b/, /\b(amount|load\w*|mass|applied|total)\b/, compare]],
  [107, [/\b(salt\w*|salin\w*)\b/, /\b(leaf|leaves|foliar|foliage|canopy)\b/, /\broots?\b/, compare]],
  [14, [reuseWater, /\b(leaf|leaves|foliar|foliage|canopy|canopies)\b/, /\b(spray\w*|wet\w*|off|avoid\w*|contact)\b/]],
  [89, [/\b(leach fraction|lf)\b/, /\b(leach requirement|lr|required leach)\b/, /\b(vs|versus|different|compare|same|interchangeable|while)\b/]],
  [90, [/\b(leach fraction|lf)\b/, /\b(drain\w*|percolat\w*)\b/, /\b(applied|deliver\w*|irrigat\w*)\b/]],
  [91, [/\b(leach fraction|lf)\b/, /\b(percent|extra|add\w*)\b/, /\b(et|eto|multiply|on top)\b/]],
  [68, [/\bsodic\w*\b/, /\bsalin\w*\b/, compare]],
  [96, [/\bece\b/, /\becw\b/, compare]],
  [37, [/\beto\b/, /\betc\b/, compare]],
  [35, [/\beto\b/, /\b(week\w*|(?:seven|7) (?:days?|daily))\b/, /\b(total\w*|sum\w*|add\w*)\b/]],
  [40, [/\b(rain|rainfall)\b/, /\b(useful|effective|usable|portion)\b/, /\b(roots?|root zone|soil moisture|water budget)\b/]],
  [36, [/\beto\b/, /\b(average\w*|mean)\b/, /\b(days|daily|week\w*)\b/]],
  [41, [/\b(rain|rainfall|rain gauge)\b/, /\b(subtract\w*|deduct\w*|off|credit\w*)\b/, /\b(all|full|entire|whole|every)\b/]],
  [55, [/\b(uniform\w*|du)\b/, /\befficien\w*\b/, compare]],
  [54, [/\b(uniform\w*|du|catch cans?)\b/, /\b(lower|lowest|low|driest|bottom)\b/, /\b(quarter|25|fourth)\b/]],
  [52, [fieldCans, /\b(rate|per hour|in hr|in h)\b/, /\b(sprinkl\w*|application|depth\w*|irrigat\w*)\b/]],
  [51, [fieldCans, /\b(check\w*|test\w*|set up|audit\w*)\b/, /\b(coverage|uniform\w*|sprinkl\w*|lawn)\b/]],
  [53, [/\bsprinkl\w*\b/, /\b(depth|inch\w*)\b/, /\b(runtime|run time|minutes|run)\b/]],
  [62, [/\b(drip|emitters?)\b/, /\b(gallons?|liters?)\b/, /\b(runtime|run time|how long|minutes)\b/]],
  [199, [/\b(battery|voltage)\b/, /\b(station|nevmet|archive|logger)\b/]],
];

function identifyIntents(text) {
  const ids = [...new Set(intentRules.filter(([, signals]) => signals.every(signal => signal.test(text))).map(([id]) => id))];
  if (reuseWater.test(text) && fertilizer.test(text) && credit.test(text)
    && !ids.some(id => [163, 164, 106, 166].includes(id))) ids.push(105);
  return ids;
}

function eligible(question, text) {
  // General fertilizer questions and questions about seasonal changes use different answers.
  if (question.id === 164) return seasonal.test(text) && change.test(text);
  if (question.id === 163) return /\b(available|availability|immediate\w*|forms?)\b/.test(text);
  if (question.id === 199) return /\b(station|nevmet|archive|logger)\b/.test(text);
  if (question.id === 9) return /\b(water|irrigat\w*|conserv\w*|demand)\b/.test(text);
  if (question.id === 105) return credit.test(text);
  if (question.id === 170) return salinity.test(text);
  if (question.id === 51) return !/\b(per hour|application rate)\b/.test(text);
  return true;
}

function tokens(text) {
  return normalize(text).split(' ').filter(word => word && !ignored.has(word)).map(word =>
    synonyms[word] ?? (word.length > 4 && /[^siu]s$/.test(word) ? word.slice(0, -1) : word));
}

function libraryIndex(questions) {
  if (indexes.has(questions)) return indexes.get(questions);
  const counts = new Map();
  const exact = new Map();
  const rows = questions.map(question => {
    const title = new Set(tokens(question.question));
    const aliases = (question.keywords ?? topics[question.id]?.flat() ?? []).map(tokens);
    const keywords = new Set(aliases.flat());
    const phrasings = question.phrasings ?? [];
    const paraphrases = phrasings.slice(0, question.paraphraseCount ?? 0).map(phrase => new Set(tokens(phrase)));
    for (const phrase of [question.question, ...phrasings]) {
      const key = normalize(phrase);
      exact.set(key, exact.has(key) ? null : question);
    }
    for (const word of new Set([...title, ...keywords])) counts.set(word, (counts.get(word) ?? 0) + 1);
    return { question, title, keywords, aliases, paraphrases };
  });
  const weight = word => generic.has(word) ? 0.45 : 1 + Math.min(2, Math.log((questions.length + 1) / ((counts.get(word) ?? 0) + 1)) / 2);
  const index = { rows, weight, exact };
  indexes.set(questions, index);
  return index;
}

export function matchQuestion(input, questions) {
  if (questions.length <= 17) return matchStarters(input, questions);
  const normalized = normalize(input);
  // The library covers irrigation water quality, not whether water is safe to drink.
  if (/\b(drink\w*|potable|ingest\w*|consum\w*)\b/.test(normalized)
    && /\b(safe|safety|health|poison\w*|sick|dogs?|cats?|pets?|people|humans?)\b/.test(normalized)) {
    return { answer: null, suggestions: [] };
  }
  const { rows, weight, exact } = libraryIndex(questions);
  const direct = exact.get(normalized);
  if (direct) return { answer: direct, suggestions: [direct] };
  const sequence = tokens(input);
  const words = new Set(sequence);
  if (words.size < 2) return { answer: null, suggestions: [] };
  const total = [...words].reduce((sum, word) => sum + weight(word), 0);
  const phraseText = ` ${sequence.join(' ')} `;
  const intents = identifyIntents(normalized);
  const matches = rows.filter(row => eligible(row.question, normalized)).map(row => {
    let overlap = 0;
    let evidence = 0;
    for (const word of words) {
      if (!row.title.has(word) && !row.keywords.has(word)) continue;
      overlap += weight(word) * (row.title.has(word) ? 1 : 0.86);
      if (!generic.has(word)) evidence++;
    }
    const phrase = row.aliases.some(alias => alias.length >= 2 && alias.some(word => !generic.has(word))
      && phraseText.includes(` ${alias.join(' ')} `));
    let coverage = overlap / total;
    for (const terms of row.paraphrases) {
      const shared = [...words].filter(word => terms.has(word));
      const distinctive = shared.filter(word => !generic.has(word)).length;
      if (distinctive < 3) continue;
      const matchedWeight = shared.reduce((sum, word) => sum + weight(word), 0);
      const phraseWeight = [...terms].reduce((sum, word) => sum + weight(word), 0);
      const similarity = 2 * matchedWeight / (total + phraseWeight);
      if (similarity >= 0.56 && similarity * 0.9 > coverage) {
        coverage = similarity * 0.9;
        evidence = distinctive;
      }
    }
    return { question: row.question, evidence, coverage, score: coverage + (phrase ? 0.12 : 0) };
  }).sort((a, b) => b.score - a.score);
  const [best, next] = matches;
  const clear = best.evidence >= 2 && best.coverage >= 0.46 && best.score - next.score >= 0.11;
  const identified = intents.map(id => questions.find(question => question.id === id)).filter(Boolean);
  const suggestions = matches.filter(match => match.evidence >= 1 && match.coverage >= 0.21).map(match => match.question);
  return { answer: identified.length === 1 ? identified[0] : !identified.length && clear ? best.question : null,
    suggestions: [...new Set([...identified, ...suggestions])].slice(0, 3) };
}
