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
  const detail = controls.querySelector('#review-detail');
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
  const roundToast = controls.querySelector('#review-round-toast');
  let roundToastTimer;

  function clearRoundToast() {
    clearTimeout(roundToastTimer);
    roundToast.textContent = '';
  }

  function announceRound() {
    clearRoundToast();
    roundToast.textContent = '下一轮开始';
    roundToastTimer = setTimeout(clearRoundToast,1200);
  }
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
  data.mistakes ??= {};
  if (!data.passed) {
    // Previous releases sometimes stored a correct spelling as a mastery rating.
    data.passed = {};
    const verified = new Set();
    for (const r of Object.values(data.rounds)) {
      for (const id of r.batch?.passed || []) verified.add(id);
      for (const [id,a] of Object.entries(r.answers || {})) if (a.correct) verified.add(id);
    }
    for (const [id,e] of Object.entries(data.mistakes)) if (e.fixed) verified.add(id);
    for (const id of verified) {
      if (data.ratings[id] === 'again' || (data.mistakes[id] && !data.mistakes[id].fixed)) continue;
      data.passed[id] = true;
      delete data.ratings[id];
    }
    if (data.undo) data.undo.passed = Boolean(data.undo.round?.batch?.passed?.includes(data.undo.id));
  }
  phrasePassed = data.passed;
  phraseErrors = data.mistakes;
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

  const done = id => Boolean(data.passed[id]) || data.ratings[id] === 'mastered';
  const eligible = id => byId.has(id) && !discardedIds.has(id) && !done(id);
  function startRound(number, preferred = []) {
    const pool = scopedItems().map(item=>item.id).filter(eligible);
    const available = new Set(pool);
    const keep = preferred.filter(id=>available.has(id));
    const other = order.value === 'random' ? shuffled(pool) : pool;
    const limit = data.size === 'all' ? pool.length : Number(data.size);
    const spellingCandidates = other.filter(id=>data.ratings[id]==='known');
    const ids = [...new Set([...keep,...spellingCandidates,...other])].slice(0,limit);
    return {
      batch:{ids,number,size:data.size}, number, done:0, history:[], queue:[...ids],
      spelling:ids.filter(id=>data.ratings[id]==='known')
    };
  }

  function round() {
    const current = data.rounds[scope.value];
    if (current?.batch?.size === data.size && Array.isArray(current.queue) && Number.isInteger(current.number)) {
      current.spelling ??= [];
      current.batch.ids = [...new Set(current.batch.ids)];
      return current;
    }
    return (data.rounds[scope.value] = startRound(1,current?.queue ?? []));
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
      previous.round.batch.size === current.batch.size &&
      (previous.round.batch.number === current.batch.number ||
        (previous.round.batch.number + 1 === current.batch.number && current.done === 0));
  }

  function clearUndo() {
    if (data.undo?.scope === scope.value) delete data.undo;
  }

  function buckets() {
    const all = items.filter(item=>!discardedIds.has(item.id));
    const passed = all.filter(({id})=>data.passed[id]);
    const mastered = all.filter(({id})=>!data.passed[id] && data.ratings[id]==='mastered');
    const known = all.filter(({id})=>!done(id) && data.ratings[id]==='known');
    const errors = all.filter(({id})=>data.mistakes[id]).sort((a,b)=>{
      const first = data.mistakes[a.id];
      const second = data.mistakes[b.id];
      return Number(first.fixed)-Number(second.fixed) || second.time-first.time;
    });
    const again = all.filter(({id})=>!done(id) && data.ratings[id]==='again');
    const fresh = all.filter(({id})=>!done(id) && !data.ratings[id]);
    return {known,passed,mastered,errors,again,fresh,all};
  }

  function groupProgress() {
    const {all,known,passed,mastered} = buckets();
    const green = passed.length + mastered.length;
    const total = all.length;
    const count = known.length + green;
    controls.querySelector('#review-total').textContent = '全库 '+count+'/'+total;
    controls.querySelector('#review-blue').textContent = '会了 '+known.length;
    controls.querySelector('#review-green').textContent = '已完成 '+green;
    meter.firstElementChild.style.width = (green*100/(total||1))+'%';
    meter.lastElementChild.style.width = (known.length*100/(total||1))+'%';
    counters.setAttribute('aria-label','全词库进度 '+count+'/'+total+'，会了 '+known.length+'，拼写通过 '+passed.length+'，已掌握 '+mastered.length+'，查看明细');
  }

  function showDetails() {
    const groups = buckets();
    const tabs = detail.querySelector('#progress-filters');
    const rows = detail.querySelector('#progress-rows');
    tabs.replaceChildren();
    const names = {known:'会了',passed:'拼写通过',mastered:'已掌握',errors:'拼写错误',again:'不会',fresh:'未练习'};
    let selected;
    for (const [key,name] of Object.entries(names)) {
      const button = element('button','mode',name+' '+groups[key].length);
      button.type = 'button';
      button.dataset.filter = key;
      button.onclick = () => {
        for (const tab of tabs.children) tab.setAttribute('aria-pressed',String(tab===button));
        rows.replaceChildren();
        if (key==='errors') rows.append(element('p','caption','待订正和已订正的词都保留原来的拼写记录。'));
        if (!groups[key].length) rows.append(element('p','caption','暂无词组'));
        for (const item of groups[key]) {
          const line = element('article');
          const en = element('div','en');
          wordButtons(en,item.en);
          const n = data.againCounts[item.id] || 0;
          line.append(element('small',null,'Unit '+item.unit+' · 第 '+item.n+' 条 · '+(progressLabel(item.id)||'未练习')+(n?' · 不会 '+n+' 次':'')));
          if (key==='errors') {
            const mistake = data.mistakes[item.id];
            line.append(element('small','spelling-legacy-note',mistakeSummary(mistake)),
              spellingHistory(mistake));
          }
          line.append(en,element('div','zh',item.zh));
          rows.append(line);
        }
        rows.scrollTop = 0;
      };
      tabs.append(button);
      if (!selected && groups[key].length) selected = button;
    }
    (selected||tabs.firstChild).click();
    detail.showModal();
  }
  counters.onclick = showDetails;
  detail.querySelector('header button').onclick = ()=>detail.close();
  detail.onclick = event=>{if(event.target===detail)detail.close();};


  function paint(showAnswer = false) {

    if (!showAnswer) answerReview = null;
    stop();
    status.textContent = '';
    let current = round();
    current.queue = [...new Set(current.queue.filter(id=>eligible(id) && !current.history.includes(id)))];
    if (!answerReview && cursor === null && !current.queue.length) {
      const following = startRound(current.number + 1,current.batch.ids);
      if (following.queue.length) {
        data.rounds[scope.value] = current = following;
        announceRound();
      }
    }
    current.spelling = [...new Set([...current.spelling,...current.queue.filter(id=>data.ratings[id]==='known')])];
    current.history = current.history.filter(id => !discardedIds.has(id));
    undo.disabled = !canUndo(current);
    const available = current.history.length + current.queue.length;
    if (cursor !== null && cursor >= available) cursor = null;
    const index = cursor ?? current.history.length;
    const lookingBack = index < current.history.length;
    const item = viewed(current);
    previous.disabled = index === 0;
    forward.disabled = !answerReview && index >= available - (current.queue.length ? 1 : 0);
    groupProgress();
    position.textContent = '第 ' + current.number + ' 轮 · ' + (item
      ? '第 ' + (index + 1) + ' / ' + available + ' 张' + (lookingBack ? ' · 已练过' : '')
      : '本轮结束');
    card.hidden = !item;
    end.hidden = Boolean(item);
    end.textContent = '当前范围已全部完成。';
    last.hidden = Boolean(item) || current.history.length === 0;
    const spellMode = item && current.spelling.includes(item.id);
    const result = spellMode && lookingBack && current.answers?.[item.id];
    ratings.hidden = Boolean(answerReview || spellMode);
    answerNav.hidden = !answerReview;
    answerUndo.disabled = undo.disabled || data.undo?.id !== item?.id;
    if (item) {
      const rating = progressLabel(item.id) ?? '未标记';
      const attempts = data.againCounts[item.id] ?? 0;
      setCardTone(card,item);
      controls.querySelector('#review-label').textContent = 'Unit ' + item.unit + ' · 第 ' + item.n + ' 条 · ' + rating + ' · 不会 ' + attempts + ' 次';
      prompt.textContent = item.zh;
      wordButtons(english,item.en);
      updateFavorite(favorite,item,false);
      toggle.hidden = Boolean(spellMode);
      reveal(showAnswer || Boolean(spellMode && lookingBack));
      spelling.hidden = showAnswer || !current.spelling.includes(item.id) || lookingBack;
      masteredButton.disabled = false;
      spellingInput.value = '';
      spellingResult.replaceChildren();
      if (result) showCorrection(spellingResult,result);
      Promise.resolve(loadPack(item.unit)).catch(() => {});
    }
    save();
  }

  function advanceFromAnswer() {
    cursor = answerReview.nextCursor;
    paint();
    (card.hidden ? end : toggle.hidden ? listen : toggle).focus({preventScroll:true});
  }

  function mark(rating,attempt = null) {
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
        passed: Boolean(data.passed[item.id]),
        rating: data.ratings[item.id] ?? null,
        mistake: data.mistakes[item.id] ?? null,
        count: data.againCounts[item.id] ?? null,
        round: {
          ...current, queue: [...current.queue], history: [...current.history],
          batch: { ...current.batch }
        }
      };
      if (attempt) {
        const id = item.id;
        current.answers = {...current.answers,[id]:attempt};
        const old = data.mistakes[id];

        if (attempt.correct) {
          data.passed[id] = true;
          if (old) data.mistakes[id] = {...old,fixed:true};
        } else {
          data.mistakes[id] = recordMistake(old,attempt);
        }
      }
      if (attempt?.correct) delete data.ratings[item.id];
      else data.ratings[item.id] = rating;
      if (rating === 'again') {
        data.againCounts[item.id] = (data.againCounts[item.id] ?? 0) + 1;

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
    if (!english.hidden && (rating === 'again' || (index >= 0 && !current.queue.length))) {
      forward.disabled = false;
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
    const errors = location.hash === '#mistakes';
    mistakesTab.setAttribute('aria-pressed',String(errors));
    mistakes.hidden = !errors;
    if (errors) renderMistakes();
    const comparing = location.hash === '#compare';
    contrastPanel.hidden = !comparing;
    compareTab.setAttribute('aria-pressed',String(comparing));
    if (comparing) renderContrasts();
    const inTrash = location.hash === '#trash';
    trashPanel.hidden = !inTrash;
    list.hidden = cards || favorites || inTrash || errors || comparing;
    controls.hidden = !cards;
    favoritesPanel.hidden = !favorites;
    listTab.setAttribute('aria-pressed', String(!list.hidden));
    cardTab.setAttribute('aria-pressed', String(cards));
    favoritesTab.setAttribute('aria-pressed', String(favorites));
    if (cards) paint();
    else clearRoundToast();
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
    surface.dataset.tone = data.passed[item.id] ? 'passed' : data.ratings[item.id] ?? 'unseen';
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
    if (flipping || !event.isPrimary || event.button !== 0 || event.target.closest('button:not(.word-tip),input,select,a')) return;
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
    if (previous.passed) data.passed[previous.id] = true;
    else delete data.passed[previous.id];
    if ('mistake' in previous) {
      if (previous.mistake === null) delete data.mistakes[previous.id];
      else data.mistakes[previous.id] = previous.mistake;
    }
    if (previous.rating === null) delete data.ratings[previous.id];
    else data.ratings[previous.id] = previous.rating;
    if (previous.count === null) delete data.againCounts[previous.id];
    else data.againCounts[previous.id] = previous.count;
    delete data.undo;
    document.querySelectorAll('[data-rating-id]').forEach(updatePhraseRating);
    clearRoundToast();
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
  order.addEventListener('change', () => {
    clearUndo();
    data.order = order.value;
    cursor = null;
    const current = round();
    if (order.value === 'random' && current.batch.number === 1 && current.number === 1 && current.done === 0) {
      data.rounds[scope.value] = startRound(1);
    } else {
      const ranks = new Map(items.map((item,index) => [item.id,index]));
      const ids = order.value === 'random'
        ? shuffled(current.batch.ids)
        : [...current.batch.ids].sort((a,b) => ranks.get(a) - ranks.get(b));
      current.batch.ids = ids;
      current.queue = ids.filter(id=>current.queue.includes(id));
    }
    paint();
  });
  function normalizeSpelling(value) {
    return value.normalize('NFKC').toLowerCase()
      .replace(/[‘’]/g,"'").replace(/[‐‑–—]/g,'-').replace(/\s+/g,' ').trim();
  }

  const mistakes = document.querySelector('#mistakes');
  const mistakesTab = document.querySelector('#mistakes-tab');
  mistakesTab.onclick = () => location.hash = 'mistakes';

  // Shortest edit alignment, with replacements shown as a deletion plus insertion.
  function compare(input,target) {
    const a = [...input], b = [...target];
    const m = a.length, n = b.length;
    const d = Array.from({length:m+1},()=>new Uint16Array(n+1));
    for (let i=m;i>=0;i--) for (let j=n;j>=0;j--) {
      d[i][j] = i===m ? n-j : j===n ? m-i : a[i]===b[j] ? d[i+1][j+1] :
        1+Math.min(d[i+1][j],d[i][j+1],d[i+1][j+1]);
    }
    const parts = [];
    for (let i=0,j=0;i<m || j<n;) {
      if (a[i]===b[j]) {parts.push(['span',a[i++]]); j++;}
      else if (i<m && d[i][j]===1+d[i+1][j]) parts.push(['del',a[i++]]);
      else if (j<n && d[i][j]===1+d[i][j+1]) parts.push(['ins',b[j++]]);
      else parts.push(['del',a[i++]],['ins',b[j++]]);
    }
    return {target,distance:d[0][0],parts};
  }

  function showCorrection(node,result) {
    if (result.correct) {
      node.textContent = '拼写正确，已通过';
      return;
    }
    if (result.forgot) {
      node.textContent = node === spellingResult ? '已记入错题本，下一轮再拼' : '上次练习忘记了';
      return;
    }
    const line = element('span','correction');
    line.lang = 'en';
    for (const [kind,char] of compare(result.input,result.target).parts) {
      const value = kind !== 'span' && char===' ' ? '␣' : char;
      if (line.lastChild?.localName===kind) line.lastChild.append(value);
      else line.append(element(kind,null,value));
    }
    node.replaceChildren(line);
    if (node===spellingResult) node.append(element('small',null,'已记入错题本，下一轮再拼'));
  }

  function mistakeVariants(mistake) {
    if (!mistake) return [];
    // Old records only saved the most recent wrong answer.
    return mistake.variants ?? [{...mistake,count:1}];
  }

  function recordMistake(previous,attempt) {
    const time = Date.now();
    const variants = mistakeVariants(previous);
    const matching = variants.find(entry=>attempt.forgot ? entry.forgot :
      !entry.forgot && entry.input===attempt.input && entry.target===attempt.target);
    const latest = {...attempt,count:(matching?.count ?? 0)+1,time};
    return {
      ...attempt,count:(previous?.count ?? 0)+1,time,fixed:false,
      variants:[latest,...variants.filter(entry=>entry!==matching)]
    };
  }

  function mistakeSummary(mistake) {
    return '共错 '+mistake.count+' 次 · '+(mistake.fixed ? '已订正' : '待订正');
  }

  function spellingHistory(mistake) {
    const list = element('ul','spelling-history');
    let listed = 0;
    for (const variant of mistakeVariants(mistake)) {
      const row = element('li');
      const correction = element('div');
      if (variant.forgot) correction.textContent = '忘记了';
      else showCorrection(correction,variant);
      row.append(correction,element('small','error-count',variant.count+' 次'));
      list.append(row);
      listed += variant.count;
    }
    if (listed < mistake.count) {
      const row = element('li');
      row.append(element('small',null,'旧版只保存最后一次错法'),
        element('small','error-count',(mistake.count-listed)+' 次'));
      list.append(row);
    }
    return list;
  }

  function renderMistakes() {
    const errors = Object.entries(data.mistakes).filter(([id])=>byId.has(id) && !discardedIds.has(id))
      .sort(([,a],[,b])=>Number(a.fixed)-Number(b.fixed)||b.time-a.time);
    mistakes.replaceChildren(element('h2',null,'待订正 '+errors.filter(([,e])=>!e.fixed).length+' 条 · 共 '+errors.length+' 条'));
    if (!errors.length) mistakes.append(element('p','caption','拼错的词组会自动收录在这里。'));
    else mistakes.append(element('p','caption','红色下划线表示补入，删除线表示多写，␣ 表示空格。'));
    for (const [id,result] of errors) {
      const item = byId.get(id);
      const row = element('article','mistake');
      const answer = element('div','en');
      wordButtons(answer,item.en);
      row.append(element('small',null,'Unit '+item.unit+' · 第 '+item.n+' 条 · '+mistakeSummary(result)),
        element('h2',null,item.zh),spellingHistory(result),element('small',null,'正确拼写'),answer);
      mistakes.append(row);
    }
  }

  controls.querySelector('#review-forgot-spelling').addEventListener('click', () => {
    const item = viewed(round());
    if (!item || spelling.hidden || flipping) return;
    mark('known', {
      input: '',
      target: normalizeSpelling(item.en.split(/\s+\/\s+/)[0]),
      correct: false,
      forgot: true
    });
  });

  spelling.addEventListener('submit', event => {
    event.preventDefault();
    const item = viewed(round());
    if (!item || spelling.hidden || flipping) return;
    const input = normalizeSpelling(spellingInput.value);
    if (!input) {
      spellingResult.textContent = '先输入英文词组。';
      return;
    }
    const best = item.en.split(/\s+\/\s+/).map(v=>compare(input,normalizeSpelling(v)))
      .sort((a,b)=>a.distance-b.distance)[0];
    const correct = !best.distance;
    mark('known',{input,target:best.target,correct});
  });

  const compareTab = document.querySelector('#compare-tab');
  const contrastPanel = document.querySelector('#compare-panel');
  const contrastSearch = document.querySelector('#contrast-search');
  const quiz = document.querySelector('#contrast-quiz');
  const references = new Map(items.map(item=>[item.unit+'.'+item.n,item]));
  const contrasts = JSON.parse(document.querySelector('#contrast-data').textContent)
    .map(([title,tip,...terms])=>({title,tip,terms:terms.map(([key,ref,note])=>({key,item:references.get(ref),note}))}));
  const availableTerms = group => group.terms.filter(t=>!discardedIds.has(t.item.id));
  let testing = false;
  compareTab.onclick = ()=>location.hash='compare';
  contrastSearch.oninput = renderContrasts;
  quiz.onclick = ()=>{
    testing = !testing;
    quiz.textContent = testing ? '显示全部英文' : '隐藏英文自测';
    quiz.setAttribute('aria-pressed',String(testing));
    renderContrasts();
  };

  function showRelated(key) {
    const box = document.querySelector('#word-related');
    box.replaceChildren();
    for (const group of contrasts) {
      const terms = availableTerms(group);
      if (terms.length<2 || !terms.some(t=>t.key===key)) continue;
      const section = element('section');
      section.append(element('small',null,'易混词 · '+group.title));
      terms.sort((a,b)=>Number(b.key===key)-Number(a.key===key));
      for (const {key:term,item,note} of terms) {
        const line = element('div');
        const keyword = element('strong');
        wordButtons(keyword,term);
        line.append(keyword, '  '+note,element('span',null,item.en+' · '+item.zh));
        section.append(line);
      }
      box.append(section);
    }
    box.hidden = !box.childElementCount;
  }

  function renderContrasts() {
    stop();
    const results = document.querySelector('#contrast-list');
    const query = contrastSearch.value.toLowerCase().trim();
    const fragment = document.createDocumentFragment();
    for (const group of contrasts) {
      const terms = availableTerms(group);
      if (terms.length<2) continue;
      const text = [group.title,group.tip,...terms.flatMap(t=>[t.item.en,t.item.zh,t.note])].join(' ').toLowerCase();
      if (!text.includes(query)) continue;
      const article = element('article','contrast');
      const header = element('header');
      header.append(element('h2',null,group.title));
      const tip = element('div','contrast-tip',group.tip);
      tip.hidden = testing;
      header.append(tip);
      article.append(header);
      const grid = element('div','contrast-grid');
      for (const {item,key,note} of terms) {
        const cell = element('section');
        const label = element('div','contrast-label');
        const source = element('small',null,'U'+item.unit+' · '+String(item.n).padStart(2,'0'));
        const zh = element(testing?'button':'strong',null,item.zh);
        label.append(zh,source);
        const answer = element('div','contrast-answer');
        const en = element('div','contrast-en');
        wordButtons(en,item.en);
        for (const button of en.children) {
          if (button.textContent.toLowerCase()===key) button.classList.add('focus-word');
        }
        const audio = element('button','mode','听读音');
        audio.type = 'button';
        audio.dataset.playLabel = '听读音 '+item.zh;
        audio.setAttribute('aria-label',audio.dataset.playLabel);
        audio.setAttribute('aria-pressed','false');
        audio.onclick = ()=>pronounce(audio,item,item.unit);
        const foot = element('div','contrast-note');
        foot.append(element('span',null,note),audio);
        answer.append(en,foot);
        if (testing) {
          answer.hidden = true;
          zh.type='button';
          zh.setAttribute('aria-expanded','false');
          zh.onclick = ()=>{
            if (active===audio) stop();
            answer.hidden = !answer.hidden;
            zh.setAttribute('aria-expanded',String(!answer.hidden));
            tip.hidden = Boolean(grid.querySelector('.contrast-answer[hidden]'));
          };
        }
        cell.append(label,answer);
        grid.append(cell);
      }
      article.append(grid);
      fragment.append(article);
    }
    const count = fragment.childElementCount;
    document.querySelector('#contrast-count').textContent = count+' 组 · '+(testing?'点中文逐条核对答案':'点英文单词查看释义和构词');
    results.replaceChildren(fragment);
    if (!count) results.append(element('p','empty','没有匹配的对比组，试试输入一个单词或中文关键词。'));
  }


  const info = document.querySelector('#word-info');
  const sounds = {"a":[0,0,2220],"abdominal":[0,2220,4702],"accepted":[0,6922,4702],"acid":[0,11624,4049],"acupuncture":[0,15673,5747],"acute":[0,21420,4179],"adjunct":[0,25599,4441],"administer":[0,30040,5094],"adoptive":[0,35134,4702],"adrenaline":[0,39836,4833],"advisor":[0,44669,4441],"agent":[0,49110,4310],"aggressive":[0,53420,4963],"algorithm":[0,58383,4963],"all":[0,63346,2873],"allergic":[0,66219,4179],"allergy":[0,70398,3918],"alleviation":[0,74316,6269],"allocation":[0,80585,5747],"alternative":[1,0,5486],"amino":[1,5486,3396],"an":[1,8882,3135],"analgesia":[1,12017,5747],"and":[1,17764,3135],"animal":[1,20899,3526],"antibiotic":[1,24425,6008],"antigen":[1,30433,4702],"anxiety":[1,35135,4571],"aorto":[1,39706,4049],"appetite":[1,43755,4179],"approved":[1,47934,5224],"around":[1,53158,4049],"array":[1,57207,3135],"arterial":[1,60342,4702],"as":[1,65044,3265],"attack":[1,68309,3657],"autoimmune":[1,71966,5486],"autonomous":[1,77452,5094],"autonomy":[1,82546,4310],"available":[2,0,4179],"bacillus":[2,4179,4441],"based":[2,8620,3918],"be":[2,12538,2351],"beaten":[2,14889,3788],"become":[2,18677,4049],"bed":[2,22726,2743],"bedridden":[2,25469,4310],"beneficence":[2,29779,5616],"bilateral":[2,35395,4963],"bilirubin":[2,40358,4963],"biological":[2,45321,5224],"biomedical":[2,50545,5094],"bioterrorist":[2,55639,6792],"block":[2,62431,3396],"blood":[2,65827,3135],"bottled":[2,68962,3265],"brain":[2,72227,3657],"breathing":[2,75884,4179],"bubonic":[2,80063,4310],"building":[2,84373,4179],"burgeoning":[3,0,4310],"bypass":[3,4310,4571],"caloric":[3,8881,4310],"cap":[3,13191,3265],"care":[3,16456,3265],"case":[3,19721,3657],"centered":[3,23378,3918],"chest":[3,27296,4571],"childproof":[3,31867,6400],"chronic":[3,38267,4179],"circulation":[3,42446,6530],"clinical":[3,48976,3918],"clock":[3,52894,3788],"closely":[3,56682,4441],"comfort":[3,61123,4049],"complaints":[3,65172,6008],"complementary":[3,71180,5747],"complications":[3,76927,7184],"computerized":[3,84111,5877],"confusion":[4,0,5355],"congestive":[4,5355,5355],"conjunctivitis":[4,10710,6922],"consent":[4,17632,4702],"contract":[4,22334,5094],"control":[4,27428,4441],"conventional":[4,31869,4702],"coronary":[4,36571,4179],"correlated":[4,40750,4702],"cost":[4,45452,4179],"counter":[4,49631,3918],"course":[4,53549,3788],"crude":[4,57337,3396],"curable":[4,60733,4179],"curb":[4,64912,3135],"damage":[4,68047,4441],"decaying":[4,72488,4310],"decision":[4,76798,4571],"dental":[4,81369,3526],"design":[4,84895,3918],"dexa":[5,0,3918],"dialysis":[5,3918,5747],"diastolic":[5,9665,5616],"die":[5,15281,2612],"dietician":[5,17893,5616],"diminished":[5,23509,4441],"discharge":[5,27950,4833],"discontinue":[5,32783,5486],"disease":[5,38269,4179],"distribution":[5,42448,6139],"domain":[5,48587,4049],"dosage":[5,52636,4833],"drug":[5,57469,3657],"east":[5,61126,3788],"effect":[5,64914,4179],"effectiveness":[5,69093,5486],"electrical":[5,74579,4702],"electronic":[5,79281,5355],"emboli":[5,84636,3788],"emergency":[6,0,4963],"emergent":[6,4963,4179],"emerging":[6,9142,4310],"emission":[6,13452,4441],"empowerment":[6,17893,5747],"end":[6,23640,3135],"epidemiology":[6,26775,6269],"establishment":[6,33044,6400],"ethical":[6,39444,3918],"ethicist":[6,43362,5094],"evaluation":[6,48456,6530],"evidence":[6,54986,4310],"exacerbate":[6,59296,5224],"examination":[6,64520,6400],"exclusive":[6,70920,5355],"excrete":[6,76275,5224],"experimental":[6,81499,5616],"experimentation":[7,0,7967],"exposed":[7,7967,5877],"facility":[7,13844,4441],"failure":[7,18285,4571],"fair":[7,22856,3657],"fairness":[7,26513,4702],"family":[7,31215,4179],"fatal":[7,35394,3657],"father":[7,39051,4049],"fever":[7,43100,3918],"flow":[7,47018,3396],"flu":[7,50414,3396],"follow":[7,53810,3657],"food":[7,57467,3657],"formal":[7,61124,3918],"formula":[7,65042,4310],"function":[7,69352,5486],"gamma":[7,74838,3396],"genetic":[7,78234,3918],"go":[7,82152,2482],"grain":[7,84634,3788],"group":[8,0,3526],"harm":[8,3526,3657],"health":[8,7183,3657],"heart":[8,10840,3396],"hepatitis":[8,14236,5747],"herb":[8,19983,2873],"herbal":[8,22856,3657],"herbicide":[8,26513,4571],"hippocratic":[8,31084,5355],"home":[8,36439,4179],"hospice":[8,40618,5747],"hospital":[8,46365,4702],"human":[8,51067,4702],"ideal":[8,55769,4049],"illness":[8,59818,4310],"imbalance":[8,64128,5224],"immune":[8,69352,4310],"impact":[8,73662,4179],"in":[8,77841,3004],"inactivity":[8,80845,4963],"incidence":[8,85808,4571],"increasing":[9,0,5355],"infection":[9,5355,5486],"infectious":[9,10841,5224],"infiltrates":[9,16065,5877],"informed":[9,21942,4963],"infrastructure":[9,26905,6269],"intake":[9,33174,4179],"integrative":[9,37353,5224],"intensive":[9,42577,5094],"interferon":[9,47671,5616],"internal":[9,53287,4179],"intervention":[9,57466,5616],"into":[9,63082,3135],"intravenous":[9,66217,4963],"investigation":[9,71180,6792],"irb":[9,77972,4310],"jaundice":[9,82282,4963],"judgment":[10,0,4702],"justice":[10,4702,5616],"labored":[10,10318,3657],"latent":[10,13975,4179],"left":[10,18154,4310],"lesion":[10,22464,4441],"level":[10,26905,3396],"life":[10,30301,3788],"lifestyle":[10,34089,5747],"literature":[10,39836,4963],"liver":[10,44799,3265],"living":[10,48064,4179],"load":[10,52243,3004],"lobe":[10,55247,3135],"loss":[10,58382,3788],"lower":[10,62170,3526],"machine":[10,65696,4441],"magnetic":[10,70137,4571],"maintenance":[10,74708,5224],"making":[10,79932,4702],"malaise":[10,84634,4441],"malaria":[11,0,4049],"mammogram":[11,4049,5094],"management":[11,9143,4833],"measure":[11,13976,3526],"mechanism":[11,17502,4963],"mechanistic":[11,22465,5486],"media":[11,27951,3396],"medical":[11,31347,3788],"medication":[11,35135,5877],"medicine":[11,41012,4702],"meningitis":[11,45714,5877],"metabolic":[11,51591,4833],"metabolism":[11,56424,6269],"metastases":[11,62693,6269],"microbe":[11,68962,4571],"micronutrient":[11,73533,6400],"modality":[11,79933,4179],"model":[11,84112,3657],"mold":[12,0,3265],"morbidity":[12,3265,4310],"morphine":[12,7575,5094],"mosquito":[12,12669,4049],"multiple":[12,16718,4441],"nausea":[12,21159,3918],"needs":[12,25077,4179],"nervous":[12,29256,4441],"neurodegeneration":[12,33697,7445],"neurological":[12,41142,5616],"neuromuscular":[12,46758,5747],"neuron":[12,52505,4571],"neurosurgeon":[12,57076,6008],"new":[12,63084,2612],"nursing":[12,65696,4833],"nutrition":[12,70529,5355],"oath":[12,75884,3265],"obligation":[12,79149,5747],"obstructive":[12,84896,5355],"occupational":[13,0,5486],"of":[13,5486,3265],"off":[13,8751,3265],"office":[13,12016,4702],"operating":[13,16718,4702],"operative":[13,21420,4702],"optimal":[13,26122,4049],"optimize":[13,30171,4571],"option":[13,34742,4833],"outcome":[13,39575,4702],"over":[13,44277,3265],"overload":[13,47542,4310],"pain":[13,51852,3526],"palliative":[13,55378,4963],"pandemic":[13,60341,4702],"panic":[13,65043,4049],"pap":[13,69092,3265],"paracetamol":[13,72357,5355],"paradigm":[13,77712,4441],"paternalistic":[13,82153,6661],"path":[14,0,3657],"pathogenic":[14,3657,5094],"pathophysiology":[14,8751,7445],"patient":[14,16196,4833],"pediatric":[14,21029,5486],"perform":[14,26515,4833],"perfusion":[14,31348,5224],"peripheral":[14,36572,4441],"permanent":[14,41013,4310],"perpetual":[14,45323,4702],"pesticide":[14,50025,4963],"phenotype":[14,54988,4310],"physical":[14,59298,4179],"physician":[14,63477,4963],"physiologic":[14,68440,5616],"plague":[14,74056,3788],"planner":[14,77844,3788],"plausible":[14,81632,4179],"pneumonia":[14,85811,4179],"positron":[15,0,5486],"post":[15,5486,4179],"practice":[15,9665,5094],"practicing":[15,14759,5486],"precision":[15,20245,4833],"preclinical":[15,25078,4833],"prescription":[15,29911,5747],"pressure":[15,35658,4049],"prevalence":[15,39707,4963],"prevention":[15,44670,5224],"preventive":[15,49894,4702],"primary":[15,54596,4702],"principle":[15,59298,4310],"procedure":[15,63608,4571],"process":[15,68179,5224],"professional":[15,73403,4833],"professor":[15,78236,4833],"prognosis":[15,83069,5747],"program":[16,0,4963],"progressive":[16,4963,5224],"protein":[16,10187,4571],"protocol":[16,14758,4441],"provide":[16,19199,3526],"provider":[16,22725,4310],"psychological":[16,27035,6008],"public":[16,33043,4179],"pulmonary":[16,37222,4702],"purview":[16,41924,3918],"quality":[16,45842,3918],"random":[16,49760,4441],"randomized":[16,54201,5094],"ray":[16,59295,2743],"re":[16,62038,2743],"real":[16,64781,3265],"recommend":[16,68046,4441],"record":[16,72487,3396],"recurrent":[16,75883,4571],"reductionistic":[16,80454,6661],"refill":[17,0,4441],"registered":[17,4441,4571],"rehabilitation":[17,9012,7184],"relapse":[17,16196,4963],"relationship":[17,21159,6008],"renew":[17,27167,3265],"report":[17,30432,3918],"research":[17,34350,4441],"residency":[17,38791,4702],"resistance":[17,43493,5486],"resonance":[17,48979,4833],"respiratory":[17,53812,5486],"respond":[17,59298,5355],"rest":[17,64653,4310],"restraint":[17,68963,5616],"resurgent":[17,74579,4833],"risk":[17,79412,4310],"scan":[17,83722,4702],"scarlet":[18,0,4963],"scientific":[18,4963,6139],"sclerosis":[18,11102,6139],"screening":[18,17241,4963],"search":[18,22204,3918],"seasonality":[18,26122,5616],"secondary":[18,31738,5224],"sedentary":[18,36962,5224],"self":[18,42186,3918],"severe":[18,46104,4049],"shape":[18,50153,3657],"shift":[18,53810,4571],"skilled":[18,58381,4179],"skin":[18,62560,4702],"slow":[18,67262,3396],"smear":[18,70658,4310],"social":[18,74968,4441],"spiritual":[18,79409,5224],"stamina":[18,84633,4179],"station":[19,0,5616],"statistics":[19,5616,6269],"stay":[19,11885,3788],"stimulation":[19,15673,6400],"strain":[19,22073,4963],"strategy":[19,27036,4833],"stress":[19,31869,5094],"strict":[19,36963,4963],"study":[19,41926,3788],"subject":[19,45714,4963],"support":[19,50677,4179],"surface":[19,54856,5355],"surge":[19,60211,4049],"surgery":[19,64260,4310],"surgical":[19,68570,4571],"surveillance":[19,73141,5616],"swine":[19,78757,4702],"symptom":[19,83459,4963],"syndrome":[20,0,5355],"system":[20,5355,5616],"table":[20,10971,3657],"tablet":[20,14628,4441],"team":[20,19069,3526],"teeth":[20,22595,3788],"term":[20,26383,3526],"test":[20,29909,4179],"the":[20,34088,2351],"therapeutic":[20,36439,5486],"therapist":[20,41925,5094],"therapy":[20,47019,3788],"through":[20,50807,3396],"time":[20,54203,3526],"to":[20,57729,2873],"tomography":[20,60602,5224],"toxic":[20,65826,4702],"toxicity":[20,70528,4963],"toxin":[20,75491,5094],"traditional":[20,80585,4441],"transgression":[21,0,6400],"transient":[21,6400,4963],"treatment":[21,11363,4833],"trial":[21,16196,3788],"tuberculin":[21,19984,5355],"tuberculosis":[21,25339,7053],"typical":[21,32392,3918],"ubiquity":[21,36310,4702],"unhealthy":[21,41012,4441],"unit":[21,45453,4049],"up":[21,49502,2873],"usual":[21,52375,3918],"vaccine":[21,56293,5224],"vessel":[21,61517,4049],"virulence":[21,65566,4963],"visit":[21,70529,3788],"vomiting":[21,74317,4571],"waistline":[21,78888,5224],"ward":[21,84112,3265],"water":[21,87377,3526],"weakness":[22,0,4963],"west":[22,4963,4310],"wide":[22,9273,3004],"widespread":[22,12277,5747],"withdraw":[22,18024,3918],"x":[22,21942,3657],"year":[22,25599,3004]};
  const wordPlay = info.querySelector('#word-play');
  function playWord() {
    const key = info.querySelector('h2').textContent.toLowerCase();
    const [pack,start,length] = sounds[key];
    stop();
    pronounce(wordPlay,{start,length},'word'+pack,key);
  }
  wordPlay.onclick = playWord;
  document.addEventListener('pointerdown',event=>{
    const word = event.target.closest('.word-tip');
    if (!word) return;
    const [pack] = sounds[word.textContent.toLowerCase()];
    Promise.resolve(loadPack('word'+pack)).catch(()=>{});
  },{passive:true});
  info.addEventListener('close',()=>{
    if (!info.open && active===wordPlay) stop();
  });
  info.querySelector('.close-word').onclick = ()=>info.close();
  info.onclick = event => { if (event.target===info) info.close(); };
  document.addEventListener('click',event=>{
    const word = event.target.closest('.word-tip');
    if (!word || (flipping && card.contains(word))) return;
    const [meaning,root,hint] = glossary[word.textContent.toLowerCase()];
    info.querySelector('h2').textContent = word.textContent;
    const lines = info.querySelectorAll('p');
    lines[0].textContent = meaning;
    lines[1].textContent = root || '基础词，整体记忆';
    lines[2].textContent = hint;
    showRelated(word.textContent.toLowerCase());
    if (!info.open) info.showModal();
    info.scrollTop = 0;
    playWord();
  });

  toggle.addEventListener('click', () => reveal(english.hidden));
  listen.addEventListener('click', () => {
    const item = viewed(round());
    if (item) pronounce(listen, item, item.unit);
  });
  list.addEventListener('click', event => {
    const trashButton = event.target.closest('[data-list-trash]');
    if (!trashButton) return;
    const item = byId.get(trashButton.dataset.listTrash);
    const restoring = discardedIds.delete(item.id);
    if (!restoring) {
      discardedIds.add(item.id);
      if (data.undo?.id === item.id) delete data.undo;
    }
    saveDiscarded();
    updateListTrash(trashButton.closest('.row'),item);
    groupProgress();
    save();
    status.textContent = restoring ? '已还原词组。' : '已移入垃圾桶。';
  });

  list.addEventListener('click', event => {
    const button = event.target.closest('[data-mark-known]');
    if (!button) return;
    const id = button.dataset.markKnown;
    if (!eligible(id) || data.ratings[id] === 'known') return;

    data.ratings[id] = 'known';
    const current = data.rounds[scope.value];
    if (current?.done === 0 && scopedItems().some(item=>item.id===id)) {
      const queued = current.batch.ids;
      const ready = queued.filter(queuedId=>data.ratings[queuedId]==='known');
      data.rounds[scope.value] = startRound(current.number,[...ready,id,...queued]);
    }
    if (data.undo?.id === id) delete data.undo;
    document.querySelectorAll('[data-rating-id]').forEach(updatePhraseRating);
    groupProgress();
    save();
  });

  controls.querySelectorAll('[data-rating]').forEach(button => button.addEventListener('click', () => mark(button.dataset.rating)));
  showView();
})();

const glossary = {"a": ["一个", "", "a patient 一位患者"], "abdominal": ["腹部的", "abdomin-腹部＋-al 形容词", "从 abdomen 腹部联想到腹痛"], "accepted": ["被认可的", "accept 接受＋-ed", "大家都接受的疗法"], "acid": ["酸", "", "amino acid 氨基酸，酸在后"], "acupuncture": ["针灸", "acu-针＋puncture 刺孔", "想象细针刺入穴位"], "acute": ["急性的", "acu-尖锐", "来得像针刺一样突然，与 chronic 对记"], "adjunct": ["辅助的；辅助物", "ad-向＋junct 连接", "附加到主疗法上的辅助治疗"], "administer": ["给予；施用", "ad-＋minister 服务", "护士给患者用药"], "adoptive": ["收养的", "adopt 收养＋-ive", "与 biological 亲生的对记"], "adrenaline": ["肾上腺素", "ad-靠近＋ren 肾＋-al＋-ine", "肾上腺靠近肾，紧张时想起它"], "advisor": ["顾问", "advise 建议＋-or 人", "给 advice 的人"], "agent": ["行动者；药剂", "ag-做＋-ent 人或物", "能自主行动的人是 autonomous agent"], "aggressive": ["积极的；侵袭性的", "ag-向＋gress 前进＋-ive", "治疗向前猛攻，记积极治疗"], "algorithm": ["算法", "按音节 al·go·rithm", "按步骤计算，末尾同 rhythm 一样有 thm"], "all": ["全部", "", "all treatment 所有治疗"], "allergic": ["过敏的", "allerg-过敏＋-ic", "人对花粉过敏用 be allergic to"], "allergy": ["过敏；过敏症", "allerg-过敏＋-y", "名词以 y 收尾，形容词换成 ic"], "alleviation": ["缓解", "alleviate 减轻＋-ion", "lev 有轻的意思，负担变轻"], "allocation": ["分配", "allocate 分配＋-ion", "把患者分到不同组，双 l"], "alternative": ["替代的；替代方案", "altern-交替＋-ative", "一个不行就换另一个"], "amino": ["氨基的", "amin-胺＋-o", "amino 在 acid 前，合成氨基酸"], "an": ["一个", "", "元音音素前用 an，如 an infection"], "analgesia": ["镇痛；无痛", "an-无＋alges 痛觉＋-ia 状态", "没有痛觉就是无痛"], "and": ["和", "", "把两侧并列的词连起来"], "animal": ["动物", "anim-生命、气息", "联想 animation 让画面动起来"], "antibiotic": ["抗生素", "anti-抗＋bio 生命＋-tic", "抗击细菌的药，注意两个 i"], "antigen": ["抗原", "anti-与抗体相关＋-gen 产生", "抗原 antigen 与抗体 antibody 成对记"], "anxiety": ["焦虑", "anxi-焦虑＋-ety", "anxious 是焦虑的，名词末尾换 ety"], "aorto": ["主动脉的", "aort-主动脉＋连接元音 o", "aorta 去 a 接 o，再接 coronary"], "appetite": ["食欲", "按音节 ap·pe·tite", "看到美食胃口大开，双 p"], "approved": ["获批准的", "approve 批准＋-ed", "审批盖章，两个 p"], "around": ["围绕；大约", "a-＋round 圆", "绕钟一圈就是全天"], "array": ["一系列；排列", "", "一整排东西组成 an array of"], "arterial": ["动脉的", "arteri-动脉＋-al", "artery 去 y 换 ial"], "as": ["如同；作为", "", "as usual 像往常一样"], "attack": ["攻击；发作", "", "突然袭来，双 t"], "autoimmune": ["自身免疫的", "auto-自身＋immune 免疫的", "免疫系统针对自己"], "autonomous": ["自主的", "auto-自己＋nom 法则＋-ous", "自己给自己定规则"], "autonomy": ["自主权", "auto-自己＋nom 法则＋-y", "自己作决定的权利"], "available": ["可获得的；有空的", "avail 有用＋-able 可以", "需要时能找到"], "bacillus": ["杆菌", "bacill-小杆＋-us", "两个 l 像两根小杆"], "based": ["以…为基础的", "base 基础＋-ed", "evidence-based 以证据为基础"], "be": ["是；处于", "", "be exposed to 处于暴露状态"], "beaten": ["被踩出的；被打败的", "beat 的过去分词", "反复踩出的路是 beaten path"], "become": ["变得", "be-＋come", "走到一种新状态"], "bed": ["床", "", "bed rest 卧床休息"], "bedridden": ["卧床不起的", "bed 床＋ridden 受困的", "被困在床上，双 d"], "beneficence": ["行善；有利原则", "bene-好＋fic 做＋-ence", "为患者做好事"], "bilateral": ["双侧的", "bi-两＋later 侧＋-al", "左右两侧同时出现"], "bilirubin": ["胆红素", "bili-胆汁＋rub 红＋-in", "胆汁里的红色素，联想 ruby 红宝石"], "biological": ["生物学的；亲生的", "bio-生命＋log 研究＋-ical", "亲生父亲有生物学联系"], "biomedical": ["生物医学的", "bio-生命＋medical 医学的", "生物加医学"], "bioterrorist": ["生物恐怖主义者；生物恐怖的", "bio-生物＋terrorist 恐怖分子", "先写 bio，再写 terrorist"], "block": ["块；阻断", "", "building block 像搭积木的基本块"], "blood": ["血液", "", "blood flow 血流，双 o"], "bottled": ["瓶装的", "bottle 瓶＋-ed", "装进瓶里的水"], "brain": ["脑", "", "大脑像指挥中心"], "breathing": ["呼吸", "breathe 呼吸＋-ing", "动词 breathe 去 e 再加 ing"], "bubonic": ["腹股沟淋巴结肿大的；腺鼠疫的", "bubon-淋巴结肿块＋-ic", "记 bubo 肿块与 bubonic plague 腺鼠疫"], "building": ["建造；建筑物", "build 建造＋-ing", "building blocks 用来搭建的积木"], "burgeoning": ["迅速增长的", "burgeon 萌发＋-ing", "像嫩芽一样迅速长大"], "bypass": ["旁路；搭桥", "by 旁边＋pass 经过", "从堵塞处旁边绕过去"], "caloric": ["热量的", "calor-热＋-ic", "联想 calorie 卡路里"], "cap": ["盖子", "", "帽子盖头，瓶盖盖瓶"], "care": ["照护；关心", "", "care for 照顾某人"], "case": ["病例；情况", "", "一个患者对应一份病例"], "centered": ["以…为中心的", "center 中心＋-ed", "patient 放前面，患者在中心"], "chest": ["胸部", "", "联想胸片 chest X-ray"], "childproof": ["防儿童开启的", "child 儿童＋-proof 防…的", "像 waterproof 防水一样记"], "chronic": ["慢性的", "chron-时间＋-ic", "持续时间长，与 acute 对记"], "circulation": ["循环", "circul-圆圈＋-ation", "血液在体内绕圈"], "clinical": ["临床的", "clinic 诊所＋-al", "从诊所想到临床"], "clock": ["钟", "", "around the clock 绕钟一圈"], "closely": ["紧密地", "close 接近＋-ly", "距离近，联系也紧密"], "comfort": ["舒适；安慰", "com-＋fort 强", "安慰让人重新有力量"], "complaints": ["不适；主诉", "complain 抱怨＋-t＋-s", "患者说出来的不舒服"], "complementary": ["补充的", "complement 补足＋-ary", "补全 complete，记住中间是 e"], "complications": ["并发症", "complicate 使复杂＋-ion＋-s", "额外问题使病情复杂"], "computerized": ["计算机化的", "computer＋-ize 使…化＋-ed", "用电脑处理图像"], "confusion": ["困惑；意识混乱", "confuse 混淆＋-ion", "事情混在一起分不清"], "congestive": ["充血的；淤积的", "congest 堵塞＋-ive", "想象交通拥堵 congestion"], "conjunctivitis": ["结膜炎", "conjunctiv-结膜＋-itis 炎症", "conjunctiva 去 a 加 itis"], "consent": ["同意；许可", "con-共同＋sent 感受", "双方意见一致"], "contract": ["感染；合同", "con-一起＋tract 拉", "contract meningitis 染上脑膜炎"], "control": ["控制；对照", "", "实验组旁边是 control group"], "conventional": ["常规的", "convention 惯例＋-al", "按惯例做"], "coronary": ["冠状动脉的", "coron-冠＋-ary", "血管像冠一样围住心脏"], "correlated": ["相关的", "cor-共同＋relate 联系＋-ed", "两个变化连在一起，双 r"], "cost": ["费用；成本", "", "cost 和 effect 对照投入与效果"], "counter": ["柜台", "", "药店柜台上能买到的药"], "course": ["过程；疗程", "", "疾病走过的路就是病程"], "crude": ["粗略的；未经加工的", "", "粗略算法还没精细加工"], "curable": ["可治愈的", "cure 治愈＋-able 可以", "去 e 加 able"], "curb": ["抑制；路缘", "", "路缘挡住车，联想控制食欲"], "damage": ["损害", "", "liver damage 肝损伤"], "decaying": ["腐坏的", "decay 腐坏＋-ing", "牙齿慢慢蛀坏，保留 y"], "decision": ["决定", "decide 决定的名词形式", "decide 的 d 换成 s 再接 ion"], "dental": ["牙齿的", "dent-牙＋-al", "dentist 牙医看牙"], "design": ["设计", "de-＋sign 标记", "先画出研究方案"], "dexa": ["双能X线吸收测定法", "dual-energy X-ray absorptiometry", "取 D、E、X、A 四个字母"], "dialysis": ["透析", "dia-穿过＋lysis 分解、分离", "隔着膜分离物质"], "diastolic": ["舒张期的", "diastol-舒张＋-ic", "diastole 舒张期去 e 加 ic"], "die": ["死亡", "", "die of 死于某病"], "dietician": ["营养师", "diet 饮食＋-ician 专业人员", "管饮食的人，教材用 c，也写 dietitian"], "diminished": ["减弱的", "diminish 减少＋-ed", "联想 mini 变小"], "discharge": ["出院；排出", "dis-解除＋charge 负责", "解除住院状态"], "discontinue": ["停止", "dis-相反＋continue 继续", "不再继续"], "disease": ["疾病", "dis-失去＋ease 舒适", "失去舒适感"], "distribution": ["分配；分布", "distribute 分发＋-ion", "把资源分到各处"], "domain": ["领域", "", "记专业人员负责的范围"], "dosage": ["剂量；给药量", "dose 一剂＋-age", "dose 去 e 加 age"], "drug": ["药物", "", "drug resistance 耐药性"], "east": ["东方", "", "太阳从东边升起，与 west 对记"], "effect": ["效果；作用", "ef-向外＋fect 做", "做出来的结果"], "effectiveness": ["有效性", "effective 有效的＋-ness", "把有效变成名词"], "electrical": ["电的", "electr-电＋-ical", "电刺激用 electrical"], "electronic": ["电子的", "electron 电子＋-ic", "电子病历用 electronic"], "emboli": ["栓子（复数）", "embolus 栓子的复数", "us 结尾换 i"], "emergency": ["紧急情况", "emerg-出现＋-ency", "突然出现的急事"], "emergent": ["新出现的；紧急的", "emerge 出现＋-ent", "与 emerging 一起记"], "emerging": ["正在出现的", "emerge 出现＋-ing", "新发疾病正在出现"], "emission": ["发射", "e-向外＋miss 送＋-ion", "把粒子送出去，双 s"], "empowerment": ["赋权", "em-使＋power 权力＋-ment", "把决定权交给患者"], "end": ["末尾；终点", "", "end of life 生命末期"], "epidemiology": ["流行病学", "epi-在…上＋dem 人群＋-ology 学科", "研究人群中疾病的分布"], "establishment": ["机构；权威群体", "establish 建立＋-ment", "已建立起来的专业体系"], "ethical": ["伦理的", "ethic 伦理＋-al", "ethical principle 伦理原则"], "ethicist": ["伦理学家", "ethic 伦理＋-ist 专家", "研究伦理的人"], "evaluation": ["评价；评估", "evaluate 评估＋-ion", "联想 value，判断价值"], "evidence": ["证据", "evident 明显的同族词", "使事实变明显的材料"], "exacerbate": ["加重；使恶化", "ex-加强＋acer 尖锐", "按 ex·ac·er·bate 分段拼"], "examination": ["检查；考试", "examine 检查＋-ation", "检查身体或知识"], "exclusive": ["独有的；排他的", "ex-向外＋clus 关闭＋-ive", "把其他人关在外面"], "excrete": ["排泄", "ex-向外＋cret 分离", "分离后排出体外"], "experimental": ["实验性的", "experiment 实验＋-al", "实验性治疗"], "experimentation": ["实验；试验", "experiment＋-ation", "self 在前就是自我实验"], "exposed": ["暴露的", "expose 暴露＋-ed", "be exposed to 暴露于"], "facility": ["设施；机构", "facil-容易＋-ity", "提供便利的场所"], "failure": ["衰竭；失败", "fail 失效＋-ure", "心脏功能失效"], "fair": ["公平的", "", "fair play 公平竞争"], "fairness": ["公平性", "fair 公平＋-ness", "形容词加 ness 变名词"], "family": ["家庭", "", "family practice 面向家庭的全科医疗"], "fatal": ["致命的", "fat-命运＋-al", "用 fate 命运联想致命结局"], "father": ["父亲", "", "与 mother 母亲对记"], "fever": ["发热", "", "高烧 high fever"], "flow": ["流动；流量", "", "想象血像河水一样流动"], "flu": ["流感", "influenza 的简写", "取中间的 flu"], "follow": ["跟随", "", "follow-up 跟进、随访"], "food": ["食物", "", "food allergy 食物过敏"], "formal": ["正式的", "form 形式＋-al", "有规范形式的"], "formula": ["配方；公式", "按音节 for·mu·la", "把药材按公式配好"], "function": ["功能；发挥作用", "funct-履行＋-ion", "某器官能完成的任务"], "gamma": ["伽马", "希腊字母 γ", "在 alpha、beta 之后"], "genetic": ["遗传的", "gen-产生、基因＋-etic", "联想 gene 基因"], "go": ["去；经历", "", "go through 经历"], "grain": ["谷物；颗粒", "", "一粒米 a grain of rice"], "group": ["组；群体", "", "研究对象分组"], "harm": ["伤害", "", "do no harm 不伤害"], "health": ["健康", "与 healthy 同族", "健康的 healthy 去 y"], "heart": ["心脏", "", "想象心形图案"], "hepatitis": ["肝炎", "hepat-肝＋-itis 炎症", "肝加炎，连起来读"], "herb": ["草药", "", "herbal 去 al 得草药"], "herbal": ["草药的", "herb 草药＋-al", "herbal formula 草药配方"], "herbicide": ["除草剂", "herb 草＋-icide 杀灭剂", "杀草和杀虫对记"], "hippocratic": ["希波克拉底的", "Hippocrates 人名派生", "人名开头双 p，后接 Oath"], "home": ["家；照护机构", "", "nursing home 护理院"], "hospice": ["临终关怀；安宁疗护机构", "hosp-接待、照料", "与 hospital 对记，结尾 ice"], "hospital": ["医院", "hosp-接待、照料", "hospital stay 住院"], "human": ["人；人类的", "", "human subject 人体研究受试者"], "ideal": ["理想；理想的", "与 idea 想法同族", "心中最好的 idea"], "illness": ["疾病", "ill 生病的＋-ness", "生病的状态"], "imbalance": ["失衡", "im-不＋balance 平衡", "天平一边沉下去"], "immune": ["免疫的", "", "immune system 免疫系统，双 m"], "impact": ["影响；冲击", "im-向内＋pact 撞紧", "碰撞产生影响"], "in": ["在…中", "", "in distribution 在分配中"], "inactivity": ["缺乏活动", "in-不＋activity 活动", "活动前加否定"], "incidence": ["新发率；发生率", "incid-发生＋-ence", "新发生的病例，与 prevalence 对记"], "increasing": ["日益增长的", "increase 增加＋-ing", "曲线向上"], "infection": ["感染", "infect 感染＋-ion", "病原体进入后发生感染"], "infectious": ["传染性的；感染性的", "infect 感染＋-ious", "感染名词用 ion，形容词用 ious"], "infiltrates": ["浸润影；浸润物", "in-进入＋filtr 过滤＋-ate＋-s", "想象液体渗进组织"], "informed": ["知情的", "inform 告知＋-ed", "被告知后再同意"], "infrastructure": ["基础设施", "infra-下方＋structure 结构", "支撑上层的底部结构"], "intake": ["摄入量", "in 向内＋take 拿", "拿进体内的量"], "integrative": ["整合的", "integrate 整合＋-ive", "把东西方医学结合起来"], "intensive": ["加强的；密集的", "intens-强烈＋-ive", "ICU 的 I"], "interferon": ["干扰素", "interfere 干扰＋-on", "记住干扰一词的 interfer"], "internal": ["内部的；内科的", "intern-内部＋-al", "internal medicine 内科学"], "intervention": ["干预", "inter-之间＋vent 来＋-ion", "来到中间插手干预"], "into": ["进入；变成", "in＋to", "从外到内，塑造成某种形状"], "intravenous": ["静脉内的", "intra-里面＋ven 静脉＋-ous", "IV 的 I 和 V"], "investigation": ["调查；研究", "investigate 调查＋-ion", "像侦探一样调查病因"], "irb": ["机构审查委员会", "Institutional Review Board", "机构、审查、委员会各取首字母"], "jaundice": ["黄疸", "jaun-黄色", "联想法语 jaune 黄色"], "judgment": ["判断；判断力", "judge 判断＋-ment", "美式拼写去掉 e"], "justice": ["公正；正义", "just 公正的＋-ice", "与 fairness 公平一起记"], "labored": ["费力的", "labor 劳动＋-ed", "呼吸也像干重活"], "latent": ["潜伏的", "lat-隐藏＋-ent", "藏着没显现"], "left": ["左侧的", "", "与 right 对记"], "lesion": ["病灶；损伤", "les-损伤＋-ion", "想象影像上的异常区域"], "level": ["水平；程度", "", "水平线表示高低"], "life": ["生命；生活", "", "quality of life 生活质量"], "lifestyle": ["生活方式", "life 生活＋style 方式", "两个词直接连写"], "literature": ["文献；文学", "liter-文字＋-ature", "文字资料汇集成文献"], "liver": ["肝脏", "", "联想 liver damage 肝损伤"], "living": ["生活；活着的", "live 生活＋-ing", "去 e 再接 ing"], "load": ["负荷；负担", "", "想象身上的重物"], "lobe": ["叶；肺叶", "", "像树叶一样分叶"], "loss": ["丧失；减少", "lose 失去的名词", "lose 变 loss，双 s"], "lower": ["较低的；下部的", "low 低＋-er", "下肺叶 lower lobe"], "machine": ["机器", "", "life-support machine 生命支持设备"], "magnetic": ["磁性的", "magnet 磁铁＋-ic", "磁铁有磁性"], "maintenance": ["维持；保养", "maintain 的名词", "注意中间写 ten，末尾 ance"], "making": ["制作；作出", "make 做＋-ing", "make a decision 变 decision-making"], "malaise": ["不适；倦怠", "mal-不好＋aise 舒适", "不舒服，末尾 aise"], "malaria": ["疟疾", "mal-坏＋aria 空气", "旧称来自坏空气，用来记拼写"], "mammogram": ["乳房X线片", "mamm-乳房＋-gram 影像记录", "两个 m 连着，结尾是图像"], "management": ["管理；处理", "manage 管理＋-ment", "manage 保留 e"], "measure": ["措施；测量", "", "take measures 采取措施"], "mechanism": ["机制；机理", "mechan-机械＋-ism", "想象齿轮如何运转"], "mechanistic": ["机械论的；机制层面的", "mechan-机械＋-istic", "把复杂现象看作机器运转"], "media": ["媒体；媒介", "medium 的复数形式", "social media 社交媒体"], "medical": ["医学的", "medic-医治＋-al", "medical 修饰名词"], "medication": ["药物；用药", "medicate 用药＋-ion", "想到处方上的药"], "medicine": ["医学；药物", "medic-医治＋-ine", "学科和药品都能用"], "meningitis": ["脑膜炎", "mening-脑膜＋-itis 炎症", "脑膜加炎"], "metabolic": ["代谢的", "metabol-代谢＋-ic", "代谢名词 ism 换 ic"], "metabolism": ["新陈代谢", "metabol-变化＋-ism", "体内不断发生物质变化"], "metastases": ["转移灶（复数）", "metastasis 的复数", "末尾 sis 换 ses"], "microbe": ["微生物", "micro-微小＋与 bios 生命相关的词基", "想象显微镜下的小生物"], "micronutrient": ["微量营养素", "micro-微量＋nutrient 营养素", "营养素前加 micro"], "modality": ["方式；治疗手段", "mod-方式＋-ality", "联想 mode 模式"], "model": ["模型；模式", "", "动物模型 animal model"], "mold": ["塑造；模具", "", "用模具塑成形"], "morbidity": ["患病情况；发病率", "morbid 患病的＋-ity", "与 mortality 死亡率区分"], "morphine": ["吗啡", "morph-＋-ine 药物名结尾", "按 mor·phine 拼，ph 发 f"], "mosquito": ["蚊子", "西班牙语 mosca 苍蝇＋-ito 小", "小飞虫，记中间 qu"], "multiple": ["多个的；多发性", "multi-多＋-ple 倍", "多个部位同时出现"], "nausea": ["恶心", "naus-船", "想象晕船想吐"], "needs": ["需求", "need 需要＋-s", "心理需求常用复数"], "nervous": ["神经的；紧张的", "nerv-神经＋-ous", "紧张时神经绷紧"], "neurodegeneration": ["神经退行性变", "neuro-神经＋degeneration 退化", "神经功能逐渐退化"], "neurological": ["神经系统的；神经病学的", "neuro-神经＋log 学科＋-ical", "neurology 换成形容词"], "neuromuscular": ["神经肌肉的", "neuro-神经＋muscular 肌肉的", "神经指挥肌肉"], "neuron": ["神经元", "neur-神经＋-on", "神经信号的传递单元"], "neurosurgeon": ["神经外科医生", "neuro-神经＋surgeon 外科医生", "神经加外科医生"], "new": ["新的", "", "new strain 新毒株"], "nursing": ["护理", "nurse 护理＋-ing", "护士做的工作"], "nutrition": ["营养", "nutri-滋养＋-tion", "与 nutrient 营养素一起记"], "oath": ["誓言", "", "take an oath 宣誓"], "obligation": ["义务", "ob-＋lig 绑定＋-ation", "被责任约束"], "obstructive": ["阻塞性的", "obstruct 阻碍＋-ive", "想象通道被堵住"], "occupational": ["职业的；作业的", "occupation 职业、活动＋-al", "occupational therapy 作业治疗"], "of": ["…的", "", "quality of life 从后往前读"], "off": ["离开；偏离", "", "off the path 离开小路"], "office": ["办公室；诊室", "", "医生办公、接诊的地方"], "operating": ["手术的；操作中的", "operate 手术＋-ing", "手术台用 operating table"], "operative": ["手术的", "operate 手术＋-ive", "post-operative 手术后的"], "optimal": ["最佳的", "optim-最好＋-al", "最佳状态用形容词"], "optimize": ["优化", "optim-最好＋-ize 使", "使之达到最佳"], "option": ["选项；选择", "opt 选择＋-ion", "列出可选方案"], "outcome": ["结果；结局", "out 出＋come 来", "最后出来的结果"], "over": ["超过；在…上方", "", "over the counter 越过柜台"], "overload": ["超负荷", "over-超过＋load 负荷", "装得太多超过容量"], "pain": ["疼痛", "", "pain relief 缓解疼痛"], "palliative": ["姑息的；缓和的", "palliate 缓解＋-ive", "缓解痛苦，双 l"], "pandemic": ["大流行", "pan-全部＋dem 人群＋-ic", "波及广泛人群"], "panic": ["恐慌", "", "panic attack 惊恐发作"], "pap": ["巴氏的", "Papanicolaou 姓氏的简称", "取人名前三个字母，Pap smear"], "paracetamol": ["对乙酰氨基酚", "按拼写 para·cet·amol", "分三段读，末尾 mol"], "paradigm": ["范式；典范", "para-旁、对照＋deigm 示例", "作为样板对照，g 不发音"], "paternalistic": ["家长式的", "pater-父亲＋-nal＋-istic", "像家长一样替别人决定"], "path": ["路径；小路", "", "beaten path 走惯的路"], "pathogenic": ["致病的", "patho-疾病＋-genic 产生的", "能引起疾病"], "pathophysiology": ["病理生理学", "patho-疾病＋physiology 生理学", "研究疾病状态下的生理变化"], "patient": ["患者；有耐心的", "pati-忍受＋-ent", "忍受病痛的人"], "pediatric": ["儿科的", "ped-儿童＋iatr 医治＋-ic", "给儿童看病"], "perform": ["执行；实施", "", "perform surgery 实施手术"], "perfusion": ["灌注", "per-穿过＋fus 倾注＋-ion", "血液灌入并流过组织"], "peripheral": ["外周的", "peri-周围＋pher 携带＋-al", "从中心向周围想"], "permanent": ["永久的", "per-持续＋man 留下＋-ent", "一直留下不消失"], "perpetual": ["持续不断的", "按音节 per·pet·u·al", "两个 p 反复出现"], "pesticide": ["杀虫剂；农药", "pest 害虫＋-icide 杀灭剂", "杀害虫用 pest"], "phenotype": ["表型", "pheno-显现＋type 类型", "表现出来的特征"], "physical": ["身体的；物理的", "physic-自然、物理＋-al", "体检检查身体，物理治疗也用它"], "physician": ["内科医生；医师", "physic 旧指医术＋-ian 从业者", "末尾 ian 指人"], "physiologic": ["生理的", "physio-自然、生理＋log 研究＋-ic", "physiology 的形容词"], "plague": ["瘟疫；鼠疫", "", "bubonic plague 腺鼠疫，末尾 gue"], "planner": ["规划人员", "plan 计划＋-er", "做计划的人，双 n"], "plausible": ["看似合理的", "plaus-赞同＋-ible 可以", "能让人点头接受"], "pneumonia": ["肺炎", "pneumon-肺＋-ia 状态", "开头 p 不发音，拼写别漏"], "positron": ["正电子", "positive 正的＋electron 电子的混成词", "正电荷取 posi，电子取 tron"], "post": ["在…之后", "post-后", "与 pre- 对记"], "practice": ["实践；行医", "", "medical practice 医疗实践"], "practicing": ["执业的", "practice 执业＋-ing", "正在行医的医生"], "precision": ["精确；精准", "pre-＋cis 切＋-ion", "想象精确切开"], "preclinical": ["临床前的", "pre-之前＋clinical 临床的", "进入临床之前"], "prescription": ["处方", "pre-预先＋script 写＋-ion", "医生预先写好用药单"], "pressure": ["压力", "press 压＋-ure", "按压时感到压力"], "prevalence": ["患病率；流行程度", "prevalent 普遍的名词形式", "看现有病例，与新发 incidence 对记"], "prevention": ["预防", "pre-之前＋vent 来＋-ion", "在疾病来之前防范"], "preventive": ["预防性的", "prevent 预防＋-ive", "名词 ion 换成 ive"], "primary": ["初级的；原发的", "prim-第一＋-ary", "最先出现、第一层级"], "principle": ["原则", "", "规则 rule 和 principle 都以 le 结尾"], "procedure": ["程序；操作", "proced-前进＋-ure", "按步骤向前做"], "process": ["过程", "pro-向前＋cess 走", "一步步走完，双 s"], "professional": ["专业人员；专业的", "profession 职业＋-al", "从事专业工作的人"], "professor": ["教授", "profess 公开讲授＋-or 人", "在讲台上授课的人"], "prognosis": ["预后", "pro-提前＋gnos 知道＋-is", "预先判断病情走向"], "program": ["计划；项目", "pro-在前＋gram 写", "把计划提前写下"], "progressive": ["进行性的", "progress 进展＋-ive", "病情不断发展"], "protein": ["蛋白质", "按拼写 pro·tein", "吃鸡蛋补蛋白，记 ei 顺序"], "protocol": ["方案；规程", "按音节 pro·to·col", "研究开始前写好方案"], "provide": ["提供", "pro-提前＋vid 看", "预先看到需要并提供帮助"], "provider": ["提供者", "provide 提供＋-r 人", "提供医疗服务的人"], "psychological": ["心理的", "psych-心灵＋log 研究＋-ical", "心理学 psychology 变形容词"], "public": ["公共的", "", "public health 公共卫生"], "pulmonary": ["肺的", "pulmon-肺＋-ary", "想到肺部就记 pulmon"], "purview": ["范围；权限", "按拼写 pur·view", "能看见的 view 联想管辖范围"], "quality": ["质量；品质", "", "quality of life 生活质量"], "random": ["随机的", "", "闭眼抽签就是 random"], "randomized": ["随机化的", "random 随机＋-ize 使＋-ed", "随机分组后做试验"], "ray": ["射线；光线", "", "一束光 a ray of light"], "re": ["再次", "re-再、重新", "re-emerging 再次出现"], "real": ["真实的；实际的", "", "real-time 实时的"], "recommend": ["推荐；建议", "re-＋commend 称赞", "称赞后推荐，一个 c 两个 m"], "record": ["记录；病历", "re-再＋cord 心", "用记录帮自己记在心里"], "recurrent": ["反复发生的", "re-再＋curr 跑＋-ent", "病又跑回来，双 r"], "reductionistic": ["还原论的", "reduction 还原＋-istic", "把整体拆成更小部分研究"], "refill": ["再装满；续配", "re-再次＋fill 装满", "药瓶再次装满"], "registered": ["注册的", "register 登记＋-ed", "登记在册"], "rehabilitation": ["康复", "re-重新＋habil 能力＋-itation", "重新获得活动能力"], "relapse": ["复发", "re-再＋laps 滑落", "病情又滑回去"], "relationship": ["关系", "relation 联系＋-ship 状态", "患者与医务人员之间的联系"], "renew": ["更新；续开", "re-再＋new 新", "使旧处方重新有效"], "report": ["报告", "re-回＋port 带", "把检查结果带回来"], "research": ["研究", "re-加强＋search 搜寻", "深入搜寻答案"], "residency": ["住院医师培训", "resident 住院医师的名词形式", "住院医师经历的培训期"], "resistance": ["抵抗；耐药性", "resist 抵抗＋-ance", "抵抗药物作用"], "resonance": ["共振", "re-回＋son 声音＋-ance", "听到回响想到共振"], "respiratory": ["呼吸的", "respir-呼吸＋-atory", "respiration 呼吸变形容词"], "respond": ["回应；起反应", "re-回＋spond 答", "身体对治疗作出回应"], "rest": ["休息", "", "bed rest 在床上休息"], "restraint": ["克制；约束", "restrain 约束＋-t", "给行为拉上缰绳"], "resurgent": ["再度兴起的", "re-再＋surg 升起＋-ent", "像浪潮再次涌起"], "risk": ["风险", "", "risk of relapse 复发风险"], "scan": ["扫描", "", "想象扫描仪扫过身体"], "scarlet": ["猩红色的", "", "scarlet fever 猩红热"], "scientific": ["科学的", "scient-知识＋-ific", "science 科学对应的形容词"], "sclerosis": ["硬化", "scler-硬＋-osis 病理状态", "变硬的状态"], "screening": ["筛查", "screen 筛选＋-ing", "像筛子一样筛出需要进一步检查的人"], "search": ["搜索", "", "search term 搜索词"], "seasonality": ["季节性", "season 季节＋-al＋-ity", "随季节变化的特点"], "secondary": ["第二级的；继发的", "second 第二＋-ary", "排在 primary 之后"], "sedentary": ["久坐的", "sed-坐＋-entary", "联想 sit，一坐就是一天"], "self": ["自己；自我", "", "self-experimentation 自我实验"], "severe": ["严重的", "", "severe pain 剧痛"], "shape": ["形状；塑造", "", "mold into a shape 塑成某种形状"], "shift": ["转变；转移", "", "换挡时出现变化"], "skilled": ["熟练的；专业的", "skill 技能＋-ed", "掌握技能的"], "skin": ["皮肤", "", "skin test 皮肤试验"], "slow": ["缓慢的；减缓", "", "slow down 慢下来"], "smear": ["涂片；涂抹", "", "在玻片上涂一层"], "social": ["社会的；社交的", "soci-伙伴、社会＋-al", "在社交媒体上交朋友"], "spiritual": ["精神的；心灵的", "spirit 精神＋-ual", "心灵方面的支持"], "stamina": ["耐力；体力", "按音节 sta·mi·na", "跑长跑需要耐力"], "station": ["站；工作区", "stat-站立＋-ion", "护士工作的站点"], "statistics": ["统计数据；统计学", "statistic 统计量＋-s", "按 sta·tis·tics 分段"], "stay": ["停留", "", "hospital stay 在医院停留"], "stimulation": ["刺激", "stimulate 刺激＋-ion", "电刺激使肌肉有反应"], "strain": ["菌株；毒株；拉伤", "", "new flu strain 新流感毒株"], "strategy": ["策略", "按音节 strat·e·gy", "先定策略再行动"], "stress": ["压力；应激", "", "stress management 管理压力"], "strict": ["严格的", "strict-拉紧", "把规定收得很紧"], "study": ["研究；学习", "", "随访研究 follow-up study"], "subject": ["受试者；主题", "sub-下＋ject 投放", "置于研究观察之下的人"], "support": ["支持", "sup-在下＋port 承载", "从下方托住，双 p"], "surface": ["表面", "sur-在上＋face 面", "最上面的一层"], "surge": ["激增；涌起", "", "想象浪潮突然升高"], "surgery": ["外科；手术", "与 surgeon 外科医生同族", "医生是 surgeon，手术是 surgery"], "surgical": ["外科的；手术的", "surg-外科＋-ical", "surgery 的形容词"], "surveillance": ["监测；监视", "sur-在上＋veill 看守＋-ance", "从高处持续观察，双 l"], "swine": ["猪", "", "swine flu 猪流感"], "symptom": ["症状", "按拼写 symp·tom", "患者感觉到的不适，别漏 p"], "syndrome": ["综合征", "syn-一起＋drom 跑", "各种症状一起出现"], "system": ["系统", "按音节 sys·tem", "许多部件组成整体"], "table": ["桌；台", "", "operating table 手术台"], "tablet": ["药片", "按音节 tab·let", "桌面一样扁平的小药片"], "team": ["团队", "", "多人协作的医疗团队"], "teeth": ["牙齿（复数）", "tooth 的复数", "两个 o 换两个 e"], "term": ["术语；词项", "", "搜索框里输入的词"], "test": ["检查；试验", "", "skin test 皮试"], "the": ["这；该（定冠词）", "", "指双方都知道的事物"], "therapeutic": ["治疗的", "therapeut-治疗＋-ic", "注意拼写中间是 peu"], "therapist": ["治疗师", "therap-治疗＋-ist 人", "做 therapy 的人"], "therapy": ["治疗；疗法", "therap-治疗＋-y", "治疗方法用 y，治疗师用 ist"], "through": ["通过；经历", "", "go through 从头到尾经历"], "time": ["时间", "", "real-time 当下这一刻"], "to": ["到；向；对", "", "respond to 对…作出反应"], "tomography": ["断层成像", "tomo-切层＋-graphy 成像", "像切面包一样逐层成像"], "toxic": ["有毒的", "tox-毒＋-ic", "形容词以 ic 收尾"], "toxicity": ["毒性", "toxic 有毒的＋-ity", "毒的性质用 ity"], "toxin": ["毒素", "tox-毒＋-in 物质", "有毒的物质"], "traditional": ["传统的", "tradition 传统＋-al", "代代相传的"], "transgression": ["违反；越界", "trans-越过＋gress 走＋-ion", "越过伦理界限"], "transient": ["短暂的", "trans-穿过＋i 走＋-ent", "路过不停留"], "treatment": ["治疗；处理", "treat 治疗＋-ment", "把动作变成名词"], "trial": ["试验；尝试", "try 尝试的名词", "try 换成 trial"], "tuberculin": ["结核菌素", "tubercul-结核＋-in 物质", "结尾 in 表物质"], "tuberculosis": ["结核病", "tubercul-结核＋-osis 病理状态", "结尾 osis 表疾病"], "typical": ["典型的", "typ-类型＋-ical", "代表某种类型"], "ubiquity": ["无处不在；普遍性", "ubiqu-到处＋-ity", "ubiquitous 无处不在的，换名词"], "unhealthy": ["不健康的", "un-不＋healthy 健康的", "健康前面加否定"], "unit": ["单位；病区", "uni-一", "一个独立单元"], "up": ["向上；跟进", "", "follow-up 后续跟进"], "usual": ["通常的", "use 使用的同族词", "as usual 像往常一样"], "vaccine": ["疫苗", "vacc-牛，源于牛痘接种", "联想牛痘疫苗，双 c"], "vessel": ["血管；容器", "", "装着血液的管道"], "virulence": ["毒力", "virulent 毒力强的名词形式", "病原体致病能力的强弱"], "visit": ["就诊；拜访", "vis-看", "去看医生"], "vomiting": ["呕吐", "vomit 呕吐＋-ing", "恶心 nausea 之后可能呕吐"], "waistline": ["腰围；腰线", "waist 腰＋line 线", "绕腰一圈的线"], "ward": ["病房；病区", "", "medical ward 内科病房"], "water": ["水", "", "bottled water 瓶装水"], "weakness": ["虚弱；无力", "weak 弱＋-ness", "虚弱的状态"], "west": ["西方", "", "太阳落下的方向"], "wide": ["广泛的；宽的", "", "双臂张开表示宽"], "widespread": ["广泛分布的", "wide 广＋spread 扩散", "扩散范围很广"], "withdraw": ["撤回；停止", "with-向后＋draw 拉", "把已经采取的治疗撤回"], "x": ["X射线中的 X", "字母 X 表未知", "与 ray 连写时加连字符"], "year": ["年", "", "10-year 作定语时 year 用单数"]};
