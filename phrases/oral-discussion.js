const audio = new Audio();
const status = document.querySelector('#status');
let active = null;
let clipUrl = null;
let pack = null;
let request = 0;

function stop() {
  request++;
  audio.pause();
  if (active) active.setAttribute('aria-pressed','false');
  active = null;
  if (clipUrl) {
    URL.revokeObjectURL(clipUrl);
    clipUrl = null;
  }
}

function loadPack() {
  if (!pack) {
    pack = fetch('oral-expressions.bin').then(response => {
      if (!response.ok) throw new Error('Audio unavailable');
      return response.arrayBuffer();
    }).then(bytes => {
      pack = bytes;
      return bytes;
    }).catch(error => {
      pack = null;
      throw error;
    });
  }
  return pack;
}

document.querySelectorAll('.expression').forEach(button => {
  button.addEventListener('click',async () => {
    const same = active === button;
    stop();
    status.textContent = '';
    if (same) return;
    const current = request;
    active = button;
    button.setAttribute('aria-pressed','true');
    try {
      const result = loadPack();
      const bytes = result instanceof ArrayBuffer ? result : await result;
      if (current !== request) return;
      const offset = Number(button.dataset.offset);
      const length = Number(button.dataset.length);
      const clip = bytes.slice(offset,offset+length);
      clipUrl = URL.createObjectURL(new Blob([clip],{type:'audio/mpeg'}));
      audio.src = clipUrl;
      await audio.play();
    } catch {
      if (current !== request) return;
      stop();
      status.textContent = '音频暂时无法播放，请再点一次。';
    }
  });
});
audio.addEventListener('ended',stop);
Promise.resolve(loadPack()).catch(() => {});
