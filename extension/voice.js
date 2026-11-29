// Voice is scoped to one open companion in the visible tab.
(() => {
  if (globalThis.YogiVoice) return;
  const wake = /^(?:(?:헤이|hey)[\s,]*)?(?:요\s*기|yogi)(?:\s*야[\s,，.!?…]*|(?=$|[\s,，.!?…])[\s,，.!?…]*)/iu;
  const wakePrefix = /^(?:(?:헤이|hey)[\s,]*)?요$/iu;
  const similarCall = /^(?:(?:헤이|hey)[\s,]*)?[여요]\s*[기키]\s*야[\s,，.!?…]*/iu;
  const finalPause = 1500;
  const listenTimeout = 12000;
  const errors = {
    'not-allowed': 'Chrome 주소창 왼쪽의 사이트 설정에서 마이크를 허용한 뒤 마이크 버튼을 다시 눌러 주세요. 이미 허용했다면 컴퓨터의 마이크 권한도 확인해 주세요.',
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
    let rec = null, collecting = false, words = '', timer, restart, shortEnds = 0, networkRetries = 0;
    let prefix = '', prefixAt = 0, bareWake = false, previewingWake = false;
    let speech = null, queue = [], outputTimer, rate = 1, replayOnce = false;
    const ready = () => !closed && active();
    const waiting = () => collecting ? '듣고 있어요. 질문을 말씀해 주세요.' : '“요기야”라고 불러 주세요.';
    function paint(note = '') { update({mic, sound, note, canSpeak}); }
    function clearQuestion() {
      clearTimeout(timer);
      collecting = false;
      words = '';
      bareWake = previewingWake = false;
      prefix = '';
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
      if (!speech) paint(waiting());
    }
    function defer(callback, delay) {
      clearTimeout(timer);
      timer = setTimeout(callback, delay);
    }
    function resultText(part) {
      const primary=part[0]?.transcript?.trim() || '';
      if (!primary || words) return primary;
      const carry = prefix && Date.now()-prefixAt < 1800 ? prefix : '';
      const text = carry && wake.test(carry+primary) ? carry+primary : primary;
      const heard=similarCall.exec(text);
      if (wake.test(text) || !heard) return text;
      // Chrome may rank “여기야” first. Use a wake-word alternative only when
      // the primary also sounds like the name, and never rewrite a dictated goal.
      for (let i=1;i<part.length;i++) {
        const alternative=part[i].transcript.trim();
        if (wake.exec(alternative)?.[0].includes('야')) return '요기야 '+text.slice(heard[0].length);
      }
      return text;
    }
    function collect(text) {
      if (!words && wakePrefix.test(text)) {
        prefix=text;
        prefixAt=Date.now();
        return;
      }
      prefix='';
      const match = wake.exec(text);
      if (!collecting && !match) { previewingWake=false; paint(waiting()); return; }
      if (!collecting && !previewingWake) onWake?.();
      previewingWake=false;
      if (match && !words) {
        text=text.slice(match[0].length).trim();
        bareWake=!text && !match[0].includes('야');
      } else if (bareWake) {
        text=text.replace(/^야(?=$|[\s,，.!?…])[\s,，.!?…]*/u,'');
        bareWake=false;
      }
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
      defer(submitWords, words ? finalPause : listenTimeout);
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
        next.maxAlternatives = 4;
        let consumed = 0;
        const since = Date.now();
        next.onstart = () => {
          if (rec !== next || !ready()) return;
          paint(waiting());
          if (collecting && !words) defer(submitWords, listenTimeout);
        };
        function awaitFinal() {
          defer(() => { clearQuestion(); paint('질문을 끝까지 듣지 못했어요. “요기야”라고 부르고 다시 말해 주세요.'); },listenTimeout);
        }
        next.onspeechstart = () => {
          if (rec===next && ready() && collecting) awaitFinal();
        };
        next.onresult = event => {
          if (rec !== next || !ready() || !mic) return;
          shortEnds = 0;
          networkRetries = 0;
          for (let i = Math.max(consumed, event.resultIndex); i < event.results.length; i++) {
            const part = event.results[i];
            const text = resultText(part);
            if (!part.isFinal) {
              if (collecting) {
                // A pause or dropped interim must never submit an unfinished instruction.
                awaitFinal();
                paint('듣고 있어요 · ' + [words,text].filter(Boolean).join(' '));
              } else if (wake.test(text)) {
                if (!previewingWake) onWake?.();
                previewingWake=true;
                paint('듣고 있어요. 질문을 말씀해 주세요.');
              }
              break;
            }
            consumed = i + 1;
            collect(text);
          }
        };
        next.onerror = event => {
          if (rec !== next || event.error === 'no-speech') return;
          if (event.error==='network' && networkRetries<2 && ready()) {
            stopRecognition();
            networkRetries++;
            paint('음성 인식 연결을 다시 시도하고 있어요.');
            restart=setTimeout(listen,networkRetries*650);
            return;
          }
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
      if (mic) paint('소리로 읽고 있어요. 다 읽으면 다시 들을게요.');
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
      networkRetries = 0;
      if (!chosenSound) sound = canSpeak;
      paint('이 사이트의 마이크 권한을 확인하고 있어요. Chrome 음성 서비스가 음성을 처리할 수 있어요.');
      listen();
    }
    function setSound(enabled) {
      chosenSound = true;
      const next = enabled === true && canSpeak;
      if (next === sound) return;
      sound = next;
      if (!sound) { cancelSpeech(); listen(); }
      paint(mic ? waiting() : '');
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
    return {toggleMic, toggleSound, setSound, say, repeat, setRate, waitForWake, question, stop, close};
  }

  function attach({root, on, ask, maxLength, fold, unfold}) {
    const mic = root.querySelector('.voiceMic');
    const label = root.querySelector('.micLabel');
    const note = root.querySelector('.voiceNote');
    const foldButton = root.querySelector('.voiceFold');
    const logo = root.querySelector('.yogi-logo');
    const doc = root.ownerDocument;
    const client = session({
      win: doc.defaultView, active: () => !doc.hidden && root.host.isConnected, ask, onWake:unfold, maxLength,
      update(state) {
        foldButton.hidden = !state.mic;
        mic.setAttribute('aria-pressed', String(state.mic));
        if (logo) {
          logo.toggleAttribute('data-mic',state.mic);
          logo.setAttribute('aria-label',state.mic ? '요기 펼치기 · 음성 호출 켜짐' : '요기 펼치기');
        }
        label.textContent = state.mic ? '마이크 끄기' : '말로 부탁하기';
        note.hidden = !state.mic && !state.note;
        note.textContent = state.note || (state.mic ? '“요기야”라고 불러 주세요.' : '마이크 꺼짐');
      },
    });
    on(mic, 'click', e => { if (e.isTrusted) client.toggleMic(true); });
    on(foldButton, 'click', e => {
      if (e.isTrusted && !foldButton.hidden) { client.waitForWake(); fold(); }
    });
    on(doc, 'visibilitychange', () => { if (doc.hidden) client.stop(); });
    return client;
  }
  globalThis.YogiVoice = {attach, session};
})();
