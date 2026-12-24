(() => {
  const key = 'aemp-phrase-review-v1';
  const items = units.flatMap(unit => unit.entries.map(entry => ({ ...entry, unit: unit.number })));
  const byId = new Map(items.map(entry => [entry.id, entry]));
  const controls = document.querySelector('#flashcards');
  const list = document.querySelector('#phrase-list');
  const listTab = document.querySelector('#list-tab');
  const cardTab = document.querySelector('#card-tab');
  const favoritesTab = document.querySelector('#favorites-tab');
  const movement = controls.querySelector('#review-move');
  const previous = controls.querySelector('#review-prev');
  const forward = controls.querySelector('#review-forward');
  const favorite = controls.querySelector('#review-favorite');
  let cursor = null;
  const scope = controls.querySelector('#review-unit');
  const order = controls.querySelector('#review-order');
  const counters = controls.querySelector('#review-counts');
  const position = controls.querySelector('#review-position');
  const meter = controls.querySelector('#review-meter');
  const card = controls.querySelector('#review-card');
  const prompt = controls.querySelector('#review-prompt');
  const toggle = controls.querySelector('#review-flip');
  const english = controls.querySelector('#review-answer');
  const listen = controls.querySelector('#review-audio');
  const end = controls.querySelector('#review-end');
  const next = controls.querySelector('#review-next');
  const ratingLabels = { again: '不会', known: '会了', mastered: '已掌握' };
  const blank = () => ({ unit: '0', order: 'sequence', ratings: {}, rounds: {} });
  let data = blank();
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && saved.ratings && saved.rounds && /^[0-8]$/.test(saved.unit)) data = saved;
  } catch {}
  scope.value = data.unit;
  order.value = data.order === 'random' ? 'random' : 'sequence';

  function save() {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch {}
  }

  function scopedItems() {
    return items.filter(item => !Number(scope.value) || item.unit === Number(scope.value));
  }

  function shuffled(ids) {
    const result = [...ids];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function arrange(first, extra) {
    if (order.value === 'sequence') return [...first, ...extra];
    const primary = shuffled(first);
    const repeat = shuffled(extra);
    if (repeat.length > 1 && repeat[0] === primary.at(-1)) {
      [repeat[0], repeat[1]] = [repeat[1], repeat[0]];
    }
    return [...primary, ...repeat];
  }

  function startRound(number) {
    const candidates = scopedItems().filter(item => data.ratings[item.id] !== 'mastered');
    const due = candidates.filter(item => data.ratings[item.id] !== 'known' || number % 2 === 1);
    if (!due.length && candidates.length) return startRound(number + 1);
    const first = due.map(item => item.id);
    const extra = due.filter(item => data.ratings[item.id] === 'again').map(item => item.id);
    return { number, done: 0, history: [], queue: arrange(first, extra) };
  }

  function round() {
    const current = data.rounds[scope.value];
    if (current && Array.isArray(current.queue) && Number.isInteger(current.number) && Number.isInteger(current.done)) {
      if (!Array.isArray(current.history)) current.history = [];
      return current;
    }
    return (data.rounds[scope.value] = startRound(1));
  }

  function reveal(show) {
    english.hidden = !show;
    toggle.setAttribute('aria-expanded', String(show));
    toggle.textContent = show ? '收起英文' : '查看英文';
  }

  function viewed(current) {
    const index = cursor ?? current.history.length;
    return byId.get([...current.history,...current.queue][index]);
  }

  function paint() {
    stop();
    status.textContent = '';
    const current = round();
    current.queue = current.queue.filter(id => byId.has(id) && data.ratings[id] !== 'mastered');
    const available = current.history.length + current.queue.length;
    if (cursor !== null && cursor >= available) cursor = null;
    const index = cursor ?? current.history.length;
    const lookingBack = index < current.history.length;
    const item = viewed(current);
    movement.hidden = available === 0;
    previous.disabled = index === 0;
    forward.disabled = index >= available - (current.queue.length ? 1 : 0);
    const remaining = current.queue.length;
    const counts = { again: 0, known: 0, mastered: 0 };
    for (const { id } of scopedItems()) {
      const rating = data.ratings[id];
      if (Object.hasOwn(counts, rating)) counts[rating]++;
    }
    const total = scopedItems().length;
    const unseen = total - counts.again - counts.known - counts.mastered;
    counters.textContent = '未练 ' + unseen + ' · 不会 ' + counts.again + ' · 会了 ' + counts.known + ' · 已掌握 ' + counts.mastered;
    const older = current.done - current.history.length;
    position.textContent = '第 ' + current.number + ' 轮 · ' + (item
      ? '第 ' + (older + index + 1) + ' / ' + (current.done + remaining) + ' 张' + (lookingBack ? ' · 已练过' : '')
      : '本轮结束');
    meter.max = Math.max(1, current.done + remaining);
    meter.value = current.done;
    card.hidden = !item;
    next.hidden = remaining > 0 || counts.mastered === total;
    end.hidden = Boolean(item);
    end.textContent = counts.mastered === total ? '这组词组都已掌握。' : '下一轮会优先复习不会的词组。';
    if (item) {
      const rating = ratingLabels[data.ratings[item.id]] ?? '未标记';
      controls.querySelector('#review-label').textContent = 'Unit ' + item.unit + ' · 第 ' + item.n + ' 条 · ' + rating;
      prompt.textContent = item.zh;
      english.textContent = item.en;
      updateFavorite(favorite,item,false);
      reveal(false);
      Promise.resolve(loadPack(item.unit)).catch(() => {});
    }
    save();
  }

  function mark(rating) {
    const current = round();
    const item = viewed(current);
    if (!item) return;
    const index = (cursor ?? current.history.length) - current.history.length;
    data.ratings[item.id] = rating;
    if (index >= 0) {
      const following = current.queue[index + 1];
      current.queue.splice(index,1);
      current.history.push(item.id);
      current.done++;
      if (rating !== 'again') current.queue = current.queue.filter(id => id !== item.id);
      const nextIndex = current.queue.indexOf(following);
      cursor = nextIndex > 0 ? current.history.length + nextIndex : null;
    } else if (rating !== 'again') {
      current.queue = current.queue.filter(id => id !== item.id);
    }
    paint();
    (card.hidden ? (next.hidden ? end : next) : toggle).focus();
  }

  function move(delta) {
    const current = round();
    cursor = (cursor ?? current.history.length) + delta;
    if (cursor === current.history.length + current.queue.length) cursor = null;
    paint();
  }

  function showView() {
    stop();
    const cards = location.hash === '#flashcards';
    const favorites = location.hash === '#favorites';
    list.hidden = cards || favorites;
    controls.hidden = !cards;
    favoritesPanel.hidden = !favorites;
    listTab.setAttribute('aria-pressed', String(!list.hidden));
    cardTab.setAttribute('aria-pressed', String(cards));
    favoritesTab.setAttribute('aria-pressed', String(favorites));
    if (cards) paint();
    if (favorites) renderFavorites();
  }

  cardTab.addEventListener('click', () => { location.hash = 'flashcards'; });
  favoritesTab.addEventListener('click', () => { location.hash = 'favorites'; });
  listTab.addEventListener('click', () => { location.hash = ''; });
  window.addEventListener('hashchange', showView);
  previous.addEventListener('click', () => move(-1));
  forward.addEventListener('click', () => move(1));
  favorite.addEventListener('click', () => {
    const item = viewed(round());
    if (item) toggleFavorite(item);
  });
  scope.addEventListener('change', () => { data.unit = scope.value; cursor = null; paint(); });
  order.addEventListener('change', () => {
    data.order = order.value;
    cursor = null;
    const current = round();
    const distinct = [...new Set(current.queue)];
    const repeated = current.queue.filter((id,index) => current.queue.indexOf(id) !== index);
    if (order.value === 'sequence') {
      const sortOrder = items.map(item => item.id);
      const bySource = (a,b) => sortOrder.indexOf(a) - sortOrder.indexOf(b);
      distinct.sort(bySource);
      repeated.sort(bySource);
    }
    current.queue = arrange(distinct,repeated);
    paint();
  });
  toggle.addEventListener('click', () => reveal(english.hidden));
  listen.addEventListener('click', () => {
    const item = viewed(round());
    if (item) pronounce(listen, item, item.unit);
  });
  controls.querySelectorAll('[data-rating]').forEach(button => button.addEventListener('click', () => mark(button.dataset.rating)));
  next.addEventListener('click', () => {
    cursor = null;
    data.rounds[scope.value] = startRound(round().number + 1);
    paint();
    toggle.focus();
  });
  showView();
})();
