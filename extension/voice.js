// Voice is scoped to one open companion in the visible tab.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiVoice) return;
  const wake = /^(?:(?:헤이|hey)[\s,]*)?(?:요\s*기|yogi)(?:\s*야[\s,，.!?…]*|(?=$|[\s,，.!?…])[\s,，.!?…]*)/iu;
  const wakePrefix = /^(?:(?:헤이|hey)[\s,]*)?요$/iu;
  const similarCall = /^(?:(?:헤이|hey)[\s,]*)?[여요]\s*[기키]\s*야[\s,，.!?…]*/iu;
  const uncertainCall = /^(?:(?:헤이|hey)[\s,]*)?(?:[여요]\s*[기키]|욕\s*이)\s*야(?=$|[\s,，.!?…])/iu;
  const finalPause = 1500;
  const listenTimeout = 12000;
  const startTimeout = 20000;
  const errors = {
    get 'not-allowed'() { return uiText`요기 음성 창에서 마이크 권한을 확인해 주세요. 이미 허용했다면 컴퓨터 설정에서 Chrome의 마이크 권한을 확인해 주세요.`; },
    get 'service-not-allowed'() { return uiText`이 환경에서는 Chrome 음성 인식을 사용할 수 없어요.`; },
    get 'audio-capture'() { return uiText`마이크를 찾지 못했어요. 입력 장치를 확인해 주세요.`; },
    get network() { return uiText`음성 인식 연결이 끊겼어요. 연결을 확인한 뒤 다시 켜 주세요.`; },
    get 'language-not-supported'() { return uiText`이 환경의 음성 인식기가 한국어를 지원하지 않아요.`; },
  };

  // Both command listening and dictation share one route to this visible document.
  // The worker owns capture. The page receives only the events for its current request.
  function sharedMicrophone({send, newId, url, visible}) {
    let current;
    function create() {
      const requestId = newId(), observedURL = url();
      const input = {
        requestId, observedURL,
        start() {
          current = input;
          return send('voiceCaptureStart', {requestId, observedURL, local:input.processLocally === true});
        },
        abort() {
          if (current === input) current = undefined;
          void send('voiceCaptureStop', {requestId}).catch(() => {});
        },
      };
      return input;
    }
    function receive(msg) {
      const input = current;
      if (!input || msg.requestId !== input.requestId) return false;
      if (!visible() || input.observedURL !== url()) {
        input.oninactive();
        return false;
      }
      switch (msg.event) {
        case 'listening': break; // Acknowledge only a still-mounted, visible owner.
        case 'start': input.onstart(); break;
        case 'speechstart': input.onspeechstart(); break;
        case 'end': current = undefined; input.onend(); break;
        case 'error':
          // The recorder releases its stream after every error, including silence.
          current = undefined;
          if (msg.error === 'no-speech') input.onend();
          else if (msg.error === 'aborted') input.oninactive();
          else input.onerror({error:msg.error});
          break;
        case 'result': {
          const index = msg.resultIndex;
          if (!Number.isSafeInteger(index) || index < 0 || !Array.isArray(msg.results)) return false;
          const results = [];
          for (const [offset, row] of msg.results.entries()) {
            if (!row || !Array.isArray(row.alternatives) || !row.alternatives.every(text => typeof text === 'string')) return false;
            results[index + offset] = Object.assign(row.alternatives.map(transcript => ({transcript})), {isFinal:row.final === true});
          }
          input.onresult({resultIndex:index, results});
          break;
        }
        default: return false;
      }
      return true;
    }
    return {create, receive};
  }

  function session({ win, active, update, ask, onWake, maxLength, literal = false, microphone, openVoicePage }) {
    const Recognition = microphone ? null : win.SpeechRecognition || win.webkitSpeechRecognition;
    const synth = win.speechSynthesis;
    const narration = globalThis.YogiNarration;
    const canSpeak = !!(narration && synth && win.SpeechSynthesisUtterance);
    let mic = false, sound = false, chosenSound = false, closed = false;
    let rec = null, collecting = false, direct = false, words = '', timer, restart, startTimer, shortEnds = 0, networkRetries = 0;
    let capture = null, localRecognition = false, useLocal = false, fallbackAvailable = false;
    let prefix = '', prefixAt = 0, bareWake = false, previewingWake = false;
    let confirmingWake = false, mayOpenVoicePage = false;
    let speech = null, queue = [], rate = 1, voiceURI = '', replayOnce = false;
    const ready = () => !closed && active();
    function waiting() {
      if (literal) return uiText`받아쓰고 있어요. 입력할 내용을 말씀해 주세요.`;
      if (confirmingWake) return uiText`요기를 부르셨나요? 맞으면 “네”라고 말씀해 주세요.`;
      return collecting ? uiText`듣고 있어요. 질문을 말씀해 주세요.` : uiText`“요기야”라고 불러 주세요.`;
    }
    function paint(note = '', fallback = false) {
      fallbackAvailable = fallback;
      update({mic, sound, note, canSpeak, fallbackAvailable});
    }
    function clearQuestion() {
      clearTimeout(timer);
      timer = undefined;
      collecting = false;
      direct = false;
      words = '';
      bareWake = previewingWake = false;
      confirmingWake = false;
      prefix = '';
    }
    function releaseTracks(stream) {
      stream?.getTracks().forEach(track => track.stop());
    }
    function releaseCapture() {
      releaseTracks(capture);
      capture = null;
    }
    function stopRecognition() {
      clearTimeout(restart);
      clearTimeout(startTimer);
      const old = rec;
      rec = null;
      try { old?.abort(); } catch { /* Already ended. */ }
      releaseCapture();
    }
    function cancelSpeech() {
      replayOnce = false;
      queue = [];
      const owned = speech;
      speech = null;
      owned?.cancel?.();
    }
    function stop(note = '', fallback = false) {
      mic = false;
      clearQuestion();
      stopRecognition();
      cancelSpeech();
      if (!chosenSound) sound = false;
      paint(note, fallback);
    }
    function submitWords() {
      const text = words.trim();
      clearQuestion();
      if (!ready() || !mic) return;
      if (literal) {
        stop();
        if (text) ask(text);
        return;
      }
      if (text) ask(text);
      if (mic && ready() && !speech) paint(waiting());
    }
    function defer(callback, delay) {
      clearTimeout(timer);
      timer = setTimeout(() => { timer = undefined; callback(); }, delay);
    }
    function endSilence() {
      if (direct) { stop(uiText`말소리를 듣지 못했어요. 입력 마이크를 확인한 뒤 다시 말씀해 주세요.`, true); return; }
      clearQuestion();
      paint(waiting());
    }
    function resultText(part) {
      const primary=part[0]?.transcript?.trim() || '';
      if (!primary || words || literal) return primary;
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
      if (literal) {
        words = [words,text].filter(Boolean).join(' ');
        if (words.length > maxLength) { stop(uiText`받아쓸 내용이 너무 길어요. 나누어 말씀해 주세요.`); return; }
        paint(words ? uiText`받아쓰는 중 · ${words}` : waiting());
        if (words) defer(submitWords,finalPause);
        return;
      }
      if (!words && wakePrefix.test(text)) {
        prefix=text;
        prefixAt=Date.now();
        return;
      }
      prefix='';
      // Pressing the mic already authorizes this utterance. An imperfect wake
      // prefix must not discard the instruction that follows it.
      const uncertain = !words && uncertainCall.exec(text);
      const match = wake.exec(text) || (direct && uncertain);
      if (!match && uncertain) {
        const first = !confirmingWake;
        clearQuestion();
        confirmingWake = true;
        if (first) onWake?.();
        paint(waiting());
        defer(() => { clearQuestion(); paint(waiting()); }, 6000);
        return;
      }
      if (confirmingWake && !match) {
        if (/^(네|예|yes|yeah)[\s.!?]*$/iu.test(text)) {
          confirmingWake = false;
          collecting = true;
          defer(endSilence, listenTimeout);
        } else if (/^(아니|아니요|취소|no|nope|cancel)[\s.!?]*$/iu.test(text)) clearQuestion();
        paint(waiting());
        return;
      }
      confirmingWake = false;
      if (!collecting && !match) {
        previewingWake=false;
        paint(waiting());
        return;
      }
      if (!collecting && !previewingWake) onWake?.();
      previewingWake=false;
      if (match && !words) {
        text=text.slice(match[0].length).replace(/^[\s,，.!?…]+/u,'').trim();
        bareWake=!text && !match[0].includes('야');
      } else if (bareWake) {
        text=text.replace(/^야(?=$|[\s,，.!?…])[\s,，.!?…]*/u,'');
        bareWake=false;
      }
      collecting = true;
      if (/^(?:취소|그만|cancel|stop|never\s?mind)[.!?]?$/iu.test(text)) {
        clearQuestion();
        paint(waiting());
        return;
      }
      if (text) words = (words + ' ' + text).trim();
      if (words.length > maxLength) {
        clearQuestion();
        paint(uiText`질문이 너무 길어요. “요기야”라고 다시 부른 뒤 짧게 말씀해 주세요.`);
        return;
      }
      paint(words ? uiText`듣고 있어요 · ${words}` : waiting());
      if (words) defer(submitWords, finalPause);
      else defer(endSilence, listenTimeout);
    }
    function switchToVoicePage(resumeWake) {
      const handoff = mayOpenVoicePage && openVoicePage;
      stop(handoff ? '' : uiText`마이크 버튼을 다시 눌러 요기 음성 입력을 시작해 주세요.`);
      if (handoff) openVoicePage(resumeWake);
    }
    function watchStart(next) {
      startTimer = setTimeout(() => {
        if (rec === next && ready()) stop(uiText`Chrome이 듣기를 시작하지 못했어요. 마이크 권한과 입력 장치를 확인해 주세요.`, true);
      }, startTimeout);
    }
    async function startWithMicrophone(next) {
      if (microphone) {
        watchStart(next);
        const reply = await next.start();
        if (rec !== next || !mic || !ready()) return;
        if (reply?.started) return;
        if (reply?.permissionRequired || reply?.useVoicePage) {
          switchToVoicePage(reply.permissionRequired === true);
          return;
        }
        throw Error(uiText`마이크를 시작할 수 없어요.`);
      }
      const policy = win.document?.permissionsPolicy || win.document?.featurePolicy;
      if (policy?.allowsFeature('microphone') === false) {
        stop(uiText`이 페이지는 마이크 사용을 제한하고 있어요.`, true);
        return;
      }
      const devices = win.navigator?.mediaDevices;
      if (!devices?.getUserMedia) { watchStart(next); next.start(); return; }
      const stream = await devices.getUserMedia({audio:true});
      if (rec !== next || !mic || !ready() || speech) { releaseTracks(stream); return; }
      capture = stream;
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState !== 'live') {
        stop(errors['audio-capture'], true);
        return;
      }
      track.onended = () => {
        if (rec === next) stop(uiText`마이크 연결이 끊겼어요. 입력 장치를 확인해 주세요.`, true);
      };
      // A person can take as long as needed to respond to the extension's permission prompt.
      watchStart(next);
      try { next.start(track); }
      catch (error) {
        if (error.name !== 'TypeError') throw error;
        // Older engines may only support start() with their own microphone capture.
        releaseCapture();
        next.start();
      }
    }
    function captureFailed(next, error) {
      if (rec !== next) return;
      let note = uiText`마이크를 시작할 수 없어요. Chrome의 마이크 설정을 확인해 주세요.`;
      if (['NotAllowedError','SecurityError'].includes(error?.name)) note = errors['not-allowed'];
      if (['NotFoundError','OverconstrainedError'].includes(error?.name)) note = errors['audio-capture'];
      if (error?.name === 'NotReadableError') note = uiText`입력 장치를 열지 못했어요. Chrome과 컴퓨터의 마이크 설정을 확인해 주세요.`;
      stop(note, true);
    }
    function listen() {
      if (!mic || !ready() || rec || speech) return;
      let next;
      try {
        next = microphone ? microphone.create() : new Recognition();
        rec = next;
        next.lang = globalThis.YogiI18n?.locale() || 'ko-KR';
        if (useLocal || (microphone && networkRetries > 0)) next.processLocally = true;
        next.continuous = true;
        next.interimResults = true;
        next.maxAlternatives = 4;
        let consumed = 0;
        const since = Date.now();
        next.oninactive = () => { if (rec === next) stop(); };
        next.onstart = () => {
          if (rec !== next || !ready()) return;
          mayOpenVoicePage = false;
          clearTimeout(startTimer);
          paint(words ? uiText`듣고 있어요 · ${words}` : waiting());
          // Silence may end and restart several recognition sessions during one question.
          if (collecting && !words && timer === undefined) defer(endSilence, listenTimeout);
        };
        function awaitFinal() {
          defer(() => {
            const note = uiText`말소리를 들었지만 질문을 끝까지 인식하지 못했어요. 다시 말씀해 주세요.`;
            if (direct) stop(note, true);
            else { clearQuestion(); paint(note, true); }
          },listenTimeout);
        }
        next.onspeechstart = () => {
          if (rec===next && ready() && collecting) awaitFinal();
        };
        next.onresult = event => {
          if (rec !== next || !ready() || !mic) return;
          clearTimeout(startTimer);
          shortEnds = 0;
          networkRetries = 0;
          for (let i = Math.max(consumed, event.resultIndex); i < event.results.length; i++) {
            const part = event.results[i];
            const text = resultText(part);
            if (!part.isFinal) {
              if (collecting) {
                // A pause or dropped interim must never submit an unfinished instruction.
                awaitFinal();
                paint(uiText`듣고 있어요 · ${[words,text].filter(Boolean).join(' ')}`);
              } else if (wake.test(text)) {
                if (!previewingWake) onWake?.();
                previewingWake=true;
                paint(uiText`듣고 있어요. 질문을 말씀해 주세요.`);
              }
              break;
            }
            consumed = i + 1;
            collect(text);
          }
        };
        next.onerror = event => {
          if (rec !== next || event.error === 'no-speech') return;
          if (microphone && mayOpenVoicePage && ready() && ['not-allowed','service-not-allowed'].includes(event.error)) {
            switchToVoicePage(false);
            return;
          }
          if (event.error==='network' && networkRetries<2 && ready()) {
            stopRecognition();
            networkRetries++;
            useLocal = localRecognition;
            paint(useLocal ? uiText`기기의 한국어 음성 인식으로 다시 듣고 있어요.` : uiText`음성 인식 연결을 다시 시도하고 있어요.`);
            restart=setTimeout(listen,networkRetries*650);
            return;
          }
          stop(errors[event.error] || uiText`음성 인식이 중지됐어요. ‘말로 부탁하기’를 다시 눌러 주세요.`, true);
        };
        next.onend = () => {
          if (rec !== next) return;
          clearTimeout(startTimer);
          rec = null;
          releaseCapture();
          if (!mic || !ready()) return;
          if (Date.now() - since < 600) shortEnds++;
          else shortEnds = 0;
          if (shortEnds >= 3) { stop(uiText`마이크 연결이 끊겼어요. ‘말로 부탁하기’를 다시 눌러 주세요.`, true); return; }
          restart = setTimeout(listen, 300);
        };
        void startWithMicrophone(next).catch(error => captureFailed(next,error));
      } catch { stop(uiText`마이크를 시작할 수 없어요. Chrome의 마이크 설정을 확인해 주세요.`, true); }
    }
    function playNext() {
      if (speech || !ready() || (!sound && !replayOnce) || !queue.length) return;
      stopRecognition();
      const text = queue.shift();
      const entry = {text};
      speech = entry;
      if (mic) paint(uiText`소리로 읽고 있어요. 다 읽으면 다시 들을게요.`);
      function finish(error) {
        if (speech !== entry) return;
        speech = null;
        replayOnce = false;
        if (error) {
          // Keep the user's read-aloud setting if a voice is installed or restored later.
          queue = [];
          let note = uiText`한국어 소리를 재생하지 못했어요. Chrome의 소리 설정과 한국어 음성을 확인해 주세요.`;
          if (error === 'voice-unavailable') note = uiText`기기의 음성 설정에서 한국어 읽기 음성을 추가한 뒤 다시 들어 주세요.`;
          if (error === 'voice-selection-required') note = uiText`요기 설정의 안내 목소리에서 사용할 한국어 음성을 선택해 주세요.`;
          paint(note);
        }
        if (queue.length) playNext();
        else listen();
      }
      entry.cancel = narration.speak(win, {text, voiceURI, rate, onend:() => finish(), onerror:finish}).cancel;
    }
    function say(text) {
      if (!sound || !ready() || collecting || !text || !text.trim()) return;
      const line = text.trim();
      if (queue.at(-1) === line || (!queue.length && speech?.text === line)) return;
      queue.push(line);
      playNext();
    }
    function startListening(immediate, resumeWake) {
      if (mic) return;
      if (!ready()) return;
      if (!microphone && (!Recognition || !win.isSecureContext)) {
        paint(uiText`이 페이지에서 음성 인식을 시작할 수 없어요.`, true);
        return;
      }
      if (!resumeWake) cancelSpeech();
      mayOpenVoicePage = !resumeWake;
      mic = true;
      collecting = immediate || literal;
      direct = collecting;
      useLocal = false;
      shortEnds = 0;
      networkRetries = 0;
      if (!chosenSound) sound = canSpeak;
      paint(uiText`요기 마이크를 준비하고 있어요. Chrome 음성 서비스가 음성을 처리할 수 있어요.`);
      listen();
      // The first start stays inside the button gesture. Only use an already installed pack on a network error.
      if (typeof Recognition?.available === 'function' && 'processLocally' in Recognition.prototype) {
        void (async () => {
          try { localRecognition = await Recognition.available({langs:[globalThis.YogiI18n?.locale() || 'ko-KR'],processLocally:true}) === 'available'; }
          catch { localRecognition = false; }
        })();
      }
    }
    function toggleMic(immediate = false) {
      if (mic) stop();
      else startListening(immediate, false);
    }
    function resumeWake() { startListening(false, true); }
    function setSound(enabled) {
      chosenSound = true;
      const next = enabled === true && canSpeak;
      if (next === sound) return;
      sound = next;
      if (!sound) { cancelSpeech(); listen(); }
      if (!fallbackAvailable) paint(mic ? waiting() : '');
    }
    function toggleSound() {
      if (!canSpeak) { paint(uiText`이 환경에서는 한국어 읽어주기를 사용할 수 없어요.`); return; }
      chosenSound = true;
      sound = !sound;
      if (sound) say(uiText`소리로 듣기를 켰어요.`);
      else { cancelSpeech(); listen(); }
      paint(mic ? waiting() : '');
    }
    function repeat(text) {
      if (!ready() || !text) return;
      if (!canSpeak) { paint(uiText`이 환경에서는 소리를 재생할 수 없어요.`); return; }
      clearQuestion();
      cancelSpeech();
      replayOnce = true;
      queue.push(text);
      playNext();
    }
    function waitForWake() {
      mayOpenVoicePage = false;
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
    function setVoice(value) { voiceURI = typeof value === 'string' ? value : ''; }
    function close() {
      closed = true;
      stop();
    }
    return {toggleMic, resumeWake, toggleSound, setSound, say, repeat, setRate, setVoice, waitForWake, question, stop, close};
  }

  function attach({root, on, ask, maxLength, fold, unfold, fallback, onMicChange, microphone, openVoicePage, beforeMic}) {
    const mic = root.querySelector('.voiceMic');
    const label = root.querySelector('.micLabel');
    const note = root.querySelector('.voiceNote');
    const foldButton = root.querySelector('.voiceFold');
    const fallbackButton = root.querySelector('.voicePageFallback');
    const logo = root.querySelector('.yogi-logo');
    const doc = root.ownerDocument;
    let lastMic = false, painted = false;
    // These labels follow the microphone, so a language change has to write them again.
    function refresh() {
      if (!painted) return;
      logo?.setAttribute('aria-label',lastMic ? uiText`요기 펼치기 · 음성 호출 켜짐` : uiText`요기 펼치기`);
      label.textContent = lastMic ? uiText`마이크 끄기` : uiText`말로 부탁하기`;
    }
    const client = session({
      win: doc.defaultView, active: () => !doc.hidden && root.host.isConnected, ask, onWake:unfold, maxLength, microphone, openVoicePage,
      update(state) {
        foldButton.hidden = !state.mic;
        if (fallbackButton) fallbackButton.hidden = !state.fallbackAvailable || !fallback;
        if (lastMic !== state.mic) {
          lastMic = state.mic;
          onMicChange?.(state.mic);
        }
        if (state.fallbackAvailable && !state.mic) unfold?.();
        mic.setAttribute('aria-pressed', String(state.mic));
        logo?.toggleAttribute('data-mic',state.mic);
        painted = true;
        refresh();
        note.hidden = !state.mic && !state.note;
        note.textContent = state.note || (state.mic ? uiText`“요기야”라고 불러 주세요.` : uiText`마이크 꺼짐`);
      },
    });
    on(mic, 'click', e => {
      if (!e.isTrusted) return;
      beforeMic?.();
      client.toggleMic(true);
    });
    if (fallbackButton && fallback) on(fallbackButton, 'click', e => {
      if (e.isTrusted && !fallbackButton.hidden) { client.stop(); fallback(); }
    });
    on(foldButton, 'click', e => {
      if (e.isTrusted && !foldButton.hidden) { client.waitForWake(); fold(); }
    });
    on(doc, 'visibilitychange', () => { if (doc.hidden) client.stop(); });
    return {...client, refresh};
  }
  globalThis.YogiVoice = {attach, session, sharedMicrophone};
})();
