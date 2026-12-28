const css = document.createElement('link');
css.rel = 'stylesheet';
css.href = '/ask-nevmet.css';
document.head.append(css);

const launcher = document.createElement('button');
launcher.type = 'button';
launcher.className = 'ask-nevmet-launch';
launcher.setAttribute('aria-haspopup', 'dialog');
launcher.setAttribute('aria-controls', 'ask-nevmet-panel');
launcher.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8m-8 3h5"/></svg>Ask NevMet';

const dialog = document.createElement('dialog');
dialog.id = 'ask-nevmet-panel';
dialog.className = 'ask-nevmet-dialog';
dialog.setAttribute('aria-labelledby', 'ask-nevmet-title');
dialog.innerHTML = `
  <div class="ask-nevmet-top">
    <h2 id="ask-nevmet-title">Ask NevMet</h2>
    <button type="button" aria-label="Close Ask NevMet" autofocus>×</button>
  </div>
  <div class="ask-nevmet-body">
    <form data-custom-question>
      <label>Type your question<textarea name="prompt" rows="2" maxlength="500" required placeholder="Which uses less water, Bermuda or fescue?"></textarea></label>
      <button>Ask NevMet</button>
    </form>
    <form data-question>
      <label>Landscape and irrigation questions<select name="question" required><option value="">Choose a question</option></select></label>
      <button>Show answer</button>
    </form>
    <div class="ask-nevmet-response" data-answer aria-live="polite"></div>
    <details data-library>
      <summary>Browse all questions</summary>
      <label>Search the question library<input data-library-search type="search"></label>
      <p data-library-count aria-live="polite"></p>
      <div data-library-results></div>
      <button type="button" data-library-more>Show more questions</button>
      <div class="ask-nevmet-response" data-library-answer aria-live="polite"></div>
    </details>
    <details data-stations>
      <summary>Look up station data</summary>
      <form data-archive>
        <label>Station<select name="station" required></select></label>
        <label>Period<select name="period"><option value="weeks">Weekly</option><option value="months">Monthly</option></select></label>
        <label>Date<input name="date" type="date" required></label>
        <button>Find readings</button>
      </form>
      <div class="ask-nevmet-response" data-reading aria-live="polite"></div>
    </details>
  </div>`;
document.body.append(launcher, dialog);

let questions;
let stations;
let questionsRequest;
let stationsRequest;
let visit = 0;
async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('This information is unavailable right now.');
  return response.json();
}

function display(target, message, links = []) {
  const answer = document.createElement('p');
  answer.textContent = message;
  target.replaceChildren(answer);
  if (!links.length) return;
  const list = document.createElement('ul');
  for (const [title, url] of links) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.textContent = title;
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    item.append(link);
    list.append(item);
  }
  target.append(list);
}

const questionForm = dialog.querySelector('[data-question]');
const customForm = dialog.querySelector('[data-custom-question]');
const answer = dialog.querySelector('[data-answer]');
const library = dialog.querySelector('[data-library]');
const librarySearch = dialog.querySelector('[data-library-search]');
const libraryResults = dialog.querySelector('[data-library-results]');
const libraryAnswer = dialog.querySelector('[data-library-answer]');
const libraryCount = dialog.querySelector('[data-library-count]');
const libraryMore = dialog.querySelector('[data-library-more]');
let resultLimit = 12;

function questionButton(item, target) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ask-nevmet-suggestion';
  button.textContent = item.question;
  button.addEventListener('click', () => display(target, item.question + '\n\n' + item.answer, item.sources));
  return button;
}

function refreshLibrary() {
  const terms = librarySearch.value.toLowerCase().trim().split(/\s+/);
  const results = questions?.filter(item => {
    const paraphrases = (item.phrasings ?? []).slice(0, item.paraphraseCount ?? 0);
    const searchable = [item.question, item.category, ...(item.keywords ?? []), ...paraphrases].join(' ').toLowerCase();
    return terms.every(term => searchable.includes(term));
  }) ?? [];
  libraryCount.textContent = questions ? `${results.length} of ${questions.length} questions` : 'Loading questions…';
  libraryResults.replaceChildren(...results.slice(0, resultLimit).map(item => questionButton(item, libraryAnswer)));
  libraryMore.hidden = results.length <= resultLimit;
}

library.addEventListener('toggle', () => { if (library.open) refreshLibrary(); });
librarySearch.addEventListener('input', () => {
  resultLimit = 12;
  libraryAnswer.replaceChildren();
  refreshLibrary();
});
libraryMore.addEventListener('click', () => {
  resultLimit += 12;
  refreshLibrary();
});
launcher.addEventListener('click', async () => {
  const currentVisit = ++visit;
  for (const form of dialog.querySelectorAll('form')) form.reset();
  answer.replaceChildren();
  reading.replaceChildren();
  stationSection.open = false;
  library.open = false;
  librarySearch.value = '';
  resultLimit = 12;
  libraryAnswer.replaceChildren();
  dialog.showModal();
  dialog.scrollTop = 0;
  if (questions) return;
  display(answer, 'Loading questions…');
  try {
    questionsRequest ??= load('/ask-nevmet-questions.json');
    const items = await questionsRequest;
    if (!questions) {
      questions = items;
      questionForm.elements.question.append(...questions.slice(0, 17).map(item => new Option(item.question, item.id)));
      if (library.open) refreshLibrary();
    }
    if (currentVisit === visit && dialog.open) answer.replaceChildren();
  } catch (error) {
    questionsRequest = undefined;
    if (currentVisit === visit && dialog.open) display(answer, error.message);
  }
});
dialog.querySelector('.ask-nevmet-top button').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => launcher.focus());
questionForm.addEventListener('submit', event => {
  event.preventDefault();
  const item = questions?.find(entry => String(entry.id) === questionForm.elements.question.value);
  if (item) display(answer, item.answer, item.sources);
});
customForm.addEventListener('submit', event => {
  event.preventDefault();
  const prompt = customForm.elements.prompt.value.trim();
  if (!prompt) return;
  if (!questions) {
    display(answer, 'The question list is loading. Try again in a moment.');
    return;
  }
  const match = matchQuestion(prompt, questions);
  if (match.answer) {
    display(answer, match.answer.question + '\n\n' + match.answer.answer, match.answer.sources);
    return;
  }
  display(answer, 'I couldn’t confidently match that question. Try adding a plant, irrigation method, or condition.');
  for (const item of match.suggestions) {
    answer.append(questionButton(item, answer));
  }
});

const archive = dialog.querySelector('[data-archive]');
const reading = dialog.querySelector('[data-reading]');
const stationSection = dialog.querySelector('[data-stations]');
stationSection.addEventListener('toggle', async () => {
  if (!stationSection.open || stations) return;
  const currentVisit = visit;
  display(reading, 'Loading station archive…');
  try {
    stationsRequest ??= load('/history-data/index.json');
    const items = await stationsRequest;
    if (!stations) {
      stations = items.sort((a, b) => a.name.localeCompare(b.name));
      archive.elements.station.append(...stations.map(station => new Option(station.name, station.id)));
    }
    if (currentVisit === visit && dialog.open) reading.replaceChildren();
  } catch (error) {
    stationsRequest = undefined;
    if (currentVisit === visit && dialog.open) display(reading, error.message);
  }
});
archive.addEventListener('submit', event => {
  event.preventDefault();
  const {station, period, date} = Object.fromEntries(new FormData(archive));
  const selected = stations?.find(entry => entry.id === station);
  const entry = selected?.[period].find(item => item.from <= date && date <= item.to);
  if (!entry) {
    display(reading, 'No archive entry covers that date for this station.');
    return;
  }
  const lines = [`${selected.name} · ${entry.from} through ${entry.to}`,
    `Hourly observations: ${entry.hours} of ${entry.expectedHours}.`];
  const labels = ['Reference ETo', 'Crop water need'];
  for (const [index, label] of labels.entries()) {
    const metric = entry.irrigation?.[index];
    lines.push(metric?.inches != null ? `${label}: ${metric.inches.toFixed(2)} in (${metric.days} days available).` : `${label}: unavailable.`);
  }
  display(reading, lines.join('\n'), [['Open the station report', entry.report]]);
});
import { matchQuestion } from '/ask-nevmet-match.mjs';

