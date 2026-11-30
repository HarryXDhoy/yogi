// Chrome supplies the list asynchronously. Voice identities and availability are
// specific to the device. Keep the user's voiceURI intact across catalog changes.
(() => {
  if (globalThis.YogiNarration) return;
  const characterName = /^(?:Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley|에디|플로|할머니|할아버지|리드|로코|샌디|셸리)(?:$|\s*\()/i;

  function character(voice) {
    return /\.eloquence\./i.test(voice.voiceURI) || characterName.test(voice.name);
  }
  function rank(voice) {
    const description = voice.name + ' ' + voice.voiceURI;
    let score = voice.localService ? 100 : 0;
    if (character(voice)) score -= 200;
    if (/premium|프리미엄/i.test(description)) score += 30;
    else if (/enhanced|neural|natural|고품질|향상|개선|자연스러운/i.test(description)) score += 20;
    if (voice.default) score += 5;
    return score;
  }
  function voices(synth) {
    const all = synth?.getVoices() || [];
    const language = globalThis.YogiI18n?.language || 'ko';
    const ranked = all.filter(voice => voice.lang.toLowerCase().split(/[-_]/)[0] === language && voice.voiceURI)
      .sort((a,b) => rank(b) - rank(a) || a.name.localeCompare(b.name,language) || a.voiceURI.localeCompare(b.voiceURI));
    // Some engines expose multiple entries with the same selectable identity.
    const seen = new Set();
    return ranked.filter(voice => {
      if (seen.has(voice.voiceURI)) return false;
      seen.add(voice.voiceURI);
      return true;
    });
  }
  function select(list, voiceURI = '') {
    const explicit = voiceURI && list.find(voice => voice.voiceURI === voiceURI);
    return explicit || list.find(voice => voice.localService && !character(voice)) || null;
  }

  function speak(win, {text, voiceURI = '', rate = 1, onstart, onend, onerror}) {
    const synth = win.speechSynthesis;
    let waiting, watchdog, utterance, finished = false;
    function stopWaiting() {
      clearTimeout(waiting);
      synth?.removeEventListener?.('voiceschanged', catalogChanged);
    }
    function finish(error) {
      if (finished) return;
      finished = true;
      stopWaiting();
      clearTimeout(watchdog);
      if (error) onerror?.(error);
      else onend?.();
    }
    function cancel() {
      if (finished) return;
      finished = true;
      stopWaiting();
      clearTimeout(watchdog);
      if (utterance) {
        try { synth.cancel(); } catch { /* The output device may have disconnected. */ }
      }
    }
    function begin(allowFallback) {
      if (finished || utterance) return;
      try {
        const list = voices(synth);
        const voice = select(list, voiceURI);
        // A selected voice can arrive after the first voiceschanged event.
        if (!allowFallback && (!voice || (voiceURI && voice.voiceURI !== voiceURI))) return;
        if (!voice) {
          finish(list.length ? 'voice-selection-required' : 'voice-unavailable');
          return;
        }
        stopWaiting();
        utterance = new win.SpeechSynthesisUtterance(text);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.rate = rate;
        utterance.onstart = () => { if (!finished) onstart?.(); };
        utterance.onend = () => finish();
        utterance.onerror = event => finish(event.error || 'synthesis-failed');
        // Some engines lose their completion event if the output device changes.
        watchdog = setTimeout(() => {
          cancel();
          onerror?.('synthesis-failed');
        }, Math.max(15000, text.length * 450 / rate));
        synth.speak(utterance);
      } catch {
        // Callers can install the returned cancellation handle before errors fire.
        Promise.resolve().then(() => finish('synthesis-failed'));
      }
    }
    function catalogChanged() { begin(false); }
    synth?.addEventListener?.('voiceschanged', catalogChanged);
    waiting = setTimeout(() => begin(true), 1800);
    begin(false);
    return {cancel};
  }

  globalThis.YogiNarration = Object.freeze({voices,select,speak});
})();
