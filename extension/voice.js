// Voice is scoped to one open companion in the visible tab.
(() => {
  if (globalThis.YogiVoice) return;
  const wake = /^(?:헤이[ ,]+)?요\s*기(?:야[\s,，.!?…]*|(?=$|[\s,，.!?…])[\s,，.!?…]*)/iu;
  const errors = {
    'not-allowed': '마이크 권한이 필요해요. Chrome의 사이트 설정에서 확인한 뒤 ‘말로 부탁하기’를 다시 눌러 주세요.',
    'service-not-allowed': '이 환경에서는 Chrome 음성 인식을 사용할 수 없어요.',
    'audio-capture': '마이크를 찾지 못했어요. 입력 장치를 확인해 주세요.',
    network: '음성 인식 연결이 끊겼어요. 연결을 확인한 뒤 다시 켜 주세요.',
    'language-not-supported': '이 환경의 음성 인식기가 한국어를 지원하지 않아요.',
  };

  function session({ win, active, update, ask, onWake, maxLength }) {
    const Recognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    const synth = win.speechSynthesis;
    const canSpeak = !!(synth && win.SpeechSynthesisUtterance);
    let mic = false, sound = false, chosenSound = false, closed = false;
    let rec = null, collecting = false, words = '', timer, restart, shortEnds = 0;
    let speech = null, queue = [], outputTimer, rate = 1, replayOnce = false;
    const ready = () => !closed && active();
    const waiting = () => collecting ? '듣고 있어요. 질문을 말씀해 주세요.' : '“요기야”라고 불러 주세요.';
    function paint(note = '') { update({mic, sound, note, canSpeak}); }
    function clearQuestion() {
      clearTimeout(timer);
      collecting = false;
      words = '';
    }
    function stopRecognition() {
      clearTimeout(restart);
      const old = rec;
      rec = null;
      try { old?.abort(); } catch { /* Already ended. */ }
    }
    function cancelSpeech() {
      replayOnce = false;
      clearTimeout(outputTimer);
      queue = [];
      const owned = speech;
      speech = null;
      if (owned) synth.cancel();
    }
    function stop(note = '') {
      mic = false;
      clearQuestion();
      stopRecognition();
      cancelSpeech();
      if (!chosenSound) sound = false;
      paint(note);
    }
    function submitWords() {
      const text = words.trim();
      clearQuestion();
      if (!ready() || !mic) return;
      if (text) ask(text);
      paint(waiting());
    }
    function defer(callback, delay) {
      clearTimeout(timer);
      timer = setTimeout(callback, delay);
    }
    function collect(text) {
      const match = wake.exec(text);
      if (!collecting && !match) return;
      if (!collecting) onWake?.();
      if (match && !words) text = text.slice(match[0].length).trim();
      collecting = true;
      if (/^(?:취소|그만)[.!?]?$/u.test(text)) {
        clearQuestion();
        paint(waiting());
        return;
      }
      if (text) words = (words + ' ' + text).trim();
      if (words.length > maxLength) {
        clearQuestion();
        paint('질문이 너무 길어요. “요기야”라고 다시 부른 뒤 짧게 말씀해 주세요.');
        return;
      }
      paint(words ? '듣고 있어요 · ' + words : waiting());
      defer(submitWords, words ? 850 : 10000);
    }
    function listen() {
      if (!mic || !ready() || rec || speech) return;
      let next;
      try {
        next = new Recognition();
        rec = next;
        next.lang = 'ko-KR';
        next.continuous = true;
        next.interimResults = true;
        let consumed = 0;
        const since = Date.now();
        next.onstart = () => {
          if (rec !== next || !ready()) return;
          paint(waiting());
          if (collecting && !words) defer(submitWords, 10000);
        };
        next.onresult = event => {
          if (rec !== next || !ready() || !mic) return;
          shortEnds = 0;
          for (let i = Math.max(consumed, event.resultIndex); i < event.results.length; i++) {
            const part = event.results[i];
            if (!part.isFinal) {
              if (collecting) {
                // A pause or dropped interim must never submit an unfinished instruction.
                defer(() => { clearQuestion(); paint(waiting()); }, 10000);
                paint('듣고 있어요 · ' + [words, part[0].transcript].filter(Boolean).join(' '));
              }
              break;
            }
            consumed = i + 1;
            collect(part[0].transcript.trim());
          }
        };
        next.onerror = event => {
          if (rec !== next || event.error === 'no-speech') return;
          stop(errors[event.error] || '음성 인식이 중지됐어요. ‘말로 부탁하기’를 다시 눌러 주세요.');
        };
        next.onend = () => {
          if (rec !== next) return;
          rec = null;
          if (!mic || !ready()) return;
          if (Date.now() - since < 600) shortEnds++;
          else shortEnds = 0;
          if (shortEnds >= 3) { stop('마이크 연결이 끊겼어요. ‘말로 부탁하기’를 다시 눌러 주세요.'); return; }
          restart = setTimeout(listen, 300);
        };
        next.start();
      } catch { stop('마이크를 시작할 수 없어요. Chrome의 마이크 설정을 확인해 주세요.'); }
    }
    function playNext() {
      if (speech || !ready() || (!sound && !replayOnce) || !queue.length) return;
      stopRecognition();
      const text = queue.shift();
      const utterance = new win.SpeechSynthesisUtterance(text);
      utterance.lang = 'ko-KR';
      utterance.rate = rate;
      const korean = synth.getVoices().find(v => /^ko(?:-|$)/i.test(v.lang));
      if (korean) utterance.voice = korean;
      speech = utterance;
      function finish(failed = false) {
        if (speech !== utterance) return;
        clearTimeout(outputTimer);
        speech = null;
        replayOnce = false;
        if (failed) {
          sound = false;
          queue = [];
          paint('한국어 소리를 재생하지 못했어요. Chrome의 소리 설정과 한국어 음성을 확인해 주세요.');
        }
        if (queue.length) playNext();
        else listen();
      }
      utterance.onend = () => finish();
      utterance.onerror = () => finish(true);
      // Some speech engines lose their completion event when the output device changes.
      outputTimer = setTimeout(() => {
        if (speech !== utterance) return;
        finish(true);
        synth.cancel();
      }, Math.max(15000, text.length * 450));
      try { synth.speak(utterance); } catch { finish(true); }
    }
    function say(text) {
      if (!sound || !ready() || collecting || !text || !text.trim()) return;
      const line = text.trim();
      if (queue.at(-1) === line || (!queue.length && speech?.text === line)) return;
      queue.push(line);
      playNext();
    }
    function toggleMic(immediate = false) {
      if (mic) { stop(); return; }
      if (!ready()) return;
      if (!Recognition || !win.isSecureContext) {
        paint('음성 호출은 마이크를 지원하는 Chrome의 HTTPS 페이지에서 켤 수 있어요.');
        return;
      }
      mic = true;
      collecting = immediate;
      shortEnds = 0;
      if (!chosenSound) sound = canSpeak;
      paint('이 사이트의 마이크 권한을 확인하고 있어요. Chrome 음성 서비스가 음성을 처리할 수 있어요.');
      listen();
    }
    function toggleSound() {
      if (!canSpeak) { paint('이 환경에서는 한국어 읽어주기를 사용할 수 없어요.'); return; }
      chosenSound = true;
      sound = !sound;
      if (sound) say('소리로 듣기를 켰어요.');
      else { cancelSpeech(); listen(); }
      paint(mic ? waiting() : '');
    }
    function repeat(text) {
      if (!ready() || !text) return;
      if (!canSpeak) { paint('이 환경에서는 소리를 재생할 수 없어요.'); return; }
      clearQuestion();
      cancelSpeech();
      replayOnce = true;
      queue.push(text);
      playNext();
    }
    function waitForWake() {
      clearQuestion();
      if (mic) paint(waiting());
    }
    function question(text) {
      clearQuestion();
      cancelSpeech();
      say(text);
      if (!speech) listen();
    }
    function setRate(value) { rate = [0.8, 1, 1.15].includes(value) ? value : 1; }
    function close() {
      closed = true;
      stop();
    }
    return {toggleMic, toggleSound, say, repeat, setRate, waitForWake, question, stop, close};
  }

  function attach({root, on, ask, maxLength, fold, unfold}) {
    const mic = root.querySelector('.voiceMic');
    const label = root.querySelector('.micLabel');
    const speaker = root.querySelector('.voiceSound');
    const note = root.querySelector('.voiceNote');
    const foldButton = root.querySelector('.voiceFold');
    const doc = root.ownerDocument;
    const client = session({
      win: doc.defaultView, active: () => !doc.hidden && root.host.isConnected, ask, onWake:unfold, maxLength,
      update(state) {
        foldButton.hidden = !state.mic;
        mic.setAttribute('aria-pressed', String(state.mic));
        speaker.setAttribute('aria-pressed', String(state.sound));
        label.textContent = state.mic ? '마이크 끄기' : '말로 부탁하기';
        note.hidden = !state.mic && !state.note;
        note.textContent = state.note || (state.mic ? '“요기야”라고 불러 주세요.' : '마이크 꺼짐');
      },
    });
    on(mic, 'click', e => { if (e.isTrusted) client.toggleMic(true); });
    on(speaker, 'click', e => { if (e.isTrusted) client.toggleSound(); });
    on(foldButton, 'click', e => {
      if (e.isTrusted && !foldButton.hidden) { client.waitForWake(); fold(); }
    });
    on(doc, 'visibilitychange', () => { if (doc.hidden) client.stop(); });
    return client;
  }
  globalThis.YogiVoice = {attach, session};
})();
