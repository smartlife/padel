'use strict';

const storageKey = 'padel-americano-v1';
const initial = {
  config: { names: ['A1', 'B1', 'A2', 'B2'], block: 2, order: [0, 1, 2, 3] },
  current: { scores: [0, 0], offset: null },
  history: [],
  theme: 'dark'
};

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.config?.order?.length === 4 && saved.current?.scores?.length === 2 && Array.isArray(saved.history)) {
      if (Object.hasOwn(saved.config, 'target')) {
        delete saved.config.target;
        saved.current.offset = null;
        saved.history.forEach(entry => { entry.offset = null; });
      }
      const oldNames = ['Player 1', 'Player 3', 'Player 2', 'Player 4'];
      saved.config.names = saved.config.names.map((name, i) => name === oldNames[i] ? initial.config.names[i] : name);
      return saved;
    }
  } catch {
    // A blocked or unavailable store still allows the current match to be played.
  }
  return structuredClone(initial);
}

let state = load();
const byId = id => document.getElementById(id);
const setup = byId('setup');
const totalDisplay = byId('total-display');
let totalPulse;
const matchForm = byId('match-form');
const fields = matchForm.elements;
const settingsToggle = byId('settings-toggle');
const matchSettings = byId('match-settings');
const serveSpots = document.querySelectorAll('[data-player]');

function total() {
  return state.current.scores[0] + state.current.scores[1];
}

function serve() {
  if (state.current.offset == null) return null;
  const { block, order } = state.config;
  const cycle = block * order.length;
  const step = ((total() + state.current.offset) % cycle + cycle) % cycle;
  const player = order[Math.floor(step / block)];
  const number = step % block + 1;
  // The teams face opposite directions. Slots 0 and 1 are their right-hand service positions.
  const rightSpot = player % 2;
  const flippedAt = state.current.flippedAt;
  const flipped = flippedAt === total() - number + 1;
  const spot = (number % 2 === 1) !== flipped ? rightSpot : rightSpot + 2;
  return { player, number, spot };
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Keep the live match usable when storage is unavailable.
  }
}

function render() {
  const { config, current } = state;
  const serving = serve();

  document.documentElement.dataset.theme = state.theme;
  document.querySelector('meta[name="theme-color"]').content = state.theme === 'dark' ? '#08172d' : '#e8f2fc';
  byId('theme').textContent = state.theme === 'dark' ? '☀' : '☾';
  byId('theme').setAttribute('aria-label', state.theme === 'dark' ? 'Use light theme' : 'Use dark theme');
  const points = total();
  const limit = config.pointsLimit;
  const limitReached = limit > 0 && points >= limit;
  const limitExceeded = limitReached && points > limit;
  byId('total').textContent = points;
  totalDisplay.classList.toggle('limit-reached', limitReached);
  totalDisplay.classList.toggle('limit-exceeded', limitExceeded);
  if (!limitExceeded) totalPulse?.cancel();
  for (const button of serveSpots) {
    const player = Number(button.dataset.player);
    const active = serving?.spot === player;
    const label = button.querySelector('.serve-name');
    label.hidden = !active;
    label.textContent = active ? config.names[serving.player] : '';
    button.setAttribute('aria-pressed', active);
    button.setAttribute('aria-label', active
      ? config.names[serving.player] + ' serving. Serve ' + serving.number + ' of ' + config.block + '. Switch to teammate.'
      : 'Set serve position: ' + (player % 2 ? 'right' : 'left') +
        (player === 1 || player === 2 ? ' top' : ' bottom'));
  }
  byId('undo').disabled = state.history.length === 0;
  for (const team of [0, 1]) {
    const score = current.scores[team];
    const scoreText = byId('score' + team);
    scoreText.textContent = score;
    scoreText.classList.toggle('compact', score >= 1000);
    const names = [config.names[team], config.names[team + 2]];
    const add = document.querySelector('[data-add="' + team + '"]');
    add.setAttribute('aria-label', names.join(' and ') + ', ' + score + ' points. Add one point.');
    document.querySelector('[data-subtract="' + team + '"]').disabled = score === 0;
  }
  const limitStatus = limitReached ? (points === limit ? 'Point limit reached. ' : 'Point limit exceeded. ') : '';
  byId('announcement').textContent = current.scores.join(' to ') + '. ' + limitStatus +
    (serving ? config.names[serving.player] + ' serving. Serve ' + serving.number + ' of ' + config.block + '.' : '');
}

function update(next) {
  state.history.push(state.current);
  state.current = next;
  refresh();
}

function refresh() {
  save();
  render();
}

function changeScore(team, amount) {
  const scores = [...state.current.scores];
  if (scores[team] + amount < 0) return;
  scores[team] += amount;
  update({ ...state.current, scores });
  const limit = state.config.pointsLimit;
  if (amount > 0 && limit > 0 && total() > limit) {
    totalPulse?.cancel();
    totalPulse = totalDisplay.animate?.(
      [
        { backgroundColor: '#4d1620' },
        { backgroundColor: '#b62336', offset: .2 },
        { backgroundColor: '#4d1620' }
      ],
      { delay: 200, duration: 520, easing: 'ease-out' }
    );
  }
  requestWakeLock();
}

function chooseServer(spot) {
  const serving = serve();
  const team = spot % 2;
  let player = team;
  let number = 1;

  if (serving?.player % 2 === team) {
    player = serving.spot === spot ? serving.player ^ 2 : serving.player;
    number = serving.number;
  }

  const offset = state.config.order.indexOf(player) * state.config.block + number - 1 - total();
  const standardSpot = number % 2 ? team : team + 2;
  const flippedAt = spot === standardSpot ? null : total() - number + 1;
  update({ ...state.current, offset, flippedAt });
}

function namesFromForm() {
  return [0, 1, 2, 3].map(i => fields['p' + i].value.trim() || initial.config.names[i]);
}

function openSetup() {
  const { names, block } = state.config;
  names.forEach((name, i) => { fields['p' + i].value = name; });
  fields.block.value = block === 4 ? '4' : '2';
  fields.pointsLimit.value = state.config.pointsLimit ?? '';
  renderSettings();
  sizeSetup();
  setup.showModal();
  setup.scrollTop = 0;
}

function renderSettings() {
  const expanded = state.settingsExpanded === true;
  matchSettings.hidden = !expanded;
  settingsToggle.setAttribute('aria-expanded', expanded);
  settingsToggle.textContent = expanded ? 'Hide settings' : 'Settings';
}

function setSettingsExpanded(expanded) {
  state.settingsExpanded = expanded;
  save();
  renderSettings();
}

function sizeSetup() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  setup.style.setProperty('--visible-height', viewport.height + 'px');
  setup.style.setProperty('--visible-center', viewport.offsetTop + viewport.height / 2 + 'px');
}

function startMatch() {
  state.config = {
    names: namesFromForm(),
    block: fields.block.value === '4' ? 4 : 2,
    pointsLimit: fields.pointsLimit.valueAsNumber || null,
    order: initial.config.order
  };
  state.current = { scores: [0, 0], offset: null };
  state.history = [];
  setup.close();
  refresh();
  requestWakeLock();
}

let wakeLock;
let requestingWakeLock = false;
async function requestWakeLock() {
  if (!navigator.wakeLock || document.hidden || requestingWakeLock || (wakeLock && !wakeLock.released)) return;
  requestingWakeLock = true;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    // Unsupported power settings must not interrupt scoring.
  } finally {
    requestingWakeLock = false;
  }
}

document.addEventListener('visibilitychange', requestWakeLock);
document.addEventListener('pointerdown', requestWakeLock, { once: true });
document.querySelectorAll('[data-add]').forEach(button => {
  button.onclick = () => changeScore(Number(button.dataset.add), 1);
});
document.querySelectorAll('[data-subtract]').forEach(button => {
  button.onclick = () => changeScore(Number(button.dataset.subtract), -1);
});
window.visualViewport?.addEventListener('resize', sizeSetup);
window.visualViewport?.addEventListener('scroll', sizeSetup);
settingsToggle.onclick = () => setSettingsExpanded(!state.settingsExpanded);
byId('cancel-match').onclick = () => setup.close();
byId('undo').onclick = () => {
  if (state.history.length) {
    state.current = state.history.pop();
    refresh();
  }
};
byId('theme').onclick = () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  refresh();
};
byId('new').onclick = openSetup;
for (const button of serveSpots) {
  button.onclick = () => chooseServer(Number(button.dataset.player));
}
matchForm.onsubmit = event => {
  event.preventDefault();
  if (!matchForm.checkValidity()) {
    if (matchSettings.hidden) setSettingsExpanded(true);
    matchForm.reportValidity();
    return;
  }
  startMatch();
};

render();
requestWakeLock();
