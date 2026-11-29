(() => {
  const mic = document.getElementById('mic');
  const status = document.getElementById('status');
  let sending = false;
  async function send(type, fields) {
    const reply = await chrome.runtime.sendMessage({type, ...fields});
    if (!reply?.ok) throw Error(reply?.message || '원래 탭과 다시 연결하려면 그 탭에서 마이크를 눌러 주세요.');
    return reply.value;
  }
  function close() { window.close(); }
  document.getElementById('close').addEventListener('click', close);
  window.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  let input;
  function recognition(dictating) {
    return YogiVoice.session({
      win:window, active:() => !document.hidden && !sending, literal:dictating, maxLength:dictating ? 6000 : 1000,
      update({mic:listening, note}) {
        if (sending) return;
        mic.textContent = listening ? '마이크 끄기' : '마이크 켜기';
        mic.setAttribute('aria-pressed', String(listening));
        status.textContent = note || '';
      },
      async ask(text) {
        if (sending || document.hidden) return;
        sending = true;
        mic.disabled = true;
        input.close();
        const transcript = document.getElementById('transcript');
        transcript.hidden = false;
        transcript.textContent = text;
        status.textContent = '원래 탭으로 돌아가고 있어요.';
        try {
          await send('voicePageSubmit', {text});
          close();
        } catch (error) {
          status.textContent = error.message;
        }
      }
    });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) input?.stop(); });
  window.addEventListener('pagehide', () => input?.close());
  mic.addEventListener('click', event => { if (event.isTrusted && !mic.disabled) input?.toggleMic(true); });
  send('voicePageReady').then(({site,mode}) => {
    const dictating=mode==='dictation';
    input=recognition(dictating);
    document.getElementById('heading').textContent=dictating ? '입력칸에 받아쓰기' : '말로 부탁하기';
    document.getElementById('destination').textContent = dictating ? '마이크를 켜고 입력할 문장을 말하면 '+site+'에서 선택한 입력칸에 적어요.' :
      '마이크를 켜고 할 일을 말씀해 주세요. 듣기가 끝나면 ' + site + ' 탭으로 돌아가요.';
    mic.disabled = false;
    status.textContent = '';
  }).catch(error => { status.textContent = error.message; });
})();
