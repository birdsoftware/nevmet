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

function normalize(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z\d]+/g, ' ')
    .replace(/\bleaching\b/g, 'leach').replace(/\bremoving\b/g, 'remove')
    .replace(/\b(?:reclaimed|recycling|recycled)\b/g, 'reclaim')
    .replace(/\bbermudagrass\b/g, 'bermuda').trim();
}

function includes(text, term) {
  const phrase = normalize(term);
  return (' ' + text).includes(' ' + phrase);
}

export function matchQuestion(input, questions) {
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
