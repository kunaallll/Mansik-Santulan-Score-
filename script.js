const API_URL = 'https://mansik-santulan-score-f3x5.onrender.com';

// POST /predict and return the score; throws an Error with a readable message.
async function predictScore(data) {
  let response;
  try {
    response = await fetch(`${API_URL}/predict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(20000)
    });
  } catch {
    // A backend crash (500) can also land here, because it arrives without CORS headers.
    throw new Error('No response from the server. Check that uvicorn is running, then look at its terminal for errors.');
  }
  if (response.status === 422) {
    const { detail } = await response.json();
    throw new Error(detail.map(d => `${d.loc.at(-1)}: ${d.msg}`).join('. '));
  }
  if (!response.ok) throw new Error(`The server returned error ${response.status}. Check the uvicorn terminal.`);
  const result = await response.json();
  if (typeof result.predicted_mental_health_score !== 'number') throw new Error('The server response has no score.');
  return result.predicted_mental_health_score;
}
// Lowest and highest values the trees in Mental_Health_model.pkl can output
const MODEL_MIN = 3.6, MODEL_MAX = 9.4;
let chart, run = 0;

function showResults(score, data) {
  showView('result');
  const position = Math.max(0, Math.min(100, (score - MODEL_MIN) / (MODEL_MAX - MODEL_MIN) * 100));
  $('position').textContent = `The ring shows where this sits within the model’s output range of ${MODEL_MIN} to ${MODEL_MAX}. It is not a percentage or a clinical scale.`;
  $('summary').innerHTML = summaryHTML();
  const start = performance.now();
  const animate = now => {
    const t = Math.max(0, Math.min(1, (now - start) / 1000));
    $('score').textContent = (score * t).toFixed(2);
    $('gauge').style.setProperty('--p', position * t);
    if (t < 1) requestAnimationFrame(animate);
  };
  requestAnimationFrame(animate);
  showWhatIfs(score, data);
}

// Ask the model again with one answer changed at a time
async function showWhatIfs(score, data) {
  const current = ++run;
  chart?.destroy();
  $('whatif').textContent = 'Loading comparisons…';
  const clamp = (v, max) => Math.max(0, Math.min(max, v));
  const scenarios = [
    ['Sleep +1 h', 'sleep_hours_per_night', clamp(data.sleep_hours_per_night + 1, 24)],
    ['Usage −1 h', 'avg_daily_usage_hours', clamp(data.avg_daily_usage_hours - 1, 24)],
    ['Activity +0.5 h', 'physical_activity_hours', clamp(data.physical_activity_hours + 0.5, 2)]
  ].filter(([, key, value]) => value !== data[key]);
  try {
    const scores = await Promise.all(scenarios.map(([, key, value]) => predictScore({ ...data, [key]: value })));
    if (current !== run) return;
    const labels = ['Your answers', ...scenarios.map(s => s[0])], values = [score, ...scores];
    $('whatif').innerHTML = labels.map((l, i) => `<li>${l}: ${values[i].toFixed(2)}</li>`).join('');
    if (window.Chart) chart = new Chart($('chart'), {
      type: 'bar',
      data: { labels, datasets: [{ data: values, backgroundColor: ['#1f7a6c', '#c9bbef', '#c9bbef', '#c9bbef'], borderRadius: 8 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { min: 0 } } }
    });
  } catch {
    if (current === run) $('whatif').textContent = 'Comparisons could not be loaded. Your score above is still valid.';
  }
}
const choice = (name, label, options, type = 'select') => ({ name, label, options, type });
const number = (name, label, min, max, help, type = 'number', step = 1) => ({ name, label, min, max, help, type, step });
const hours = (name, label, max, help) => number(name, label, 0, max, help, 'range', 0.5);

// Names and values match the StudentData model in main.py
const STEPS = [
  { title: 'About you', fields: [
    number('age', 'Age', 10, 100, 'Whole years, 10 to 100'),
    choice('gender', 'Gender', ['Male', 'Female'], 'radio'),
    choice('country', 'Country', ['India','USA','Canada','Australia','UK','Germany','Mexico','Turkey','France','Other']),
    choice('academic_level', 'Academic level', ['High School', 'Undergraduate', 'Graduate'])
  ]},
  { title: 'Phone use', fields: [
    choice('most_used_platform', 'Most used platform', ['Facebook','LinkedIn','Instagram','Snapchat','Twitter','YouTube','TikTok','LINE','KakaoTalk','VKontakte','WhatsApp','WeChat']),
    choice('purpose_of_use', 'Main purpose of use', ['Networking', 'Education', 'Entertainment', 'News'], 'radio'),
    hours('avg_daily_usage_hours', 'Average daily usage (hours)', 24, 'Your phone’s screen time report can help'),
    number('daily_unlocks', 'Phone unlocks per day', 0, null, 'Your best estimate')
  ]},
  { title: 'Daily routine', fields: [
    hours('study_hours', 'Study hours per day', 24),
    hours('physical_activity_hours', 'Physical activity per day (hours)', 2, 'The model accepts up to 2 hours'),
    hours('sleep_hours_per_night', 'Sleep per night (hours)', 24),
    choice('stress_level', 'Stress level', ['Low', 'Medium', 'High', 'Very High'], 'radio')
  ]}
];
const FIELDS = STEPS.flatMap(s => s.fields);
const $ = id => document.getElementById(id);
const answers = {};
let step = 0, busy = false;

function control(f) {
  if (f.type === 'radio') return `<div class="pills">${f.options.map(o => `<label><input type="radio" name="${f.name}" value="${o}">${o}</label>`).join('')}</div>`;
  if (f.type === 'select') return `<select id="${f.name}" name="${f.name}"><option value="">Choose one</option>${f.options.map(o => `<option>${o}</option>`).join('')}</select>`;
  const output = f.type === 'range' ? `<output id="out-${f.name}">Not set. Move the slider.</output>` : '';
  return `<input id="${f.name}" name="${f.name}" type="${f.type}" min="${f.min}" ${f.max === null ? '' : `max="${f.max}"`} step="${f.step}" ${f.type === 'range' ? 'value="0"' : ''}>${output}`;
}

function buildForm() {
  $('form').innerHTML = STEPS.map(s => `<fieldset><legend>${s.title}</legend>${s.fields.map(f =>
    `<div class="field" ${f.type === 'radio' ? `role="radiogroup" aria-label="${f.label}"` : ''}>${f.type === 'radio' ? `<span class="label">${f.label}</span>` : `<label for="${f.name}">${f.label}</label>`}${f.help ? `<small>${f.help}</small>` : ''}${control(f)}</div>`).join('')}</fieldset>`).join('')
    + '<fieldset><legend>Review your answers</legend><dl id="review"></dl></fieldset>';
}

function record({ target }) {
  const f = FIELDS.find(x => x.name === target.name);
  if (!f) return;
  const numeric = f.type === 'number' || f.type === 'range';
  if (target.value === '') delete answers[f.name];
  else answers[f.name] = numeric ? Number(target.value) : target.value;
  if (f.type === 'range') $(`out-${f.name}`).textContent = `${target.value} hours`;
  $('error').textContent = '';
  updateProgress();
}

const isValid = f => {
  const v = answers[f.name];
  if (v === undefined) return false;
  if (f.options) return true;
  return v >= f.min && (f.max === null || v <= f.max) && (f.type === 'range' || Number.isInteger(v));
};

function updateProgress() {
  const done = FIELDS.filter(isValid).length;
  $('progress').value = done;
  $('count').textContent = `${done} of ${FIELDS.length} questions answered`;
}

function showStep(n) {
  step = n;
  document.querySelectorAll('#form fieldset').forEach((el, i) => el.hidden = i !== n);
  if (n === STEPS.length) $('review').innerHTML = summaryHTML();
  $('prev').hidden = n === 0;
  $('next').textContent = n === STEPS.length ? 'Get my score' : 'Next';
  $('error').textContent = '';
}

const summaryHTML = () => FIELDS.map(f => `<dt>${f.label}</dt><dd>${answers[f.name]}</dd>`).join('');

async function next() {
  if (busy) return;
  if (step < STEPS.length) {
    const bad = STEPS[step].fields.find(f => !isValid(f));
    if (bad) {
      $('error').textContent = `Enter a valid answer for “${bad.label}”.`;
      document.querySelector(`[name="${bad.name}"]`).focus();
    } else showStep(step + 1);
    return;
  }
  setBusy(true);
  try {
    const data = { ...answers };
    const score = await predictScore(data);
    showResults(score, data);
  } catch (error) {
    $('error').textContent = error.message;
  } finally {
    setBusy(false);
  }
}

function setBusy(value) {
  busy = value;
  $('next').disabled = $('prev').disabled = value;
  $('next').classList.toggle('loading', value);
  $('form').inert = value;
}

function resetAssessment() {
  Object.keys(answers).forEach(k => delete answers[k]);
  buildForm();
  updateProgress();
  showStep(0);
}
function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== name);
  window.scrollTo({ top: 0, behavior: 'instant' });
}

document.addEventListener('click', e => {
  const link = e.target.closest('[data-go]');
  if (!link) return;
  e.preventDefault();
  showView(link.dataset.go);
  const anchor = link.getAttribute('href');
  if (anchor && anchor !== '#home') document.querySelector(anchor).scrollIntoView({ behavior: 'smooth' });
});

const observer = new IntersectionObserver(entries => entries.forEach(e => e.isIntersecting && e.target.classList.add('seen')), { threshold: 0.15 });
document.querySelectorAll('.reveal').forEach(el => observer.observe(el));

$('form').addEventListener('input', record);
// A click or key press on a slider counts as an answer, even if it stays at 0
['click', 'keyup'].forEach(type => $('form').addEventListener(type, e => e.target.type === 'range' && e.key !== 'Tab' && record(e)));
$('form').addEventListener('submit', e => e.preventDefault());
$('form').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); next(); } });
$('next').addEventListener('click', next);
$('prev').addEventListener('click', () => showStep(step - 1));
$('retake').addEventListener('click', () => { resetAssessment(); showView('assess'); });
resetAssessment();
