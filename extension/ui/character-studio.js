// ChatGPT Dots-Style Character Studio & Pro/Max ChatGPT Pets Upload Controller (v2.2).
// Mountable inside Settings (#character-studio) with live animated preview (idle / working / done).

(function initYogiCharacterStudio(global) {
  const ACC_CATALOG = Object.freeze([
    { id: 'none', proOnly: false, key: 'accNone', ko: '없음', en: 'None' },
    { id: 'glasses', proOnly: false, key: 'accGlasses', ko: '안경', en: 'Glasses' },
    { id: 'sprout', proOnly: false, key: 'accSprout', ko: '새싹', en: 'Sprout' },
    { id: 'ribbon', proOnly: false, key: 'accRibbon', ko: '리본', en: 'Ribbon' },
    { id: 'cap', proOnly: true, key: 'accCap', ko: '모자', en: 'Cap' },
    { id: 'sparkles', proOnly: true, key: 'accSparkles', ko: '반짝이', en: 'Sparkles' },
    { id: 'halo', proOnly: true, key: 'accHalo', ko: '링', en: 'Halo' },
    { id: 'crown', proOnly: true, key: 'accCrown', ko: '왕관', en: 'Crown' },
    { id: 'headphones', proOnly: true, key: 'accHeadphones', ko: '헤드폰', en: 'Headphones' },
    { id: 'sunglasses', proOnly: true, key: 'accSunglasses', ko: '선글라스', en: 'Sunglasses' },
    { id: 'beret', proOnly: true, key: 'accBeret', ko: '베레모', en: 'Beret' },
    { id: 'flower', proOnly: true, key: 'accFlower', ko: '꽃', en: 'Flower' },
    { id: 'wizard', proOnly: true, key: 'accWizard', ko: '마법 모자', en: 'Wizard Hat' },
  ]);

  function mountCharacterStudio(containerEl, {
    locale = 'ko',
    isProOrMax = false,
    i18n = global.YogiI18n,
    onSaved = null,
    onColorPreview = null,
    onRequestUpgrade = null,
  } = {}) {
    if (!containerEl || !global.YogiPetRenderer) return null;
    const R = global.YogiPetRenderer;
    const Loader = global.YogiPetLoader;

    let currentLocale = locale;
    let paid = Boolean(isProOrMax);
    let previewState = 'idle';
    let character = { ...R.DEFAULT_CHARACTER };
    let storedPets = [];
    let activePet = null;
    let avatarCtrl = null;
    let uploadError = '';

    const t = (key, fallbackOrVars = null, maybeVars = null) => {
      const hasFallback = typeof fallbackOrVars === 'string';
      const vars = hasFallback ? maybeVars : fallbackOrVars;
      const val = i18n?.t?.(currentLocale, key, vars);
      if (val && val !== key) return val;
      if (hasFallback) return fallbackOrVars;
      return key;
    };

    function notifyColorPreview(colorHex) {
      const targetColor = colorHex || character.color || '#885cf5';
      if (typeof onColorPreview === 'function') {
        onColorPreview(targetColor);
      } else {
        const themePref = global.document?.documentElement?.dataset?.theme || 'system';
        const darkMode = global.YogiThemeSync?.resolveThemeIsDark?.(themePref);
        global.YogiThemeSync?.applyAccentTheme?.(global.document?.documentElement, targetColor, { darkMode });
      }
    }

    async function saveCharacter() {
      const normalized = R.normalizeCharacter(character, { isProOrMax: paid });
      character = normalized;
      try {
        await global.chrome?.storage?.sync?.set({ yogiCharacter: normalized });
        await global.chrome?.storage?.local?.set({ yogiPlanIsPaid: paid });
        if (normalized.name) {
          global.chrome?.runtime?.sendMessage({
            type: 'YOGI_PROFILE_UPDATE',
            characterName: normalized.name,
          }).catch(() => {});
        }
      } catch {}
      onSaved?.(normalized);
      notifyColorPreview(normalized.color);
      renderPreviewOnly();
    }

    function renderPreviewOnly() {
      const stage = containerEl.querySelector('[data-cs="previewAvatar"]');
      if (!stage) return;
      avatarCtrl?.destroy();
      const petToUse = paid && character.useCustomPet ? activePet : null;
      avatarCtrl = R.mountAvatar(stage, {
        character,
        customPet: petToUse,
        size: petToUse ? 72 : 64,
        state: previewState,
        isProOrMax: paid,
        interactive: true,
      });
      const previewName = containerEl.querySelector('[data-cs="previewName"]');
      if (previewName) {
        previewName.textContent = character.name || t('brand');
      }
    }

    function render() {
      containerEl.innerHTML = '';

      const layout = document.createElement('div');
      layout.className = 'cs-layout';

      // Left: Live Preview Stage
      const stageCol = document.createElement('div');
      stageCol.className = 'cs-stage-col';
      const isWorkingPreview = previewState === 'running';
      const workingToggleLabel = t(
        'studioPreviewWorkingToggle',
        currentLocale === 'en' ? 'Preview working' : '작업 중 미리보기',
      );
      stageCol.innerHTML = `
        <div class="cs-stage-card">
          <div class="cs-preview-orb" data-cs="previewAvatar"></div>
          <div class="cs-preview-name" data-cs="previewName"></div>
          <div class="seg-group cs-state-toggle">
            <button type="button" class="seg-btn" data-st="idle" aria-pressed="${previewState === 'idle'}">${t('studioPreviewIdle')}</button>
            <button type="button" class="seg-btn" data-st="running" aria-pressed="${isWorkingPreview}">${t('studioPreviewWorking')}</button>
            <button type="button" class="seg-btn" data-st="done" aria-pressed="${previewState === 'done'}">${t('studioPreviewDone')}</button>
          </div>
          <button type="button" class="gb-btn gb-btn-sm ${isWorkingPreview ? 'gb-btn-primary' : 'gb-btn-secondary'} cs-working-preview-btn" data-cs="previewWorkingBtn" aria-pressed="${isWorkingPreview}">${workingToggleLabel}</button>
        </div>
      `;
      const workingPreviewBtn = stageCol.querySelector('[data-cs="previewWorkingBtn"]');
      const syncPreviewControls = () => {
        const working = previewState === 'running';
        stageCol.querySelectorAll('[data-st]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.st === previewState)));
        if (workingPreviewBtn) {
          workingPreviewBtn.setAttribute('aria-pressed', String(working));
          workingPreviewBtn.classList.toggle('gb-btn-primary', working);
          workingPreviewBtn.classList.toggle('gb-btn-secondary', !working);
        }
      };
      stageCol.querySelectorAll('[data-st]').forEach((btn) => {
        btn.addEventListener('click', () => {
          previewState = btn.dataset.st;
          syncPreviewControls();
          renderPreviewOnly();
        });
      });
      workingPreviewBtn?.addEventListener('click', () => {
        previewState = previewState === 'running' ? 'idle' : 'running';
        syncPreviewControls();
        renderPreviewOnly();
      });

      // Right: Controls
      const ctrlCol = document.createElement('div');
      ctrlCol.className = 'cs-ctrl-col';

      // Name & Persona
      const nameRow = document.createElement('div');
      nameRow.className = 'cs-field-grid';
      nameRow.innerHTML = `
        <label class="cs-field">
          <span>${t('studioNameLabel')}</span>
          <input type="text" class="cs-input" maxlength="20" data-cs="nameInput" placeholder="${t('studioNamePh')}">
        </label>
        <label class="cs-field">
          <span>${t('studioPersonaLabel')}</span>
          <select class="gb-select cs-select" data-cs="personaSelect">
            <option value="warm_polite">${t('personaWarm')}</option>
            <option value="friendly_casual">${t('personaCasual')}</option>
            <option value="concise_pro">${t('personaPro')}</option>
            <option value="energetic_coach">${t('personaCoach')}</option>
          </select>
        </label>
      `;
      const nameInput = nameRow.querySelector('[data-cs="nameInput"]');
      nameInput.value = character.name || '';
      nameInput.addEventListener('change', () => {
        character.name = nameInput.value.trim().slice(0, 20);
        saveCharacter();
      });
      nameInput.addEventListener('input', () => {
        character.name = nameInput.value.trim().slice(0, 20);
        renderPreviewOnly();
      });

      const personaSelect = nameRow.querySelector('[data-cs="personaSelect"]');
      personaSelect.value = character.persona || 'warm_polite';
      personaSelect.addEventListener('change', () => {
        character.persona = personaSelect.value;
        saveCharacter();
      });

      // Optional custom bio
      const bioField = document.createElement('label');
      bioField.className = 'cs-field';
      bioField.innerHTML = `
        <span>${t('studioBioLabel')}</span>
        <input type="text" class="cs-input" maxlength="160" data-cs="bioInput" placeholder="${t('studioBioPh')}">
      `;
      const bioInput = bioField.querySelector('[data-cs="bioInput"]');
      bioInput.value = character.customBio || '';
      bioInput.addEventListener('change', () => {
        character.customBio = bioInput.value.trim().slice(0, 160);
        saveCharacter();
      });

      // Shape pills (6 Grok-Bot organic silhouettes)
      const shapeBlock = document.createElement('div');
      shapeBlock.className = 'cs-field';
      shapeBlock.innerHTML = `<span>${t('studioShapeLabel')}</span><div class="cs-pill-row" data-cs="shapes"></div>`;
      const shapeRow = shapeBlock.querySelector('[data-cs="shapes"]');
      const tFallback = (key, koFallback, enFallback) => {
        const val = t(key);
        if (val && val !== key) return val;
        return currentLocale === 'en' ? enFallback : koFallback;
      };
      const shapeItems = [
        ['cursor', t('shapeCursor')],
        ['orb', tFallback('shapeOrb', '오브', 'Orb')],
        ['clover', tFallback('shapeClover', '클로버', 'Clover')],
        ['bean', tFallback('shapeBean', '빈', 'Bean')],
        ['squircle', t('shapeSquircle')],
        ['dome', tFallback('shapeDome', '돔', 'Dome')],
      ];
      const normalizedShape = character.shape === 'dot' ? 'orb' : (character.shape || 'cursor');
      for (const [id, lbl] of shapeItems) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cs-opt-pill';
        b.dataset.shape = id;
        b.dataset.selected = String(!character.useCustomPet && normalizedShape === id);
        b.textContent = lbl;
        b.addEventListener('click', () => {
          character.useCustomPet = false;
          character.shape = id;
          saveCharacter();
          render();
        });
        shapeRow.appendChild(b);
      }

      // Color swatches (4 Free + 5 Pro + custom hex)
      const colorBlock = document.createElement('div');
      colorBlock.className = 'cs-field';
      colorBlock.innerHTML = `<span>${t('studioColorLabel')}</span><div class="cs-swatch-row" data-cs="colors"></div>`;
      const colorRow = colorBlock.querySelector('[data-cs="colors"]');
      const normalizedChar = R.normalizeCharacter(character, { isProOrMax: paid });
      for (const hex of [...R.FREE_COLORS, ...R.PRO_COLORS]) {
        const isProOnly = R.PRO_COLORS.includes(hex);
        const locked = isProOnly && !paid;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cs-swatch';
        b.style.background = hex;
        b.dataset.selected = String(normalizedChar.color?.toLowerCase() === hex);
        b.dataset.locked = String(locked);
        b.title = locked ? `${hex} (${t('studioProBadge')})` : hex;
        if (locked) b.innerHTML = '<span class="cs-lock-dot">★</span>';
        b.addEventListener('click', () => {
          if (locked) {
            onRequestUpgrade?.();
            return;
          }
          character.useCustomPet = false;
          character.color = hex;
          notifyColorPreview(hex);
          saveCharacter();
          render();
        });
        colorRow.appendChild(b);
      }

      // Custom Hex Color Picker (Pro/Max)
      const hexWrap = document.createElement('label');
      hexWrap.className = `cs-hex-picker ${!paid ? 'is-locked' : ''}`;
      hexWrap.title = t('studioCustomHexLabel');
      hexWrap.innerHTML = `<input type="color" value="${character.color || '#885cf5'}" ${!paid ? 'disabled' : ''}><span>HEX</span>`;
      if (!paid) {
        hexWrap.addEventListener('click', (e) => {
          e.preventDefault();
          onRequestUpgrade?.();
        });
      } else {
        hexWrap.querySelector('input').addEventListener('input', (e) => {
          character.useCustomPet = false;
          character.color = e.target.value;
          notifyColorPreview(character.color);
          saveCharacter();
        });
      }
      colorRow.appendChild(hexWrap);

      // Eyes selector
      const eyesBlock = document.createElement('div');
      eyesBlock.className = 'cs-field';
      eyesBlock.innerHTML = `<span>${t('studioEyesLabel')}</span><div class="cs-pill-row" data-cs="eyes"></div>`;
      const eyesRow = eyesBlock.querySelector('[data-cs="eyes"]');
      for (const [id, lbl] of [['classic', t('eyesClassic')], ['happy', t('eyesHappy')], ['wink', t('eyesWink')], ['star', t('eyesStar')], ['dot', t('eyesDot')]]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cs-opt-pill';
        b.dataset.selected = String(character.eyes === id);
        b.textContent = lbl;
        b.addEventListener('click', () => {
          character.useCustomPet = false;
          character.eyes = id;
          saveCharacter();
          render();
        });
        eyesRow.appendChild(b);
      }

      // Accessories selector
      const accBlock = document.createElement('div');
      accBlock.className = 'cs-field';
      accBlock.innerHTML = `<span>${t('studioAccLabel')}</span><div class="cs-pill-row" data-cs="acc"></div>`;
      const accRow = accBlock.querySelector('[data-cs="acc"]');
      const accItems = ACC_CATALOG.map((item) => [
        item.id,
        t(item.key, currentLocale === 'en' ? item.en : item.ko),
        item.proOnly,
      ]);
      for (const [id, lbl, proOnly] of accItems) {
        const locked = proOnly && !paid;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cs-opt-pill';
        b.dataset.acc = id;
        b.dataset.selected = String(character.accessory === id);
        b.dataset.locked = String(locked);
        b.textContent = locked ? `${lbl} · Pro` : lbl;
        b.addEventListener('click', () => {
          if (locked) {
            onRequestUpgrade?.();
            return;
          }
          character.useCustomPet = false;
          character.accessory = id;
          saveCharacter();
          render();
        });
        accRow.appendChild(b);
      }

      ctrlCol.append(nameRow, bioField, shapeBlock, colorBlock, eyesBlock, accBlock);
      layout.append(stageCol, ctrlCol);
      containerEl.appendChild(layout);

      // Pro & Max Exclusive Custom ChatGPT Pets Upload Section
      const petsBox = document.createElement('div');
      petsBox.className = 'cs-pets-box';
      petsBox.innerHTML = `
        <div class="cs-pets-head">
          <div>
            <strong>${t('studioPetsTitle')}</strong>
            <p>${t('studioPetsDesc')}</p>
          </div>
          <span class="sw-plan-badge">${t('studioProBadge')}</span>
        </div>
        <div class="cs-pets-actions">
          <input type="file" id="csPetFileInput" multiple accept=".zip,.codex-pet.zip,.json,.webp,.png,.gif,.svg" hidden>
          <button type="button" class="gb-btn gb-btn-sm ${paid ? 'gb-btn-primary' : 'gb-btn-secondary'}" data-cs="uploadBtn"></button>
          ${character.useCustomPet ? `<button type="button" class="gb-btn gb-btn-sm gb-btn-ghost" data-cs="useDotsBtn">${t('studioPetsUseDefault')}</button>` : ''}
        </div>
        <div class="cs-pets-list" data-cs="petsList"></div>
      `;

      const fileInput = petsBox.querySelector('#csPetFileInput');
      const uploadBtn = petsBox.querySelector('[data-cs="uploadBtn"]');
      uploadBtn.textContent = paid ? t('studioPetsUploadBtn') : t('studioPetsLockedBtn');
      uploadBtn.addEventListener('click', () => {
        if (!paid) {
          onRequestUpgrade?.();
          return;
        }
        fileInput.value = '';
        fileInput.click();
      });

      fileInput.addEventListener('change', async () => {
        if (!paid || !Loader) return;
        uploadError = '';
        try {
          const pet = await Loader.parseUploadedFiles(fileInput.files);
          await Loader.savePetToStore(pet);
          activePet = pet;
          storedPets = await Loader.listStoredPets();
          character.useCustomPet = true;
          character.customPetId = pet.id;
          await saveCharacter();
          render();
        } catch (err) {
          uploadError = err?.message || '펫 파일을 불러오지 못했어요.';
          render();
        }
      });

      petsBox.querySelector('[data-cs="useDotsBtn"]')?.addEventListener('click', async () => {
        character.useCustomPet = false;
        await saveCharacter();
        render();
      });

      const petsList = petsBox.querySelector('[data-cs="petsList"]');
      if (storedPets.length > 0) {
        for (const pet of storedPets) {
          const isActive = paid && character.useCustomPet && activePet?.id === pet.id;
          const row = document.createElement('div');
          row.className = 'cs-pet-item';
          row.dataset.active = String(isActive);
          row.innerHTML = `
            <span class="cs-pet-thumb"></span>
            <span class="cs-pet-name"></span>
            <div class="cs-pet-item-btns">
              <button type="button" class="gb-btn gb-btn-sm ${isActive ? 'gb-btn-primary' : 'gb-btn-secondary'}" data-act="use"></button>
              <button type="button" class="gb-btn gb-btn-sm gb-btn-ghost" data-act="del">${t('studioPetsDelete')}</button>
            </div>
          `;
          row.querySelector('.cs-pet-name').textContent = `${pet.name} (${pet.mode === 'spritesheet' ? 'Pets Sprite' : 'Image'})`;
          const useBtn = row.querySelector('[data-act="use"]');
          useBtn.textContent = isActive ? t('studioPetsActiveBadge') : (currentLocale === 'en' ? 'Apply' : '적용');
          useBtn.addEventListener('click', async () => {
            if (!paid) {
              onRequestUpgrade?.();
              return;
            }
            activePet = pet;
            await Loader?.setActivePet(pet);
            character.useCustomPet = true;
            character.customPetId = pet.id;
            await saveCharacter();
            render();
          });
          row.querySelector('[data-act="del"]').addEventListener('click', async () => {
            await Loader?.deleteStoredPet(pet.id);
            storedPets = await Loader?.listStoredPets() || [];
            if (activePet?.id === pet.id) {
              activePet = storedPets[0] || null;
              character.useCustomPet = false;
              character.customPetId = null;
              await saveCharacter();
            }
            render();
          });
          R.mountAvatar(row.querySelector('.cs-pet-thumb'), {
            character: { ...character, useCustomPet: true },
            customPet: pet,
            size: 28,
            state: 'idle',
            isProOrMax: true,
          });
          petsList.appendChild(row);
        }
      }

      if (uploadError) {
        const err = document.createElement('p');
        err.className = 'settings-error';
        err.textContent = uploadError;
        petsBox.appendChild(err);
      }

      containerEl.appendChild(petsBox);
      renderPreviewOnly();
    }

    async function hydrate() {
      try {
        const sync = await global.chrome?.storage?.sync?.get(['yogiCharacter']);
        if (sync?.yogiCharacter) {
          character = { ...R.DEFAULT_CHARACTER, ...sync.yogiCharacter };
        }
      } catch {}
      if (Loader) {
        storedPets = await Loader.listStoredPets().catch(() => []);
        activePet = await Loader.getActivePet().catch(() => null);
      }
      notifyColorPreview(character.color);
      render();
    }

    hydrate();

    return {
      update({ locale: nextLoc, isProOrMax: nextPaid } = {}) {
        if (nextLoc) currentLocale = nextLoc;
        if (nextPaid !== undefined) paid = Boolean(nextPaid);
        render();
      },
      destroy() {
        avatarCtrl?.destroy();
      },
    };
  }

  global.YogiCharacterStudio = Object.freeze({ mountCharacterStudio });
})(globalThis);
