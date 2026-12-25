(() => {
  const key = 'aemp-phrase-review-v1';
  const items = units.flatMap(unit => unit.entries.map(entry => ({ ...entry, unit: unit.number })));
  const byId = new Map(items.map(entry => [entry.id, entry]));
  const controls = document.querySelector('#flashcards');
  const list = document.querySelector('#phrase-list');
  const listTab = document.querySelector('#list-tab');
  const cardTab = document.querySelector('#card-tab');
  const favoritesTab = document.querySelector('#favorites-tab');
  const previous = controls.querySelector('#review-prev');
  const forward = controls.querySelector('#review-forward');
  const favorite = controls.querySelector('#review-favorite');
  let cursor = null;

  let flipping = false;
  let answerReview = null;
  const ratings = controls.querySelector('.review-ratings');
  const answerNav = controls.querySelector('.review-answer-nav');
  const answerUndo = controls.querySelector('#review-answer-undo');
  const answerNext = controls.querySelector('#review-answer-next');
  const last = controls.querySelector('#review-last');
  const scope = controls.querySelector('#review-unit');
  const order = controls.querySelector('#review-order');
  const undo = controls.querySelector('#review-undo');
  const trash = controls.querySelector('#review-trash');
  const trashPanel = document.querySelector('#trash-list');
  const masteredButton = controls.querySelector('[data-rating="mastered"]');
  const size = controls.querySelector('#review-size');
  const newBatch = controls.querySelector('#review-new-batch');
  const sizes = new Set(['5','10','15','20','30','all']);
  const counters = controls.querySelector('#review-counts');
  const position = controls.querySelector('#review-position');
  const meter = controls.querySelector('#review-meter');
  const card = controls.querySelector('#review-card');
  const outgoing = controls.querySelector('.outgoing-card');
  // Isolate the departing copy so its IDs never interfere with controls or forms.
  const shadow = outgoing.attachShadow({mode:'closed'});
  const frame = document.createElement('div');
  frame.id = 'flashcards';
  shadow.append(document.querySelector('style').cloneNode(true),frame);
  const prompt = controls.querySelector('#review-prompt');
  const toggle = controls.querySelector('#review-flip');
  const english = controls.querySelector('#review-answer');
  const listen = controls.querySelector('#review-audio');
  const end = controls.querySelector('#review-end');
  const next = controls.querySelector('#review-next');
  const spelling = controls.querySelector('#review-spelling');
  const spellingInput = controls.querySelector('#review-spelling-input');
  const spellingResult = controls.querySelector('#review-spelling-result');
  const blank = () => ({ unit: '0', order: 'sequence', ratings: {}, rounds: {} });
  let data = blank();
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && saved.ratings && saved.rounds && /^[0-8]$/.test(saved.unit)) data = saved;
  } catch {}
  phraseRatings = data.ratings;
  data.againCounts ??= {};
  phraseAgainCounts = data.againCounts;
  document.querySelectorAll('[data-rating-id]').forEach(updatePhraseRating);
  data.size = sizes.has(data.size) ? data.size : '10';
  size.value = data.size;
  scope.value = data.unit;
  order.value = data.order === 'random' ? 'random' : 'sequence';

  function save() {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch {}
  }

  function scopedItems() {
    return items.filter(item => !discardedIds.has(item.id) && (!Number(scope.value) || item.unit === Number(scope.value)));
  }

  function shuffled(ids) {
    const result = [...ids];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function makeBatch(prior, preferred = []) {
    const candidates = scopedItems().filter(item => data.ratings[item.id] !== 'mastered').map(item => item.id);
    const visited = new Set(prior?.batch.visited ?? []);
    let available = candidates.filter(id => !visited.has(id));
    if (!available.length) {
      visited.clear();
      const previous = new Set(prior?.batch.ids ?? []);
      const others = candidates.filter(id => !previous.has(id));
      available = others.length ? others : candidates;
    }
    const ordered = order.value === 'random' ? shuffled(available) : available;
    const allowed = new Set(available);
    const pool = [...new Set([...preferred.filter(id => allowed.has(id)),...ordered])];
    const limit = data.size === 'all' ? pool.length : Number(data.size);
    const ids = pool.slice(0,limit);
    ids.forEach(id => visited.add(id));
    return {
      ids, visited: [...visited], passed: [], size: data.size,
      number: (prior?.batch.number ?? 0) + 1
    };
  }

  function startRound(number, batch) {
    const candidates = batch.ids.filter(id => !discardedIds.has(id) && !batch.passed.includes(id));
    const extra = candidates.filter(id => data.ratings[id] === 'again');
    return {
      batch, number, done: 0, history: [], queue: [...candidates,...extra],
      spelling: candidates.filter(id => ['known','mastered'].includes(data.ratings[id]))
    };
  }

  function round() {
    const current = data.rounds[scope.value];
    if (current?.batch?.size === data.size && Array.isArray(current.queue) && Number.isInteger(current.number)) {
      if (!Array.isArray(current.batch.passed)) current.batch.passed = [];
      if (!Array.isArray(current.spelling)) {
        current.batch.ids = [...new Set([...current.history,...current.queue,...current.batch.ids])];
        current.spelling = current.queue.filter(id => data.ratings[id] === 'known');
      }
      return current;
    }
    const preferred = Array.isArray(current?.queue) ? current.queue : [];
    return (data.rounds[scope.value] = startRound(1,makeBatch(null,preferred)));
  }

  function reveal(show) {
    english.hidden = !show;
    toggle.setAttribute('aria-expanded', String(show));
    toggle.textContent = show ? '收起英文' : '查看英文';
    if (show && active !== listen) {
      const item = viewed(round());
      if (item) pronounce(listen,item,item.unit);
    }
  }

  function viewed(current) {
    const index = cursor ?? current.history.length;
    return byId.get([...current.history,...current.queue][index]);
  }

  function canUndo(current) {
    const previous = data.undo;
    return previous?.scope === scope.value &&
      previous.round.batch.number === current.batch.number &&
      previous.round.batch.size === current.batch.size;
  }

  function clearUndo() {
    if (data.undo?.scope === scope.value) delete data.undo;
  }

  function groupProgress(current) {
    const activeIds = current.batch.ids.filter(id => !discardedIds.has(id));
    const counts = { again: 0, known: 0, mastered: 0 };
    for (const id of activeIds) {
      const rating = data.ratings[id];
      if (Object.hasOwn(counts, rating)) counts[rating]++;
    }
    const total = activeIds.length;
    const remembered = counts.known + counts.mastered;
    const verified = activeIds.filter(id => current.batch.passed.includes(id)).length;
    const complete = remembered === total && verified === total;
    const inGroup = new Set(activeIds);
    const hasOther = scopedItems().some(({ id }) => !inGroup.has(id) && data.ratings[id] !== 'mastered');
    counters.textContent = '已记住 ' + remembered + '/' + total +
      ' · 拼写通过 ' + verified + '/' + total + ' · 不会 ' + counts.again + ' 条';
    meter.max = Math.max(1,total);
    meter.value = remembered;
    newBatch.hidden = !complete || !hasOther || data.size === 'all';
    return { complete, hasOther };
  }

  function paint(showAnswer = false) {

    if (!showAnswer) answerReview = null;
    stop();
    status.textContent = '';
    const current = round();
    current.queue = current.queue.filter(id => byId.has(id) && !discardedIds.has(id));
    current.history = current.history.filter(id => !discardedIds.has(id));
    undo.disabled = !canUndo(current);
    const available = current.history.length + current.queue.length;
    if (cursor !== null && cursor >= available) cursor = null;
    const index = cursor ?? current.history.length;
    const lookingBack = index < current.history.length;
    const item = viewed(current);
    previous.disabled = index === 0;
    forward.disabled = !answerReview && index >= available - (current.queue.length ? 1 : 0);
    const remaining = current.queue.length;
    const { complete, hasOther } = groupProgress(current);
    const older = current.done - current.history.length;
    position.textContent = '第 ' + current.batch.number + ' 组 · 第 ' + current.number + ' 轮 · ' + (item
      ? '第 ' + (older + index + 1) + ' / ' + (current.done + remaining) + ' 张' + (lookingBack ? ' · 已练过' : '')
      : '本轮结束');
    card.hidden = !item;
    next.hidden = Boolean(answerReview) || remaining > 0 || complete;
    end.hidden = Boolean(item);
    end.textContent = complete
      ? (hasOther ? '本组全部记住，拼写已通过。' : '所选词组已全部通过。')
      : '继续练这一组，直到每条词组都记住并拼写正确。';
    last.hidden = Boolean(item) || current.history.length === 0;
    ratings.hidden = Boolean(answerReview);
    answerNav.hidden = !answerReview;
    answerUndo.disabled = undo.disabled || data.undo?.id !== item?.id;
    if (item) {
      const rating = phraseRatingLabels[data.ratings[item.id]] ?? '未标记';
      const attempts = data.againCounts[item.id] ?? 0;
      setCardTone(card,item);
      controls.querySelector('#review-label').textContent = 'Unit ' + item.unit + ' · 第 ' + item.n + ' 条 · ' + rating + ' · 不会 ' + attempts + ' 次';
      prompt.textContent = item.zh;
      english.textContent = item.en;
      updateFavorite(favorite,item,false);
      reveal(showAnswer);
      spelling.hidden = showAnswer || !current.spelling.includes(item.id) || lookingBack;
      masteredButton.disabled = !current.batch.passed.includes(item.id);
      masteredButton.title = masteredButton.disabled ? '通过拼写后可标记为已掌握' : '';
      spellingInput.value = '';
      spellingResult.textContent = '';
      Promise.resolve(loadPack(item.unit)).catch(() => {});
    }
    save();
  }

  function advanceFromAnswer() {
    cursor = answerReview.nextCursor;
    paint();
    (card.hidden ? (next.hidden ? end : next) : toggle).focus({preventScroll:true});
  }

  function mark(rating) {
    if (flipping) return;
    if (answerReview) {
      turnCard(1);
      return;
    }
    const current = round();
    const item = viewed(current);
    if (!item) return;
    const position = cursor ?? current.history.length;
    const index = position - current.history.length;
    if (index < 0) {
      answerReview = {
        nextCursor: position + 1 < current.history.length ? position + 1 : null
      };
    } else {
      const following = current.queue[index + 1];
      data.undo = {
        scope: scope.value, cursor, id: item.id,
        rating: data.ratings[item.id] ?? null,
        count: data.againCounts[item.id] ?? null,
        round: {
          ...current, queue: [...current.queue], history: [...current.history],
          batch: { ...current.batch, passed: [...current.batch.passed] }
        }
      };
      data.ratings[item.id] = rating;
      if (rating === 'again') {
        data.againCounts[item.id] = (data.againCounts[item.id] ?? 0) + 1;
        current.batch.passed = current.batch.passed.filter(id => id !== item.id);
      }
      document.querySelectorAll('[data-rating-id]').forEach(updatePhraseRating);
      current.queue.splice(index,1);
      current.history.push(item.id);
      current.done++;
      if (rating !== 'again') current.queue = current.queue.filter(id => id !== item.id);
      const nextIndex = current.queue.indexOf(following);
      answerReview = {
        nextCursor: nextIndex > 0 ? current.history.length + nextIndex : null
      };
      cursor = current.history.length - 1;
    }
    if (rating === 'again' && !english.hidden) {
      turnCard(1);
      return;
    }
    paint(true);
    answerNext.focus({ preventScroll: true });
  }

  function move(delta) {
    if ((delta < 0 ? previous : forward).disabled) return;
    if (delta > 0 && answerReview) {
      advanceFromAnswer();
      return;
    }
    const current = round();
    cursor = (cursor ?? current.history.length) + delta;
    if (cursor === current.history.length + current.queue.length) cursor = null;
    paint();
  }

  function showView() {
    stop();
    const cards = location.hash === '#flashcards';
    document.querySelector('main').classList.toggle('card-only', cards);
    const favorites = location.hash === '#favorites';
    const inTrash = location.hash === '#trash';
    trashPanel.hidden = !inTrash;
    list.hidden = cards || favorites || inTrash;
    controls.hidden = !cards;
    favoritesPanel.hidden = !favorites;
    listTab.setAttribute('aria-pressed', String(!list.hidden));
    cardTab.setAttribute('aria-pressed', String(cards));
    favoritesTab.setAttribute('aria-pressed', String(favorites));
    if (cards) paint();
    if (favorites) renderFavorites();
    if (inTrash) renderTrash();
  }

  function renderTrash() {
    const section = element('section','list');
    const title = element('div','section-title');
    title.append(element('h2',null,'垃圾桶'));
    section.append(title);
    const discarded = items.filter(item => discardedIds.has(item.id));
    if (!discarded.length) section.append(element('p','empty','垃圾桶是空的。'));
    for (const item of discarded) {
      const row = element('div','trash-row');
      const text = element('div');
      const english = element('div','en',item.en);
      english.lang = 'en';
      text.append(english,element('div','zh',item.zh));
      const restore = element('button','mode','恢复');
      restore.type = 'button';
      restore.setAttribute('aria-label','恢复 ' + item.zh);
      restore.onclick = () => {
        discardedIds.delete(item.id);
        saveDiscarded();
        render();
        renderTrash();
      };
      row.append(text,restore);
      section.append(row);
    }
    trashPanel.replaceChildren(section);
  }

  trash.addEventListener('click', () => {
    if (flipping) return;
    const item = viewed(round());
    if (!item) return;
    discardedIds.add(item.id);
    saveDiscarded();
    if (data.undo?.id === item.id) delete data.undo;
    cursor = null;
    render();
    paint();
    status.textContent = '已移入垃圾桶。';
  });

  cardTab.addEventListener('click', () => { location.hash = 'flashcards'; });
  favoritesTab.addEventListener('click', () => { location.hash = 'favorites'; });
  listTab.addEventListener('click', () => { location.hash = ''; });
  window.addEventListener('hashchange', showView);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  function setCardTone(surface,item) {
    const count = data.againCounts[item.id] ?? 0;
    surface.dataset.tone = data.ratings[item.id] ?? 'unseen';
    surface.style.setProperty('--depth', Math.min(count * 16,64) + '%');
  }

  function cardPose(offset) {
    const lift = -Math.min(58, Math.abs(offset) * .15);
    const tilt = Math.max(-21,Math.min(21,offset / 16));
    return 'translate3d(' + offset + 'px,' + lift + 'px,0) rotate(' + tilt + 'deg)';
  }

  function settleCard() {
    const start = card.style.transform;
    card.style.transform = '';
    if (start && !reducedMotion.matches) {
      card.animate([{transform:start},{transform:cardPose(0)}],
        {duration:245,easing:'cubic-bezier(.2,.85,.25,1.16)'});
    }
  }

  async function turnCard(delta, dx = 0, speed = 0) {
    if (flipping) return;
    if ((delta < 0 ? previous : forward).disabled) {
      settleCard();
      return;
    }
    const start = card.style.transform || cardPose(0);
    card.style.transform = '';
    if (reducedMotion.matches || card.hidden) {
      move(delta);
      return;
    }

    const distance = (window.innerWidth + card.offsetWidth) / 2 + card.offsetHeight * .32 + 36;
    const fraction = Math.min(1,Math.abs(dx) / distance);
    const duration = Math.max(105, (dx ? 225 : 255) * (1 - fraction) / (1 + speed * .21));
    const deck = card.parentElement;
    const copy = card.cloneNode(true);
    copy.style.height = card.offsetHeight + 'px';
    frame.replaceChildren(copy);
    deck.style.minHeight = card.offsetHeight + 'px';
    deck.classList.add('is-dealing');
    outgoing.hidden = false;
    flipping = true;
    try {
      const exit = copy.animate([
        {transform:start}, {transform:cardPose(-delta * distance)}
      ], {duration,fill:'forwards',easing:dx ? 'cubic-bezier(.22,.17,.55,.88)' : 'cubic-bezier(.34,.02,.62,.86)'});
      move(delta);
      if (card.hidden) {
        await exit.finished;
      } else {
        const from = delta * distance * (1 - fraction * .82);
        const enter = card.animate([
          {transform:cardPose(from),easing:'cubic-bezier(.18,.65,.26,1)',offset:0},
          {transform:cardPose(-delta * 5),easing:'ease-in-out',offset:.79},
          {transform:cardPose(0)}
        ], {duration:dx ? 315 : 355,delay:dx ? 0 : 24,fill:'backwards'});
        await Promise.all([exit.finished,enter.finished]);
      }
    } finally {
      outgoing.hidden = true;
      frame.replaceChildren();
      deck.style.minHeight = '';
      deck.classList.remove('is-dealing');
      flipping = false;
    }
  }

  previous.addEventListener('click', () => turnCard(-1));
  forward.addEventListener('click', () => turnCard(1));
  answerUndo.addEventListener('click', undoRating);
  answerNext.addEventListener('click', () => turnCard(1));
  last.addEventListener('click', () => move(-1));

  let swipeStart = null;
  card.addEventListener('pointerdown', event => {
    if (flipping || !event.isPrimary || event.button !== 0 || event.target.closest('button,input,select,a')) return;
    swipeStart = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX:event.clientX, time:event.timeStamp, vx:0, horizontal: false };
  });
  card.addEventListener('pointermove', event => {
    if (!swipeStart || swipeStart.id !== event.pointerId) return;
    const dx = event.clientX - swipeStart.x;
    const dy = event.clientY - swipeStart.y;
    if (!swipeStart.horizontal) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        swipeStart = null;
        return;
      }
      if (Math.abs(dx) < 8 || Math.abs(dx) < 1.4 * Math.abs(dy)) return;
      swipeStart.horizontal = true;
      card.setPointerCapture(event.pointerId);
      card.classList.add('swipe-dragging');
    }
    const available = dx < 0 ? !forward.disabled : !previous.disabled;
    const dt = Math.max(1,event.timeStamp - swipeStart.time);
    swipeStart.vx = .35 * swipeStart.vx + .65 * (event.clientX - swipeStart.lastX) / dt;
    swipeStart.time = event.timeStamp;
    swipeStart.lastX = event.clientX;
    if (!reducedMotion.matches) card.style.transform = cardPose(available ? dx : dx * .22);
  });
  card.addEventListener('pointercancel', () => {
    swipeStart = null;
    card.classList.remove('swipe-dragging');
    settleCard();
  });
  card.addEventListener('pointerup', event => {
    const start = swipeStart;
    swipeStart = null;
    card.classList.remove('swipe-dragging');
    if (!start?.horizontal || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const speed = event.timeStamp - start.time < 90 ? Math.max(0,Math.min(3,start.vx * Math.sign(dx))) : 0;
    if (Math.abs(dx) < 48 && !(Math.abs(dx) >= 20 && speed > .45)) {
      settleCard();
      return;
    }
    turnCard(dx < 0 ? 1 : -1,dx,speed);
  });

  undo.addEventListener('click', undoRating);
  function undoRating() {
    if (!canUndo(round())) return;
    const previous = data.undo;
    data.rounds[scope.value] = previous.round;
    cursor = previous.cursor;
    if (previous.rating === null) delete data.ratings[previous.id];
    else data.ratings[previous.id] = previous.rating;
    if (previous.count === null) delete data.againCounts[previous.id];
    else data.againCounts[previous.id] = previous.count;
    delete data.undo;
    document.querySelectorAll('[data-rating-id]').forEach(updatePhraseRating);
    paint();
    toggle.focus({ preventScroll: true });
    status.textContent = '已撤销评分。';
  }

  favorite.addEventListener('click', () => {
    const item = viewed(round());
    if (item) toggleFavorite(item);
  });
  scope.addEventListener('change', () => { data.unit = scope.value; cursor = null; paint(); });
  size.addEventListener('change', () => {
    clearUndo();
    data.size = size.value;
    cursor = null;
    paint();
  });
  newBatch.addEventListener('click', () => {
    if (newBatch.hidden) return;
    clearUndo();
    cursor = null;
    data.rounds[scope.value] = startRound(1,makeBatch(round()));
    paint();
  });
  order.addEventListener('change', () => {
    clearUndo();
    data.order = order.value;
    cursor = null;
    const current = round();
    if (order.value === 'random' && current.batch.number === 1 && current.number === 1 && current.done === 0) {
      data.rounds[scope.value] = startRound(1,makeBatch(null));
    } else {
      const ranks = new Map(items.map((item,index) => [item.id,index]));
      const ids = order.value === 'random'
        ? shuffled(current.batch.ids)
        : [...current.batch.ids].sort((a,b) => ranks.get(a) - ranks.get(b));
      const counts = new Map();
      for (const id of current.queue) counts.set(id,(counts.get(id) ?? 0) + 1);
      current.batch.ids = ids;
      current.queue = [
        ...ids.filter(id => counts.get(id) > 0),
        ...ids.filter(id => counts.get(id) > 1)
      ];
    }
    paint();
  });
  function normalizeSpelling(value) {
    return value.normalize('NFKC').toLowerCase()
      .replace(/[‘’]/g,"'").replace(/[‐‑–—]/g,'-').replace(/\s+/g,' ').trim();
  }

  spelling.addEventListener('submit', event => {
    event.preventDefault();
    const item = viewed(round());
    if (!item || spelling.hidden) return;
    const answer = normalizeSpelling(spellingInput.value);
    if (!answer) {
      spellingResult.textContent = '先输入英文词组。';
      return;
    }
    const matches = item.en.split(/\s+\/\s+/).some(variant => normalizeSpelling(variant) === answer);
    spellingResult.textContent = matches ? '拼写正确。' : '拼写有出入，可以再试一次或查看英文。';
    if (matches) {
      const current = round();
      if (!current.batch.passed.includes(item.id)) current.batch.passed.push(item.id);
      masteredButton.disabled = false;
      masteredButton.title = '';
      groupProgress(current);
      save();
      reveal(true);
    }
  });
  toggle.addEventListener('click', () => reveal(english.hidden));
  listen.addEventListener('click', () => {
    const item = viewed(round());
    if (item) pronounce(listen, item, item.unit);
  });
  controls.querySelectorAll('[data-rating]').forEach(button => button.addEventListener('click', () => mark(button.dataset.rating)));
  next.addEventListener('click', () => {
    cursor = null;
    const current = round();
    data.rounds[scope.value] = startRound(current.number + 1,current.batch);
    paint();
    toggle.focus();
  });
  showView();
})();
