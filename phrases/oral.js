const topics = JSON.parse(document.querySelector('#data').textContent);
const nav = document.querySelector('#topics');
const loopAll = document.querySelector('#loop-all');
const topic = document.querySelector('#topic');
const status = document.querySelector('#status');
const audio = new Audio();
const packs = new Map();
let active = null;
let clipUrl = null;
let request = 0;

function node(tag, value, className) {
  const el = document.createElement(tag);
  if (value) el.textContent = value;
  if (className) el.className = className;
  return el;
}
function loadPack(unit) {
  if (!packs.has(unit)) {
    const pending = fetch('oral-audio-' + unit + '.bin').then(response => {
      if (!response.ok) throw new Error('Audio download failed');
      return response.arrayBuffer();
    }).then(bytes => {
      packs.set(unit, bytes);
      return bytes;
    }).catch(error => {
      packs.delete(unit);
      throw error;
    });
    packs.set(unit, pending);
  }
  return packs.get(unit);
}
function stop() {
  request++;
  audio.pause();
  audio.loop = false;
  if (active) active.setAttribute('aria-pressed','false');
  active = null;
  if (clipUrl) {
    audio.removeAttribute('src');
    URL.revokeObjectURL(clipUrl);
    clipUrl = null;
  }
}
audio.addEventListener('ended',stop);
async function play(unit, clip, button, repeat = false) {
  const same = active === button;
  stop();
  status.textContent = '';
  if (same) return;
  const current = request;
  active = button;
  audio.loop = repeat;
  active.setAttribute('aria-pressed','true');
  try {
    if (clip.src) {
      audio.src = clip.src;
      await audio.play();
      return;
    }
    let pack = loadPack(unit);
    if (!(pack instanceof ArrayBuffer)) {
      status.textContent = '正在载入音频…';
      pack = await pack;
    }
    if (current !== request) return;
    status.textContent = '';
    const data = pack.slice(clip.offset,clip.offset+clip.length);
    clipUrl = URL.createObjectURL(new Blob([data],{type:'audio/mpeg'}));
    audio.src = clipUrl;
    await audio.play();
  } catch {
    if (current !== request) return;
    stop();
    status.textContent = '音频暂时无法播放，请再点一次。';
  }
}
function timestamp(seconds) {
  const t = Math.floor(seconds);
  return Math.floor(t/60) + ':' + String(t%60).padStart(2,'0');
}
function show(item) {
  if (active !== loopAll) stop();
  status.textContent = '';
  [...nav.children].forEach((button,i) => button.setAttribute('aria-pressed',String(i + 1 === item.id)));
  Promise.resolve(loadPack(item.id)).catch(() => {});
  const head = node('header',null,'topic-head');
  const title = node('h2',item.title);
  title.lang = 'en';
  const photos = node('div',null,'photos');
  for (const photo of item.photos) {
    const img = node('img');
    img.src = photo.src;
    img.alt = photo.alt;
    photos.append(img);
  }
  head.append(title,photos);
  const summary = node('section',null,'panel');
  const summaryPairs = node('ol',null,'summary-pairs');
  for (const [en,zh] of item.summaryPairs) {
    const pair = node('li');
    const english = node('div',en);
    english.lang = 'en';
    pair.append(english,node('div',zh,'translation'));
    summaryPairs.append(pair);
  }
  const listen = node('button','播放摘要','action');
  listen.type = 'button';
  listen.setAttribute('aria-pressed','false');
  listen.onclick = () => play(item.id,item.summaryClip,listen);
  const repeat = node('button','循环本篇','action');
  repeat.type = 'button';
  repeat.setAttribute('aria-pressed','false');
  repeat.onclick = () => play(item.id,item.summaryClip,repeat,true);
  const discussion = node('a','讨论表达','action');
  discussion.href = 'oral-discussion.html#topic-'+item.id;
  const actions = node('div',null,'actions');
  actions.append(listen,repeat,discussion);
  summary.append(node('h3','中英概要'),summaryPairs,actions);
  const dialogue = node('section',null,'panel');
  dialogue.append(node('h3','中英转写与原声'),node('p','自动转写，个别用词请以原声为准。','note'));
  const lines = node('div',null,'lines');
  for (const line of item.lines) {
    const button = node('button',null,'line');
    button.type = 'button';
    button.setAttribute('aria-pressed','false');
    const spoken = node('span',line.text);
    spoken.lang = 'en';
    const copy = node('span');
    if (line.speaker) copy.append(node('span',line.speaker,'speaker'));
    copy.append(spoken,node('span',line.zh,'translation'));
    button.append(node('span',timestamp(line.t0),'time'),copy);
    button.onclick = () => play(item.id,line,button);
    lines.append(button);
  }
  dialogue.append(lines);
  topic.replaceChildren(head,summary,dialogue);
}
for (const item of topics) {
  const button = node('button','Topic '+item.id);
  button.type = 'button';
  button.onclick = () => show(item);
  nav.append(button);
}
loopAll.onclick = () => play(null,{src:'oral-summary-loop.mp3'},loopAll,true);
show(topics[0]);
