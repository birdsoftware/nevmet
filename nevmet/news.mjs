export const feeds = new Map(Object.entries({
  bbc: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml',
  phys: 'https://phys.org/rss-feed/breaking/earth-news/',
  scitech: 'https://scitechdaily.com/news/earth/feed/',
  sciencedaily: 'https://www.sciencedaily.com/rss/top/environment.xml',
}));

const cache = new Map();
const pending = new Map();
const ttl = 15 * 60 * 1000;
const maxFeedSize = 2_000_000;

async function fetchFeed(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'NevMet RSS Reader/1.0' },
    signal: AbortSignal.timeout(6500),
  });
  if (!response.ok || !response.body) throw new Error('Publisher request failed');
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > maxFeedSize) throw new Error('Publisher feed exceeded size limit');
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  if (!/<rss[\s>]/i.test(body.toString())) throw new Error('Publisher returned an invalid feed');
  return body;
}

export async function news(id) {
  const prior = cache.get(id);
  if (prior && Date.now() < prior.expires) return prior.body;
  if (!pending.has(id)) {
    const request = fetchFeed(feeds.get(id)).then(body => {
      cache.set(id, { body, expires: Date.now() + ttl });
      return body;
    }).catch(error => {
      if (!prior || Date.now() - prior.expires > 24 * 60 * 60 * 1000) throw error;
      return prior.body;
    }).finally(() => pending.delete(id));
    pending.set(id, request);
  }
  return pending.get(id);
}
