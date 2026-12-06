#!/usr/bin/env node
// Handcrafted 15-second (450 frames @ 30fps, 1280x720) Yogi v2.7.0 Promo Film Renderer.
// Supports 4 variants (--variant ko-dark|ko-light|en-dark|en-light, or --all):
//   - ko-dark, ko-light, en-dark, en-light + backwards-compatible yogi-e2e-demo.{mp4,-poster.png}
// Drives headless Google Chrome deterministically frame-by-frame via CDP (window.__renderFrame(t)),
// captures PNG frames, and encodes crisp web-optimized H.264 MP4 (< 1.2 MB each) with ffmpeg.

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const landingAssetsDir = path.join(rootDir, 'landing/assets');

const CHROME_BIN = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FFMPEG_BIN = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg';
const FFPROBE_BIN = process.env.FFPROBE_BIN || '/opt/homebrew/bin/ffprobe';

const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 30;
const DURATION_SEC = 15;
const TOTAL_FRAMES = FPS * DURATION_SEC; // 450 frames
const MAX_MP4_BYTES = 1_200_000; // Strictly < 1.2 MB (1,258,291 bytes)

const ALL_VARIANTS = ['ko-dark', 'ko-light', 'en-dark', 'en-light'];

const ACT_SNAPSHOT_TIMES = [
  { name: 'act1.png', t: 1.75 },
  { name: 'act2.png', t: 4.30 },
  { name: 'act3.png', t: 7.45 },
  { name: 'act4.png', t: 11.45 },
  { name: 'act5.png', t: 14.35 },
];

function parseArgs(argv) {
  let variant = null;
  let all = false;
  let previewDir = process.env.PROMO_PREVIEW_DIR || '';
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--all') all = true;
    else if (arg === '--variant' && argv[i + 1]) variant = argv[++i];
    else if (arg.startsWith('--variant=')) variant = arg.slice('--variant='.length);
    else if (arg === '--preview-dir' && argv[i + 1]) previewDir = argv[++i];
    else if (arg.startsWith('--preview-dir=')) previewDir = arg.slice('--preview-dir='.length);
  }
  if (all) return { variants: ALL_VARIANTS, previewDir };
  if (variant) {
    if (!ALL_VARIANTS.includes(variant)) {
      throw new Error(`Invalid --variant "${variant}". Expected one of: ${ALL_VARIANTS.join(', ')}`);
    }
    return { variants: [variant], previewDir };
  }
  return { variants: ['ko-dark'], previewDir };
}

const COPY = {
  ko: {
    eyebrowPoster: 'YOGI V2.7 · 요기 프로모 필름',
    posterLine1: '말로 부탁하면,',
    posterLine2: '요기가 직접 해결해요.',
    posterPills: ['클린 사이드 패널 · 탭 그룹', 'Voice Picker · 실시간 음성', '암호화 요기 Vault · AES-GCM'],
    a1Pill: 'Chrome AI 동반자 · Yogi v2.7',
    a1Line1: '말로 부탁하면,',
    a1Line2: '요기가 직접 해결해요.',
    spHeaderTitle: '요기',
    spHeaderBadge: '새 채팅',
    spGreeting: '무엇을 도와드릴까요?',
    spChips: ['이 페이지 핵심 표로 정리', '최저가 비교해줘', 'y = x³ − 3x 그래프 작도'],
    spInput: '말로 시키면 바로 실행해요...',
    a2Eyebrow: 'HEYCLICKY CURSOR · PER-TASK TAB GROUPS',
    a2Title: '부드러운 커서 이동, 작업별 자동 탭 그룹',
    a2Group1: '요기 · 리서치',
    a2Group2: '요기 · 비교',
    a2TabActive: '읽고 있는 페이지',
    a2TabSub1: '스펙 추출 중',
    a2TabSub2: '가격 비교 중',
    a2StatusPill: '화면을 살펴보는 중...',
    a2PageKicker: 'TOP-CENTER PILL · NON-BLOCKING',
    a2PageH3: '하단 입력창을 가리지 않는 상단 상태 배지',
    a2PageP: '요기가 부드러운 HeyClicky 커서로 클릭하고, 작업마다 탭 그룹을 깔끔하게 분리합니다.',
    a2BtnLabel: '비교표 생성',
    a2ComposerPlaceholder: '하단 채팅 입력창은 언제든 그대로 사용 가능...',
    a3Eyebrow: 'ENCRYPTED YOGI VAULT · BACKGROUND RUNS',
    a3Title: '로컬 암호화 요기 Vault와 방해 없는 백그라운드',
    a3VaultTitle: '요기 Vault',
    a3VaultBadge: 'AES-GCM 256-bit · 로컬 전용',
    a3VaultDomain: 'shop.example',
    a3VaultUser: 'me***@example.com',
    a3VaultFilled: '로컬 복호화 후 안전하게 입력 완료',
    a3VaultNote: '비밀번호는 서버·모델로 절대 전송되지 않아요',
    a3BgLabelRun: '리서치 요기 · 백그라운드 실행 중',
    a3BgLabelDone: '리서치 요기 · 백그라운드 완료!',
    a3DoneText: '완료 ✓',
    a3NotifTitle: '리서치 요기 · 완료!',
    a3NotifTime: '방금 전',
    a3NotifMsg: '비교표와 파일 정리가 끝났어요',
    a3NotifCta: '클릭해서 결과 바로 보기 →',
    a4Eyebrow: 'VOICE PICKER ORB · CANVAS & ARTIFACTS',
    a4Title: '보이스 피커부터 캔버스 작도, 파일 생성까지',
    a4MaxLabel: '극댓값 (-1, 2)',
    a4VoiceHeader: '요기 목소리 선택',
    a4VoiceName: '마린 · Marin',
    a4VoiceSub: '차분하고 또렷한 음성',
    a4VoiceBtn: '마린 사용하기',
    a4XlsxName: '요기_비교표.xlsx',
    a4XlsxSub: '✓ 다운로드 완료 · 42 KB',
    a4VoiceSubPill: '목소리를 고르고 말로 바로 시켜보세요',
    a5Tagline: '말로 부탁하면, 크롬에서 직접 해결하는 AI 동반자',
    a5Cta: '지금 Chrome에 추가',
    a5Trial: '7일 무료 Pro 체험',
  },
  en: {
    eyebrowPoster: 'YOGI V2.7 · YOGI PROMO FILM',
    posterLine1: 'Just ask.',
    posterLine2: 'Yogi handles it in Chrome.',
    posterPills: ['Clean Side Panel · Tab Groups', 'Voice Picker · Live Voice', 'Encrypted Yogi Vault · AES-GCM'],
    a1Pill: 'Chrome AI Companion · Yogi v2.7',
    a1Line1: 'Just ask.',
    a1Line2: 'Yogi handles it in Chrome.',
    spHeaderTitle: 'Yogi',
    spHeaderBadge: 'New Chat',
    spGreeting: 'What can I handle for you?',
    spChips: ['Summarize into a table', 'Compare top options', 'Plot y = x³ − 3x on canvas'],
    spInput: 'Ask Yogi to act on any page...',
    a2Eyebrow: 'HEYCLICKY CURSOR · PER-TASK TAB GROUPS',
    a2Title: 'Calm HeyClicky cursor & per-task tab groups',
    a2Group1: 'Yogi · Research',
    a2Group2: 'Yogi · Compare',
    a2TabActive: 'Your active tab',
    a2TabSub1: 'Extracting specs',
    a2TabSub2: 'Checking prices',
    a2StatusPill: 'Looking at the page...',
    a2PageKicker: 'TOP-CENTER PILL · NON-BLOCKING',
    a2PageH3: 'Top-center status pill never blocks chat inputs',
    a2PageP: 'Yogi glides smoothly with HeyClicky physics and keeps every task inside its own tab group.',
    a2BtnLabel: 'Build Table',
    a2ComposerPlaceholder: 'Bottom composer stays 100% clear to type...',
    a3Eyebrow: 'ENCRYPTED YOGI VAULT · BACKGROUND RUNS',
    a3Title: 'Local encrypted Yogi Vault & quiet background runs',
    a3VaultTitle: 'Yogi Vault',
    a3VaultBadge: 'AES-GCM 256-bit · Local Only',
    a3VaultDomain: 'shop.example',
    a3VaultUser: 'me***@example.com',
    a3VaultFilled: 'Decrypted locally & filled securely',
    a3VaultNote: 'Passwords never leave your device or reach the AI',
    a3BgLabelRun: 'Research Yogi · Running quietly',
    a3BgLabelDone: 'Research Yogi · Background done!',
    a3DoneText: 'Done ✓',
    a3NotifTitle: 'Research Yogi · Done!',
    a3NotifTime: 'Just now',
    a3NotifMsg: 'Comparison table & report are ready',
    a3NotifCta: 'Click to open result tab →',
    a4Eyebrow: 'VOICE PICKER ORB · CANVAS & ARTIFACTS',
    a4Title: 'Antigravity Voice Picker, canvas marks & files',
    a4MaxLabel: 'Local max (-1, 2)',
    a4VoiceHeader: "Choose Yogi's Voice",
    a4VoiceName: 'Marin',
    a4VoiceSub: 'Clear & gentle',
    a4VoiceBtn: 'Use Marin',
    a4XlsxName: 'yogi_comparison.xlsx',
    a4XlsxSub: '✓ Downloaded · 42 KB',
    a4VoiceSubPill: 'Pick a voice and ask Yogi to act right away',
    a5Tagline: 'Just ask. Your AI browser companion inside Chrome.',
    a5Cta: 'Add to Chrome',
    a5Trial: '7-Day Free Pro Trial',
  },
};

function buildPromoHtml(variant) {
  const [lang, theme] = variant.split('-');
  const t = COPY[lang];
  const isDark = theme === 'dark';

  return `<!doctype html>
<html lang="${lang}" data-theme="${theme}">
<head>
<meta charset="utf-8">
<title>Yogi v2.7 Promo Film (${variant})</title>
<style>
  :root {
    --bg: ${isDark ? '#131211' : '#ffffff'};
    --surface: ${isDark ? '#1b1a18' : '#f7f6f2'};
    --stage: ${isDark ? '#201f1d' : '#f3f1ec'};
    --card: ${isDark ? '#22211e' : '#ffffff'};
    --card-inner: ${isDark ? '#171614' : '#f5f3ef'};
    --border: ${isDark ? '#2f2d2a' : 'rgba(19, 18, 17, 0.10)'};
    --border-soft: ${isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(19, 18, 17, 0.08)'};
    --ink: ${isDark ? '#ffffff' : '#0a0a0a'};
    --body: ${isDark ? '#d6d3cd' : '#2c2c2b'};
    --muted: ${isDark ? '#9d9992' : '#6e6a64'};
    --dim: ${isDark ? '#736f68' : '#8c8780'};
    --dots: ${isDark ? 'rgba(255, 255, 255, 0.065)' : 'rgba(19, 18, 17, 0.065)'};
    --btn-bg: ${isDark ? '#ffffff' : '#0a0a0a'};
    --btn-fg: ${isDark ? '#131211' : '#ffffff'};
    --pill-bg: ${isDark ? '#1c1b19' : '#ffffff'};
    --pill-border: ${isDark ? '#312e2b' : 'rgba(19, 18, 17, 0.10)'};
    --pill-fg: ${isDark ? '#e4e0d8' : '#2c2c2b'};
    --shadow-win: ${isDark ? '0 34px 76px -22px rgba(0, 0, 0, 0.78)' : '0 26px 64px -20px rgba(10, 10, 10, 0.15)'};
    --shadow-card: ${isDark ? '0 18px 42px -14px rgba(0, 0, 0, 0.55)' : '0 14px 36px -14px rgba(10, 10, 10, 0.10)'};
    --grad-title: ${isDark ? 'linear-gradient(94deg, #ffffff 8%, #d2c2ff 60%, #9b76f7 100%)' : 'linear-gradient(94deg, #0a0a0a 8%, #6b40d9 60%, #885cf5 100%)'};
    --yogi: #885cf5;
    --yogi-soft: ${isDark ? 'rgba(136, 92, 245, 0.18)' : 'rgba(136, 92, 245, 0.11)'};
    --yogi-fg: ${isDark ? '#c4b5fd' : '#6b40d9'};
    --mint: #4fbba8;
    --done: #00c853;
    --done-fg: ${isDark ? '#4ade80' : '#15803d'};
    --done-bg: ${isDark ? 'rgba(0, 200, 83, 0.14)' : '#eefaf2'};
    --done-border: ${isDark ? 'rgba(0, 200, 83, 0.42)' : 'rgba(21, 128, 61, 0.25)'};
  }

  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 1280px;
    height: 720px;
    overflow: hidden;
    background: var(--bg);
    color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard Variable', 'Pretendard', 'Noto Sans KR', sans-serif;
    -webkit-font-smoothing: antialiased;
    word-break: keep-all;
  }

  #stage {
    position: relative;
    width: 1280px;
    height: 720px;
    overflow: hidden;
    background: var(--bg);
  }

  .act {
    position: absolute;
    inset: 0;
    width: 1280px;
    height: 720px;
    opacity: 0;
    pointer-events: none;
    overflow: hidden;
  }

  .dots {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(var(--dots) 1px, transparent 1px);
    background-size: 26px 26px;
    mask-image: radial-gradient(ellipse 86% 82% at 50% 48%, #000 12%, transparent 88%);
    -webkit-mask-image: radial-gradient(ellipse 86% 82% at 50% 48%, #000 12%, transparent 88%);
  }

  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 16px;
    border-radius: 9999px;
    background: var(--pill-bg);
    border: 1px solid var(--pill-border);
    color: var(--muted);
    font-size: 12.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    box-shadow: ${isDark ? 'none' : '0 4px 12px rgba(10, 10, 10, 0.05)'};
  }
  .dot-glow {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: inline-block;
  }

  .act-head {
    position: relative;
    z-index: 3;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }
  .act-h2 {
    margin: 0;
    font-size: 39px;
    font-weight: 800;
    letter-spacing: -0.04em;
    line-height: 1.15;
    color: var(--ink);
  }

  /* ===================== ACT 1: MEET YOGI & CLEAN SIDE PANEL ===================== */
  #act1 {
    background:
      radial-gradient(620px 460px at 34% 48%, rgba(136, 92, 245, ${isDark ? '0.24' : '0.13'}) 0%, transparent 72%),
      var(--bg);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 40px 72px;
    gap: 58px;
  }
  .a1-left {
    position: relative;
    z-index: 4;
    flex: 1.05;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 20px;
  }
  .a1-hero-wrap {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-bottom: 4px;
  }
  .a1-char-slot {
    width: 148px;
    height: 148px;
    display: grid;
    place-items: center;
    transform-origin: 50% 84%;
  }
  .a1-char-slot svg {
    filter: drop-shadow(0 20px 28px rgba(0, 0, 0, ${isDark ? '0.52' : '0.20'})) drop-shadow(0 0 28px rgba(136, 92, 245, 0.34));
  }
  .a1-shadow {
    width: 104px;
    height: 15px;
    margin-top: -8px;
    border-radius: 50%;
    background: radial-gradient(ellipse at center, rgba(0, 0, 0, ${isDark ? '0.58' : '0.24'}) 0%, transparent 72%);
  }
  .a1-spark { position: absolute; z-index: 5; }
  .a1-pill {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 8px 18px;
    border-radius: 9999px;
    background: var(--pill-bg);
    border: 1px solid var(--pill-border);
    font-size: 14.5px;
    font-weight: 650;
    color: var(--pill-fg);
  }
  .a1-title {
    margin: 0;
    font-size: 54px;
    font-weight: 850;
    line-height: 1.13;
    letter-spacing: -0.045em;
    color: var(--ink);
  }
  .a1-title .line { display: block; }
  .a1-title .grad {
    background: var(--grad-title);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }

  /* Clean Grok-Bot Side Panel Card */
  .a1-sidepanel {
    position: relative;
    z-index: 4;
    width: 400px;
    height: 510px;
    border-radius: 26px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-win);
    padding: 20px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .sp-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--border-soft);
  }
  .sp-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 16px;
    font-weight: 750;
  }
  .sp-badge {
    padding: 4px 11px;
    border-radius: 9999px;
    background: var(--yogi-soft);
    color: var(--yogi-fg);
    font-size: 12px;
    font-weight: 700;
  }
  .sp-center {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    text-align: center;
    padding: 12px 0;
  }
  .sp-greet {
    font-size: 19px;
    font-weight: 750;
    letter-spacing: -0.025em;
  }
  .sp-chips {
    display: flex;
    flex-direction: column;
    gap: 9px;
    width: 100%;
  }
  .sp-chip {
    padding: 11px 14px;
    border-radius: 14px;
    background: var(--card);
    border: 1px solid var(--border);
    font-size: 13.5px;
    font-weight: 600;
    color: var(--body);
    text-align: left;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .sp-composer {
    height: 50px;
    border-radius: 9999px;
    background: var(--card);
    border: 1px solid var(--border);
    padding: 0 8px 0 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--muted);
    font-size: 13.5px;
  }
  .sp-send {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--btn-bg);
    color: var(--btn-fg);
    display: grid;
    place-items: center;
    font-size: 16px;
    font-weight: 800;
  }

  /* ===================== ACT 2: HEYCLICKY CURSOR & PER-TASK TAB GROUPS ===================== */
  #act2 {
    background:
      radial-gradient(620px 420px at 26% 35%, rgba(136, 92, 245, ${isDark ? '0.15' : '0.09'}) 0%, transparent 72%),
      radial-gradient(500px 380px at 78% 68%, rgba(79, 187, 168, ${isDark ? '0.13' : '0.08'}) 0%, transparent 72%),
      var(--bg);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 32px 58px 36px;
    gap: 20px;
  }
  .a2-browser {
    position: relative;
    z-index: 3;
    width: 1080px;
    height: 494px;
    border-radius: 26px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-win);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .a2-tabstrip {
    height: 56px;
    background: var(--stage);
    border-bottom: 1px solid var(--border);
    padding: 10px 18px 0;
    display: flex;
    align-items: flex-end;
    gap: 10px;
  }
  .a2-lights {
    display: flex;
    gap: 7px;
    align-self: center;
    margin-bottom: 8px;
    margin-right: 8px;
  }
  .a2-lights i { width: 11px; height: 11px; border-radius: 50%; display: block; }
  .a2-tab-plain {
    height: 40px;
    padding: 0 16px;
    border-radius: 13px 13px 0 0;
    background: var(--card);
    border: 1px solid var(--border);
    border-bottom: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 650;
    color: var(--ink);
  }
  .a2-group {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding-bottom: 6px;
  }
  .a2-group-pill {
    height: 26px;
    padding: 0 11px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 800;
    display: inline-flex;
    align-items: center;
    color: #ffffff;
  }
  .a2-group-tab {
    height: 34px;
    padding: 0 12px;
    border-radius: 10px 10px 0 0;
    background: var(--card);
    border: 1px solid var(--border);
    border-bottom: 0;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--body);
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .a2-group-line {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2.5px;
    border-radius: 2px;
  }
  .a2-canvas {
    position: relative;
    flex: 1;
    background: var(--bg);
    padding: 82px 54px 24px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  /* Top-center non-blocking draggable status pill */
  .a2-status-pill {
    position: absolute;
    top: 16px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 15;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 9px 18px;
    border-radius: 9999px;
    background: ${isDark ? 'rgba(28, 27, 25, 0.94)' : 'rgba(18, 17, 16, 0.92)'};
    color: #ffffff;
    border: 1px solid rgba(136, 92, 245, 0.55);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.30);
    font-size: 13.5px;
    font-weight: 650;
  }
  .a2-page-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 32px;
  }
  .a2-page-copy { max-width: 560px; }
  .a2-page-kicker {
    font-size: 11.5px;
    font-weight: 750;
    letter-spacing: 0.08em;
    color: var(--yogi-fg);
    margin-bottom: 8px;
  }
  .a2-page-copy h3 {
    margin: 0 0 10px;
    font-size: 27px;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: var(--ink);
  }
  .a2-page-copy p {
    margin: 0;
    font-size: 15px;
    line-height: 1.6;
    color: var(--muted);
  }
  .a2-target-btn {
    padding: 15px 28px;
    border-radius: 16px;
    background: var(--yogi);
    color: #ffffff;
    font-size: 16px;
    font-weight: 750;
    box-shadow: 0 14px 32px rgba(136, 92, 245, 0.38);
    border: 2px solid transparent;
  }
  .a2-bottom-composer {
    height: 52px;
    border-radius: 16px;
    background: var(--surface);
    border: 1px solid var(--border);
    padding: 0 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--muted);
    font-size: 13.5px;
  }
  .a2-trail-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 10;
  }
  .a2-cursor {
    position: absolute;
    left: 0;
    top: 0;
    width: 60px;
    height: 60px;
    z-index: 16;
    pointer-events: none;
  }
  .a2-cursor svg { filter: drop-shadow(0 12px 18px rgba(136, 92, 245, 0.42)); }
  .a2-ripple {
    position: absolute;
    width: 58px;
    height: 58px;
    border-radius: 50%;
    border: 3px solid #885cf5;
    pointer-events: none;
    z-index: 12;
  }

  /* ===================== ACT 3: ENCRYPTED YOGI VAULT & BACKGROUND ===================== */
  #act3 {
    background:
      radial-gradient(580px 420px at 22% 50%, rgba(136, 92, 245, ${isDark ? '0.15' : '0.09'}) 0%, transparent 72%),
      radial-gradient(540px 400px at 78% 45%, rgba(79, 187, 168, ${isDark ? '0.14' : '0.08'}) 0%, transparent 72%),
      var(--bg);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 32px 58px 38px;
    gap: 24px;
  }
  .a3-grid {
    position: relative;
    z-index: 3;
    width: 1080px;
    height: 460px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 24px;
  }
  .a3-panel {
    border-radius: 26px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-win);
    padding: 28px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .a3-panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .a3-panel-title {
    font-size: 21px;
    font-weight: 800;
    letter-spacing: -0.03em;
  }
  .a3-lock-badge {
    padding: 5px 12px;
    border-radius: 9999px;
    background: var(--done-bg);
    border: 1px solid var(--done-border);
    color: var(--done-fg);
    font-size: 12px;
    font-weight: 700;
  }
  .a3-vault-card {
    border-radius: 18px;
    background: var(--card);
    border: 1px solid var(--border);
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    box-shadow: var(--shadow-card);
  }
  .a3-vault-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 11px 14px;
    border-radius: 12px;
    background: var(--stage);
    border: 1px solid var(--border-soft);
    font-size: 14px;
    font-weight: 600;
  }
  .a3-vault-dots {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    letter-spacing: 0.16em;
    color: var(--yogi-fg);
    font-weight: 800;
  }
  .a3-vault-foot {
    font-size: 13px;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .a3-bg-box {
    border-radius: 18px;
    background: var(--card);
    border: 1px solid var(--border);
    padding: 18px 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .a3-bar-track {
    width: 100%;
    height: 8px;
    border-radius: 9999px;
    background: var(--stage);
    overflow: hidden;
  }
  .a3-bar-fill {
    height: 100%;
    border-radius: 9999px;
    background: linear-gradient(90deg, #4fbba8, #00c853);
  }
  .a3-notif-card {
    border-radius: 20px;
    background: var(--card);
    border: 1px solid rgba(79, 187, 168, 0.42);
    box-shadow: var(--shadow-card);
    padding: 16px 18px;
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .a3-notif-icon {
    position: relative;
    width: 48px;
    height: 48px;
    border-radius: 14px;
    background: var(--stage);
    display: grid;
    place-items: center;
    flex: none;
  }
  .a3-notif-check {
    position: absolute;
    right: -4px;
    bottom: -4px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #00c853;
    color: #ffffff;
    font-size: 11px;
    font-weight: 900;
    display: grid;
    place-items: center;
  }

  /* ===================== ACT 4: VOICE PICKER ORB, CANVAS & ARTIFACTS ===================== */
  #act4 {
    background:
      radial-gradient(560px 420px at 18% 24%, rgba(136, 92, 245, ${isDark ? '0.14' : '0.10'}) 0%, transparent 72%),
      radial-gradient(520px 380px at 84% 72%, rgba(79, 187, 168, ${isDark ? '0.12' : '0.09'}) 0%, transparent 72%),
      var(--bg);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 28px 58px 24px;
    gap: 18px;
  }
  .a4-workspace {
    position: relative;
    z-index: 3;
    width: 1120px;
    height: 448px;
    display: grid;
    grid-template-columns: 1.24fr 0.76fr;
    gap: 20px;
  }
  .a4-canvas-card {
    position: relative;
    border-radius: 26px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-win);
    padding: 18px 22px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .a4-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 10px;
  }
  .a4-eq-pill {
    padding: 6px 14px;
    border-radius: 9999px;
    background: var(--yogi-soft);
    color: var(--yogi-fg);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 15px;
    font-weight: 750;
  }
  .a4-tool-tag {
    font-size: 12px;
    font-weight: 650;
    color: var(--muted);
    padding: 5px 12px;
    border-radius: 9999px;
    background: var(--card);
    border: 1px solid var(--border);
  }
  .a4-board {
    position: relative;
    flex: 1;
    border-radius: 18px;
    background: var(--card);
    border: 1px solid var(--border-soft);
    overflow: hidden;
  }
  .a4-cursor-wrap {
    position: absolute;
    left: 0;
    top: 0;
    width: 54px;
    height: 54px;
    pointer-events: none;
    z-index: 6;
  }
  .a4-right-col {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .a4-voice-modal {
    flex: 1;
    border-radius: 24px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-card);
    padding: 18px 20px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    text-align: center;
  }
  .a4-orb-stage {
    position: relative;
    width: 118px;
    height: 118px;
    display: grid;
    place-items: center;
  }
  .a4-orb-glow {
    position: absolute;
    inset: 4px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(136, 92, 245, 0.45) 0%, rgba(136, 92, 245, 0.08) 64%, transparent 74%);
  }
  .a4-dots-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .a4-dots-row i {
    height: 6px;
    border-radius: 9999px;
    background: var(--dim);
    display: block;
  }
  .a4-dots-row i.active {
    width: 20px;
    background: var(--yogi);
  }
  .a4-voice-cta {
    width: 100%;
    height: 38px;
    border-radius: 9999px;
    background: var(--btn-bg);
    color: var(--btn-fg);
    font-size: 13px;
    font-weight: 700;
    display: grid;
    place-items: center;
  }
  .a4-art-card {
    border-radius: 22px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-card);
    padding: 15px 18px;
    display: flex;
    align-items: center;
    gap: 13px;
  }
  .a4-xlsx-icon {
    width: 44px;
    height: 44px;
    border-radius: 13px;
    background: linear-gradient(135deg, #16a34a, #00c853);
    color: #ffffff;
    font-size: 12.5px;
    font-weight: 850;
    display: grid;
    place-items: center;
    flex: none;
  }
  .a4-voice-pill {
    position: absolute;
    left: 50%;
    bottom: 22px;
    z-index: 20;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 13px 24px 13px 16px;
    border-radius: 22px;
    background: rgba(14, 14, 13, 0.94);
    border: 1.5px solid rgba(136, 92, 245, 0.56);
    box-shadow: 0 20px 44px -12px rgba(0, 0, 0, 0.40);
    color: #ffffff;
    white-space: nowrap;
  }
  .a4-voice-eq {
    display: inline-flex;
    align-items: center;
    gap: 3.5px;
    height: 22px;
  }
  .a4-voice-eq i {
    width: 3.5px;
    border-radius: 4px;
    background: #a582f9;
    display: block;
  }
  .a4-voice-text {
    font-size: 19px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #ffffff;
  }

  /* ===================== ACT 5: LIVING 6-SHAPE OUTRO ===================== */
  #act5 {
    background:
      radial-gradient(640px 440px at 50% 34%, rgba(136, 92, 245, ${isDark ? '0.24' : '0.13'}) 0%, transparent 72%),
      radial-gradient(440px 320px at 20% 72%, rgba(79, 187, 168, ${isDark ? '0.14' : '0.09'}) 0%, transparent 72%),
      var(--bg);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 26px;
    padding: 40px 64px;
  }
  .a5-parade {
    position: relative;
    z-index: 3;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    gap: 34px;
    height: 152px;
  }
  .a5-pet-col { display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .a5-pet-slot { width: 100px; height: 100px; display: grid; place-items: center; transform-origin: 50% 84%; }
  .a5-pet-slot svg { filter: drop-shadow(0 16px 22px rgba(0, 0, 0, ${isDark ? '0.48' : '0.18'})); }
  .a5-pet-shadow {
    width: 66px;
    height: 11px;
    border-radius: 50%;
    background: radial-gradient(ellipse at center, rgba(0, 0, 0, ${isDark ? '0.52' : '0.20'}) 0%, transparent 74%);
  }
  .a5-brand-block {
    position: relative;
    z-index: 3;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 12px;
  }
  .a5-lockup { display: inline-flex; align-items: center; gap: 14px; }
  .a5-brand-text { font-size: 54px; font-weight: 850; letter-spacing: -0.045em; color: var(--ink); line-height: 1; }
  .a5-brand-en { font-size: 26px; font-weight: 650; color: var(--muted); padding-top: 8px; }
  .a5-tagline { margin: 0; font-size: 22px; font-weight: 550; color: var(--body); letter-spacing: -0.02em; }
  .a5-cta-row { position: relative; z-index: 3; display: flex; align-items: center; gap: 14px; }
  .a5-btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    height: 56px;
    padding: 0 30px;
    border-radius: 9999px;
    background: var(--btn-bg);
    color: var(--btn-fg);
    font-size: 19px;
    font-weight: 800;
    letter-spacing: -0.025em;
  }
  .a5-trial-badge {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    height: 56px;
    padding: 0 24px;
    border-radius: 9999px;
    background: var(--done-bg);
    border: 1.5px solid var(--done-border);
    color: var(--done-fg);
    font-size: 18px;
    font-weight: 750;
  }
  .a5-url { position: relative; z-index: 3; font-size: 15px; font-weight: 600; color: var(--muted); }

  /* ===================== POSTER OVERLAY MODE ===================== */
  #posterMode {
    position: absolute;
    inset: 0;
    width: 1280px;
    height: 720px;
    display: none;
    background:
      radial-gradient(700px 500px at 50% 42%, rgba(136, 92, 245, ${isDark ? '0.26' : '0.14'}) 0%, rgba(79, 187, 168, ${isDark ? '0.08' : '0.06'}) 46%, transparent 74%),
      var(--bg);
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 24px;
    padding: 44px 64px;
  }
  .pm-squad { position: relative; z-index: 3; display: flex; align-items: flex-end; justify-content: center; gap: 28px; }
  .pm-title {
    position: relative;
    z-index: 3;
    margin: 0;
    text-align: center;
    font-size: 54px;
    font-weight: 850;
    line-height: 1.14;
    letter-spacing: -0.045em;
    color: var(--ink);
  }
  .pm-title span {
    background: var(--grad-title);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .pm-pills { position: relative; z-index: 3; display: flex; gap: 12px; flex-wrap: wrap; justify-content: center; }
  .pm-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 10px 18px;
    border-radius: 9999px;
    background: var(--pill-bg);
    border: 1px solid var(--pill-border);
    font-size: 15px;
    font-weight: 650;
    color: var(--pill-fg);
    box-shadow: ${isDark ? 'none' : '0 4px 12px rgba(10, 10, 10, 0.05)'};
  }
</style>
</head>
<body>
<div id="stage">
  <!-- ACT 1: MEET YOGI & CLEAN SIDE PANEL -->
  <section class="act" id="act1">
    <div class="dots"></div>
    <div class="a1-left">
      <div class="a1-hero-wrap">
        <svg class="a1-spark" id="a1Spark1" style="right:-36px;top:10px" width="24" height="24" viewBox="0 0 28 28" fill="none">
          <path d="M14 2 L16.4 11.6 L26 14 L16.4 16.4 L14 26 L11.6 16.4 L2 14 L11.6 11.6 Z" fill="#c4b5fd"/>
        </svg>
        <svg class="a1-spark" id="a1Spark2" style="left:-36px;bottom:20px" width="16" height="16" viewBox="0 0 28 28" fill="none">
          <path d="M14 2 L16.4 11.6 L26 14 L16.4 16.4 L14 26 L11.6 16.4 L2 14 L11.6 11.6 Z" fill="#4fbba8"/>
        </svg>
        <div class="a1-char-slot" id="a1HeroChar"></div>
        <div class="a1-shadow" id="a1Shadow"></div>
      </div>
      <div class="a1-pill" id="a1SubPill">
        <i class="dot-glow" style="background:#885cf5;box-shadow:0 0 10px #885cf5"></i>
        <span>${t.a1Pill}</span>
      </div>
      <h1 class="a1-title">
        <span class="line" id="a1Line1">${t.a1Line1}</span>
        <span class="line grad" id="a1Line2">${t.a1Line2}</span>
      </h1>
    </div>

    <div class="a1-sidepanel" id="a1SidePanel">
      <div class="sp-top">
        <div class="sp-brand">
          <div id="a1MiniAvatar"></div>
          <span>${t.spHeaderTitle}</span>
        </div>
        <span class="sp-badge">${t.spHeaderBadge}</span>
      </div>
      <div class="sp-center">
        <div id="a1PanelHero"></div>
        <div class="sp-greet">${t.spGreeting}</div>
        <div class="sp-chips">
          <div class="sp-chip"><span>${t.spChips[0]}</span><span>→</span></div>
          <div class="sp-chip"><span>${t.spChips[1]}</span><span>→</span></div>
          <div class="sp-chip"><span>${t.spChips[2]}</span><span>→</span></div>
        </div>
      </div>
      <div class="sp-composer">
        <span>${t.spInput}</span>
        <span class="sp-send">↑</span>
      </div>
    </div>
  </section>

  <!-- ACT 2: HEYCLICKY SMOOTH CURSOR & PER-TASK TAB GROUPS -->
  <section class="act" id="act2">
    <div class="dots"></div>
    <div class="act-head" id="a2Head">
      <div class="eyebrow">
        <i class="dot-glow" style="background:#885cf5"></i>
        <span>${t.a2Eyebrow}</span>
      </div>
      <h2 class="act-h2">${t.a2Title}</h2>
    </div>

    <div class="a2-browser" id="a2Browser">
      <div class="a2-tabstrip">
        <span class="a2-lights">
          <i style="background:#ff5f57"></i>
          <i style="background:#febc2e"></i>
          <i style="background:#28c840"></i>
        </span>
        <div class="a2-tab-plain">
          <span style="width:8px;height:8px;border-radius:3px;background:#885cf5"></span>
          <span>${t.a2TabActive}</span>
        </div>
        <div class="a2-group">
          <span class="a2-group-pill" style="background:#885cf5">${t.a2Group1}</span>
          <div class="a2-group-tab"><span>${t.a2TabSub1}</span></div>
          <div class="a2-group-line" style="background:#885cf5"></div>
        </div>
        <div class="a2-group">
          <span class="a2-group-pill" style="background:#4fbba8">${t.a2Group2}</span>
          <div class="a2-group-tab"><span>${t.a2TabSub2}</span></div>
          <div class="a2-group-line" style="background:#4fbba8"></div>
        </div>
      </div>

      <div class="a2-canvas">
        <div class="a2-status-pill" id="a2StatusPill">
          <i class="dot-glow" style="background:#885cf5;box-shadow:0 0 8px #885cf5"></i>
          <span>${t.a2StatusPill}</span>
          <span style="opacity:0.55;font-size:12px">×</span>
        </div>

        <div class="a2-page-row">
          <div class="a2-page-copy">
            <div class="a2-page-kicker">${t.a2PageKicker}</div>
            <h3>${t.a2PageH3}</h3>
            <p>${t.a2PageP}</p>
          </div>
          <div class="a2-target-btn" id="a2TargetBtn">${t.a2BtnLabel}</div>
        </div>

        <div class="a2-bottom-composer">
          <span>${t.a2ComposerPlaceholder}</span>
          <span style="color:var(--done-fg);font-weight:700">✓ 0% overlap</span>
        </div>

        <svg class="a2-trail-svg" viewBox="0 0 1080 438" fill="none">
          <path id="a2TrailPath" d="M 180 280 C 380 120, 650 320, 860 195" stroke="#885cf5" stroke-opacity="0.45" stroke-width="3" stroke-dasharray="6 6" stroke-linecap="round"/>
        </svg>
        <div class="a2-ripple" id="a2Ripple" style="left:835px;top:172px;opacity:0"></div>
        <div class="a2-cursor" id="a2Cursor"></div>
      </div>
    </div>
  </section>

  <!-- ACT 3: ENCRYPTED YOGI VAULT & BACKGROUND RUNS -->
  <section class="act" id="act3">
    <div class="dots"></div>
    <div class="act-head" id="a3Head">
      <div class="eyebrow">
        <i class="dot-glow" style="background:#4fbba8"></i>
        <span>${t.a3Eyebrow}</span>
      </div>
      <h2 class="act-h2">${t.a3Title}</h2>
    </div>

    <div class="a3-grid">
      <div class="a3-panel" id="a3VaultPanel">
        <div class="a3-panel-head">
          <span class="a3-panel-title">🔐 ${t.a3VaultTitle}</span>
          <span class="a3-lock-badge">${t.a3VaultBadge}</span>
        </div>
        <div class="a3-vault-card">
          <div class="a3-vault-row">
            <span>${t.a3VaultDomain}</span>
            <span style="color:var(--muted)">${t.a3VaultUser}</span>
          </div>
          <div class="a3-vault-row">
            <span class="a3-vault-dots">••••••••••••</span>
            <span id="a3VaultStatus" style="color:var(--done-fg);font-size:13px">${t.a3VaultFilled}</span>
          </div>
        </div>
        <div class="a3-vault-foot">
          <i class="dot-glow" style="background:#00c853"></i>
          <span>${t.a3VaultNote}</span>
        </div>
      </div>

      <div class="a3-panel" id="a3BgPanel">
        <div class="a3-bg-box">
          <div style="display:flex;align-items:center;justify-content:space-between;font-size:14.5px;font-weight:700">
            <span id="a3ChipLabel">${t.a3BgLabelRun}</span>
            <span id="a3ChipPct" style="color:#4fbba8;font-variant-numeric:tabular-nums">25%</span>
          </div>
          <div class="a3-bar-track">
            <div class="a3-bar-fill" id="a3BarFill" style="width:25%"></div>
          </div>
        </div>

        <div class="a3-notif-card" id="a3Notif">
          <div class="a3-notif-icon">
            <div id="a3NotifChar"></div>
            <span class="a3-notif-check">✓</span>
          </div>
          <div style="flex:1;min-width:0">
            <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:750">
              <span>${t.a3NotifTitle}</span>
              <span style="font-size:12px;color:var(--muted)">${t.a3NotifTime}</span>
            </div>
            <div style="font-size:13.5px;color:var(--body);margin-top:3px">${t.a3NotifMsg}</div>
            <div style="font-size:12px;font-weight:700;color:#4fbba8;margin-top:4px">${t.a3NotifCta}</div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- ACT 4: VOICE PICKER ORB, CANVAS & ARTIFACTS -->
  <section class="act" id="act4">
    <div class="dots"></div>
    <div class="act-head" id="a4Head">
      <div class="eyebrow">
        <i class="dot-glow" style="background:#885cf5"></i>
        <span>${t.a4Eyebrow}</span>
      </div>
      <h2 class="act-h2">${t.a4Title}</h2>
    </div>

    <div class="a4-workspace">
      <div class="a4-canvas-card" id="a4CanvasCard">
        <div class="a4-card-head">
          <span class="a4-eq-pill">y = x³ − 3x</span>
          <span class="a4-tool-tag">draw_canvas · annotate</span>
        </div>
        <div class="a4-board">
          <svg id="a4Svg" width="100%" height="100%" viewBox="0 0 640 356" fill="none">
            <g stroke="${isDark ? '#ffffff' : '#131211'}" stroke-opacity="0.06" stroke-width="1">
              <line x1="88" y1="0" x2="88" y2="356"/>
              <line x1="166" y1="0" x2="166" y2="356"/>
              <line x1="244" y1="0" x2="244" y2="356"/>
              <line x1="396" y1="0" x2="396" y2="356"/>
              <line x1="474" y1="0" x2="474" y2="356"/>
              <line x1="552" y1="0" x2="552" y2="356"/>
              <line x1="0" y1="58" x2="640" y2="58"/>
              <line x1="0" y1="118" x2="640" y2="118"/>
              <line x1="0" y1="238" x2="640" y2="238"/>
              <line x1="0" y1="298" x2="640" y2="298"/>
            </g>
            <g stroke="${isDark ? '#ffffff' : '#131211'}" stroke-opacity="0.28" stroke-width="1.6">
              <line x1="24" y1="178" x2="616" y2="178"/>
              <line x1="320" y1="16" x2="320" y2="340"/>
            </g>
            <path id="a4CurveGlow" stroke="#885cf5" stroke-opacity="0.28" stroke-width="12" stroke-linecap="round" fill="none"/>
            <path id="a4CurvePath" stroke="#885cf5" stroke-width="4.5" stroke-linecap="round" fill="none"/>
            <g id="a4Highlight" opacity="0">
              <circle cx="242" cy="98" r="18" stroke="#ef4444" stroke-width="2.8" fill="rgba(239,68,68,0.14)"/>
              <circle cx="242" cy="98" r="5" fill="#ef4444"/>
              <rect x="112" y="54" width="116" height="30" rx="15" fill="#ef4444"/>
              <text x="170" y="73" text-anchor="middle" fill="#ffffff" font-size="12.5" font-weight="700">${t.a4MaxLabel}</text>
            </g>
          </svg>
          <div class="a4-cursor-wrap" id="a4YogiCursor"></div>
        </div>
      </div>

      <div class="a4-right-col">
        <div class="a4-voice-modal" id="a4VoiceModal">
          <span style="font-size:12.5px;font-weight:700;color:var(--muted)">${t.a4VoiceHeader}</span>
          <div class="a4-orb-stage">
            <div class="a4-orb-glow" id="a4OrbGlow"></div>
            <svg id="a4OrbSvg" width="112" height="112" viewBox="0 0 112 112" fill="none"></svg>
          </div>
          <div>
            <div style="font-size:19px;font-weight:800;letter-spacing:-0.02em">${t.a4VoiceName}</div>
            <div style="font-size:12.5px;color:var(--muted);margin-top:2px">${t.a4VoiceSub}</div>
          </div>
          <div class="a4-dots-row">
            <i class="active"></i>
            <i style="width:6px"></i>
            <i style="width:6px"></i>
            <i style="width:6px"></i>
            <i style="width:6px"></i>
          </div>
          <div class="a4-voice-cta">${t.a4VoiceBtn}</div>
        </div>

        <div class="a4-art-card" id="a4XlsxCard">
          <div class="a4-xlsx-icon">.xlsx</div>
          <div style="min-width:0">
            <div style="font-size:14.5px;font-weight:750">${t.a4XlsxName}</div>
            <div style="font-size:12px;font-weight:600;color:var(--done-fg);margin-top:2px">${t.a4XlsxSub}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="a4-voice-pill" id="a4VoicePill">
      <div id="a4VoiceAvatar" style="display:grid;place-items:center"></div>
      <div class="a4-voice-eq" id="a4VoiceEq">
        <i style="height:10px"></i>
        <i style="height:20px"></i>
        <i style="height:14px"></i>
        <i style="height:22px"></i>
        <i style="height:12px"></i>
      </div>
      <span class="a4-voice-text">${t.a4VoiceSubPill}</span>
    </div>
  </section>

  <!-- ACT 5: LIVING 6-SHAPE OUTRO -->
  <section class="act" id="act5">
    <div class="dots"></div>
    <div class="a5-parade" id="a5Parade">
      <div class="a5-pet-col"><div class="a5-pet-slot" id="a5Pet0"></div><div class="a5-pet-shadow" id="a5Sh0"></div></div>
      <div class="a5-pet-col"><div class="a5-pet-slot" id="a5Pet1"></div><div class="a5-pet-shadow" id="a5Sh1"></div></div>
      <div class="a5-pet-col"><div class="a5-pet-slot" id="a5Pet2"></div><div class="a5-pet-shadow" id="a5Sh2"></div></div>
      <div class="a5-pet-col"><div class="a5-pet-slot" id="a5Pet3"></div><div class="a5-pet-shadow" id="a5Sh3"></div></div>
      <div class="a5-pet-col"><div class="a5-pet-slot" id="a5Pet4"></div><div class="a5-pet-shadow" id="a5Sh4"></div></div>
      <div class="a5-pet-col"><div class="a5-pet-slot" id="a5Pet5"></div><div class="a5-pet-shadow" id="a5Sh5"></div></div>
    </div>

    <div class="a5-brand-block" id="a5Brand">
      <div class="a5-lockup">
        <div id="a5LogoMark"></div>
        <span class="a5-brand-text">${lang === 'ko' ? '요기' : 'Yogi'}</span>
        <span class="a5-brand-en">${lang === 'ko' ? 'Yogi v2.7' : 'v2.7'}</span>
      </div>
      <p class="a5-tagline">${t.a5Tagline}</p>
    </div>

    <div class="a5-cta-row" id="a5Cta">
      <div class="a5-btn-primary">
        <span>${t.a5Cta}</span>
        <span style="font-size:20px;line-height:1">→</span>
      </div>
      <div class="a5-trial-badge">
        <i class="dot-glow" style="background:#00c853;box-shadow:0 0 10px #00c853"></i>
        <span>${t.a5Trial}</span>
      </div>
    </div>

    <div class="a5-url" id="a5Url">yogi-yogi.vercel.app</div>
  </section>

  <!-- POSTER MODE -->
  <section id="posterMode">
    <div class="dots"></div>
    <div class="eyebrow" style="position:relative;z-index:3">
      <i class="dot-glow" style="background:#885cf5;box-shadow:0 0 10px #885cf5"></i>
      <span>${t.eyebrowPoster}</span>
    </div>
    <div class="pm-squad" id="pmSquad"></div>
    <h1 class="pm-title">${t.posterLine1}<br><span>${t.posterLine2}</span></h1>
    <div class="pm-pills">
      <span class="pm-pill"><i class="dot-glow" style="background:#885cf5"></i>${t.posterPills[0]}</span>
      <span class="pm-pill"><i class="dot-glow" style="background:#4fbba8"></i>${t.posterPills[1]}</span>
      <span class="pm-pill"><i class="dot-glow" style="background:#f97316"></i>${t.posterPills[2]}</span>
    </div>
  </section>
</div>

<script>
(() => {
  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, u) => a + (b - a) * u;
  const invLerp = (a, b, v) => clamp((v - a) / (b - a));
  const easeOutCubic = (u) => 1 - Math.pow(1 - clamp(u), 3);
  const easeInOutCubic = (u) => {
    const x = clamp(u);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  };
  const easeOutBack = (u, s = 1.7) => {
    const x = clamp(u) - 1;
    return 1 + (s + 1) * x * x * x + s * x * x;
  };
  function spring(elapsed, stiffness = 220, damping = 18) {
    if (elapsed <= 0) return 0;
    const w0 = Math.sqrt(stiffness);
    const zeta = damping / (2 * w0);
    if (zeta < 1) {
      const wd = w0 * Math.sqrt(1 - zeta * zeta);
      return 1 - Math.exp(-zeta * w0 * elapsed) * (Math.cos(wd * elapsed) + (zeta * w0 / wd) * Math.sin(wd * elapsed));
    }
    return 1 - Math.exp(-w0 * elapsed) * (1 + w0 * elapsed);
  }
  function blinkScale(t, blinkTimes) {
    let minScale = 1;
    for (const bt of blinkTimes) {
      const dt = Math.abs(t - bt);
      if (dt < 0.085) {
        const u = dt / 0.085;
        const s = 0.08 + 0.92 * (u * u);
        if (s < minScale) minScale = s;
      }
    }
    return minScale;
  }
  function interpolateKeyframes(t, frames) {
    if (t <= frames[0].t) return { x: frames[0].x, y: frames[0].y };
    for (let i = 0; i < frames.length - 1; i++) {
      const a = frames[i], b = frames[i + 1];
      if (t <= b.t) {
        const u = easeInOutCubic((t - a.t) / (b.t - a.t));
        return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u) };
      }
    }
    const last = frames[frames.length - 1];
    return { x: last.x, y: last.y };
  }

  let gradSeq = 0;
  function hexToRgb(hex) {
    return { r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) };
  }
  function mixHex(hex, targetHex, ratio) {
    const a = hexToRgb(hex), b = hexToRgb(targetHex);
    const ch = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return '#' + ch(a.r + (b.r - a.r) * ratio) + ch(a.g + (b.g - a.g) * ratio) + ch(a.b + (b.b - a.b) * ratio);
  }
  function hexLum(hex) {
    const { r, g, b } = hexToRgb(hex);
    const lin = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }
  function getEyeAnchor(shape) {
    if (shape === 'cursor') return { cxL: 11.6, cxR: 15.8, cy: 13.0 };
    if (shape === 'dome') return { cxL: 12.5, cxR: 19.5, cy: 15.4 };
    if (shape === 'bean') return { cxL: 12.6, cxR: 19.4, cy: 15.8 };
    return { cxL: 12.6, cxR: 19.4, cy: 16.0 };
  }
  function buildPetSvg({ shape = 'cursor', color = '#885cf5', eyes = 'classic', accessory = 'none', size = 84, idPrefix = 'p' }) {
    const uid = idPrefix + '_' + (++gradSeq);
    const topCol = mixHex(color, '#ffffff', 0.18);
    const botCol = mixHex(color, '#000000', 0.15);
    const eyeFill = hexLum(color) >= 0.26 ? '#131211' : '#ffffff';
    const { cxL, cxR, cy } = getEyeAnchor(shape);

    let body = '';
    if (shape === 'orb') {
      body = '<circle cx="16" cy="16" r="13.4" fill="' + color + '" opacity="0.16"/>' +
             '<circle cx="16" cy="16" r="11.4" fill="url(#g_' + uid + ')"/><circle cx="16" cy="16" r="11.4" fill="url(#s_' + uid + ')"/>';
    } else if (shape === 'clover') {
      const d = 'M 16 4.2 C 19.8 4.2 21.8 7.6 20.6 10.6 C 23.8 9.6 27.8 11.4 27.8 15.6 C 27.8 19.6 24.6 21.8 21.4 20.8 C 22.6 24.0 20.4 27.8 16 27.8 C 11.6 27.8 9.4 24.0 10.6 20.8 C 7.4 21.8 4.2 19.6 4.2 15.6 C 4.2 11.4 8.2 9.6 11.4 10.6 C 10.2 7.6 12.2 4.2 16 4.2 Z';
      body = '<path d="' + d + '" fill="url(#g_' + uid + ')"/><path d="' + d + '" fill="url(#s_' + uid + ')"/>';
    } else if (shape === 'bean') {
      const d = 'M 16.2 5.4 C 22.8 5.2 27.4 9.2 27.4 15.8 C 27.4 22.6 22.8 26.8 16.0 26.8 C 11.6 26.8 9.2 24.8 7.0 22.6 C 4.8 20.4 4.2 17.8 4.8 14.4 C 5.5 10.0 9.6 5.6 16.2 5.4 Z';
      body = '<path d="' + d + '" fill="url(#g_' + uid + ')"/><path d="' + d + '" fill="url(#s_' + uid + ')"/>';
    } else if (shape === 'squircle') {
      body = '<rect x="4.4" y="4.4" width="23.2" height="23.2" rx="8.6" fill="url(#g_' + uid + ')"/><rect x="4.4" y="4.4" width="23.2" height="23.2" rx="8.6" fill="url(#s_' + uid + ')"/>';
    } else if (shape === 'dome') {
      const d = 'M 5.4 18.6 C 5.4 10.4 10.0 5.4 16 5.4 C 22.0 5.4 26.6 10.4 26.6 18.6 C 26.6 23.4 24.2 26.2 19.8 26.4 L 12.2 26.4 C 7.8 26.2 5.4 23.4 5.4 18.6 Z';
      body = '<path d="' + d + '" fill="url(#g_' + uid + ')"/><path d="' + d + '" fill="url(#s_' + uid + ')"/>';
    } else {
      const d = 'M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z';
      body = '<path d="' + d + '" fill="url(#g_' + uid + ')"/><path d="' + d + '" fill="url(#s_' + uid + ')"/>';
    }

    let eyeInner = '';
    if (eyes === 'happy') {
      eyeInner = '<path d="M ' + (cxL - 2) + ' ' + (cy + 0.8) + ' Q ' + cxL + ' ' + (cy - 2.3) + ' ' + (cxL + 2) + ' ' + (cy + 0.8) + '" stroke="' + eyeFill + '" stroke-width="1.95" stroke-linecap="round" fill="none"/>' +
                 '<path d="M ' + (cxR - 2) + ' ' + (cy + 0.8) + ' Q ' + cxR + ' ' + (cy - 2.3) + ' ' + (cxR + 2) + ' ' + (cy + 0.8) + '" stroke="' + eyeFill + '" stroke-width="1.95" stroke-linecap="round" fill="none"/>';
    } else if (eyes === 'wink') {
      eyeInner = '<rect x="' + (cxL - 1.1) + '" y="' + (cy - 2.2) + '" width="2.2" height="4.4" rx="1.1" fill="' + eyeFill + '"/>' +
                 '<path d="M ' + (cxR - 2) + ' ' + (cy + 0.3) + ' Q ' + cxR + ' ' + (cy - 1.8) + ' ' + (cxR + 2) + ' ' + (cy + 0.3) + '" stroke="' + eyeFill + '" stroke-width="1.95" stroke-linecap="round" fill="none"/>';
    } else if (eyes === 'star') {
      eyeInner = '<path d="M ' + cxL + ' ' + (cy - 2.5) + ' L ' + (cxL + 0.72) + ' ' + (cy - 0.72) + ' L ' + (cxL + 2.5) + ' ' + cy + ' L ' + (cxL + 0.72) + ' ' + (cy + 0.72) + ' L ' + cxL + ' ' + (cy + 2.5) + ' L ' + (cxL - 0.72) + ' ' + (cy + 0.72) + ' L ' + (cxL - 2.5) + ' ' + cy + ' L ' + (cxL - 0.72) + ' ' + (cy - 0.72) + ' Z" fill="' + eyeFill + '"/>' +
                 '<path d="M ' + cxR + ' ' + (cy - 2.5) + ' L ' + (cxR + 0.72) + ' ' + (cy - 0.72) + ' L ' + (cxR + 2.5) + ' ' + cy + ' L ' + (cxR + 0.72) + ' ' + (cy + 0.72) + ' L ' + cxR + ' ' + (cy + 2.5) + ' L ' + (cxR - 0.72) + ' ' + (cy + 0.72) + ' L ' + (cxR - 2.5) + ' ' + cy + ' L ' + (cxR - 0.72) + ' ' + (cy - 0.72) + ' Z" fill="' + eyeFill + '"/>';
    } else {
      eyeInner = '<rect x="' + (cxL - 1.15) + '" y="' + (cy - 2.3) + '" width="2.3" height="4.6" rx="1.15" fill="' + eyeFill + '"/>' +
                 '<rect x="' + (cxR - 1.15) + '" y="' + (cy - 2.3) + '" width="2.3" height="4.6" rx="1.15" fill="' + eyeFill + '"/>';
    }

    let glasses = '';
    if (accessory === 'glasses') {
      const r = shape === 'cursor' ? 2.0 : 2.7;
      const bridge = cxR - r > cxL + r
        ? '<line x1="' + (cxL + r).toFixed(2) + '" y1="' + cy + '" x2="' + (cxR - r).toFixed(2) + '" y2="' + cy + '" stroke="#131211" stroke-width="1.35"/>'
        : '';
      glasses = '<circle cx="' + cxL + '" cy="' + cy + '" r="' + r + '" stroke="#131211" stroke-width="1.35" fill="rgba(255,255,255,0.18)"/>' +
                '<circle cx="' + cxR + '" cy="' + cy + '" r="' + r + '" stroke="#131211" stroke-width="1.35" fill="rgba(255,255,255,0.18)"/>' + bridge;
    }

    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 32 32" fill="none">' +
      '<defs>' +
      '<linearGradient id="g_' + uid + '" x1="15%" y1="10%" x2="85%" y2="92%">' +
        '<stop offset="0%" stop-color="' + topCol + '"/>' +
        '<stop offset="55%" stop-color="' + color + '"/>' +
        '<stop offset="100%" stop-color="' + botCol + '"/>' +
      '</linearGradient>' +
      '<radialGradient id="s_' + uid + '" cx="32%" cy="24%" r="54%">' +
        '<stop offset="0%" stop-color="#ffffff" stop-opacity="0.32"/>' +
        '<stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>' +
      '</radialGradient>' +
      '</defs>' +
      body +
      '<g class="pet-gaze">' +
        '<g class="pet-eyes" style="transform-box:fill-box;transform-origin:center">' + eyeInner + '</g>' +
        glasses +
      '</g>' +
      '</svg>';
  }

  function setPetFace(container, gx, gy, blinkY = 1) {
    const gaze = container.querySelector('.pet-gaze');
    const eyes = container.querySelector('.pet-eyes');
    if (gaze) gaze.setAttribute('transform', 'translate(' + gx.toFixed(2) + ' ' + gy.toFixed(2) + ')');
    if (eyes) eyes.style.transform = 'scaleY(' + blinkY.toFixed(3) + ')';
  }

  // Mount Characters
  const a1HeroChar = document.getElementById('a1HeroChar');
  a1HeroChar.innerHTML = buildPetSvg({ shape: 'cursor', color: '#885cf5', eyes: 'classic', size: 142, idPrefix: 'a1' });
  document.getElementById('a1MiniAvatar').innerHTML = buildPetSvg({ shape: 'cursor', color: '#885cf5', eyes: 'classic', size: 26, idPrefix: 'a1m' });
  document.getElementById('a1PanelHero').innerHTML = buildPetSvg({ shape: 'cursor', color: '#885cf5', eyes: 'happy', size: 68, idPrefix: 'a1p' });

  const a2Cursor = document.getElementById('a2Cursor');
  a2Cursor.innerHTML = buildPetSvg({ shape: 'cursor', color: '#885cf5', eyes: 'classic', size: 58, idPrefix: 'a2c' });
  const a2TrailPath = document.getElementById('a2TrailPath');
  const a2TrailLen = a2TrailPath.getTotalLength();

  const a3NotifChar = document.getElementById('a3NotifChar');
  a3NotifChar.innerHTML = buildPetSvg({ shape: 'clover', color: '#4fbba8', eyes: 'happy', size: 34, idPrefix: 'a3n' });

  const a4YogiCursor = document.getElementById('a4YogiCursor');
  a4YogiCursor.innerHTML = buildPetSvg({ shape: 'cursor', color: '#885cf5', eyes: 'classic', size: 52, idPrefix: 'a4c' });
  document.getElementById('a4VoiceAvatar').innerHTML = buildPetSvg({ shape: 'cursor', color: '#885cf5', eyes: 'happy', size: 30, idPrefix: 'a4v' });

  // Antigravity Voice Picker Dotted-Particle Orb
  const orbSvg = document.getElementById('a4OrbSvg');
  const orbDots = [];
  for (let ring = 0; ring < 4; ring++) {
    const r = 14 + ring * 10;
    const count = 8 + ring * 6;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('r', ring === 0 ? '2.4' : '1.9');
      dot.setAttribute('fill', ring % 2 === 0 ? '#885cf5' : '#c4b5fd');
      orbSvg.appendChild(dot);
      orbDots.push({ el: dot, baseR: r, ang, ring });
    }
  }

  // Cubic curve y = x^3 - 3x
  const CURVE_PTS = [];
  for (let i = 0; i <= 120; i++) {
    const u = i / 120;
    const xVal = lerp(-2.1, 2.1, u);
    const yVal = xVal * xVal * xVal - 3 * xVal;
    CURVE_PTS.push({ x: 320 + xVal * 78, y: 178 - yVal * 40 });
  }
  const curveD = CURVE_PTS.map((p, idx) => (idx === 0 ? 'M ' : 'L ') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' ');
  const a4CurvePath = document.getElementById('a4CurvePath');
  const a4CurveGlow = document.getElementById('a4CurveGlow');
  a4CurvePath.setAttribute('d', curveD);
  a4CurveGlow.setAttribute('d', curveD);
  const curveTotalLen = a4CurvePath.getTotalLength();
  a4CurvePath.style.strokeDasharray = curveTotalLen.toFixed(1);
  a4CurveGlow.style.strokeDasharray = curveTotalLen.toFixed(1);

  const ALL_SIX = [
    { shape: 'cursor', color: '#885cf5', eyes: 'classic', accessory: 'none' },
    { shape: 'orb', color: '#ef4444', eyes: 'star', accessory: 'none' },
    { shape: 'clover', color: '#4fbba8', eyes: 'happy', accessory: 'none' },
    { shape: 'bean', color: '#f97316', eyes: 'wink', accessory: 'none' },
    { shape: 'squircle', color: '#4080ff', eyes: 'classic', accessory: 'glasses' },
    { shape: 'dome', color: '#f59e0b', eyes: 'classic', accessory: 'none' },
  ];
  const a5PetSlots = [];
  ALL_SIX.forEach((spec, i) => {
    const slot = document.getElementById('a5Pet' + i);
    slot.innerHTML = buildPetSvg({ ...spec, size: 92, idPrefix: 'a5_' + i });
    a5PetSlots.push(slot);
  });
  document.getElementById('a5LogoMark').innerHTML = buildPetSvg({ shape: 'cursor', color: '#885cf5', eyes: 'classic', size: 54, idPrefix: 'a5logo' });

  const pmSquad = document.getElementById('pmSquad');
  const POSTER_ORDER = [
    { shape: 'orb', color: '#ef4444', eyes: 'star', size: 84, dy: 12 },
    { shape: 'clover', color: '#4fbba8', eyes: 'happy', size: 94, dy: 4 },
    { shape: 'cursor', color: '#885cf5', eyes: 'classic', size: 142, dy: -8, glow: true },
    { shape: 'squircle', color: '#4080ff', eyes: 'classic', accessory: 'glasses', size: 94, dy: 4 },
    { shape: 'bean', color: '#f97316', eyes: 'wink', size: 84, dy: 12 },
    { shape: 'dome', color: '#f59e0b', eyes: 'classic', size: 80, dy: 16 },
  ];
  POSTER_ORDER.forEach((item, i) => {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;transform:translateY(' + item.dy + 'px)';
    const svgHtml = buildPetSvg({ ...item, idPrefix: 'pm' + i });
    wrap.innerHTML = '<div style="filter:' + (item.glow ? 'drop-shadow(0 18px 26px rgba(0,0,0,0.28)) drop-shadow(0 0 28px rgba(136,92,245,0.40))' : 'drop-shadow(0 12px 18px rgba(0,0,0,0.22))') + '">' + svgHtml + '</div>' +
      '<div style="width:' + Math.round(item.size * 0.60) + 'px;height:10px;border-radius:50%;background:radial-gradient(ellipse at center,rgba(0,0,0,0.28),transparent 72%)"></div>';
    pmSquad.appendChild(wrap);
  });

  const actEls = [1, 2, 3, 4, 5].map((n) => document.getElementById('act' + n));
  const posterEl = document.getElementById('posterMode');

  window.__renderFrame = function renderFrame(t) {
    posterEl.style.display = 'none';

    const op1 = 1 - easeInOutCubic(invLerp(2.35, 2.65, t));
    const op2 = easeInOutCubic(invLerp(2.35, 2.65, t)) * (1 - easeInOutCubic(invLerp(5.35, 5.65, t)));
    const op3 = easeInOutCubic(invLerp(5.35, 5.65, t)) * (1 - easeInOutCubic(invLerp(8.35, 8.65, t)));
    const op4 = easeInOutCubic(invLerp(8.35, 8.65, t)) * (1 - easeInOutCubic(invLerp(12.35, 12.65, t)));
    const op5 = easeInOutCubic(invLerp(12.35, 12.65, t));
    [op1, op2, op3, op4, op5].forEach((op, idx) => {
      actEls[idx].style.opacity = op.toFixed(4);
      actEls[idx].style.display = op > 0.001 ? 'flex' : 'none';
    });

    // ACT 1
    if (op1 > 0.001) {
      let y = 0, sx = 1, sy = 1, rot = 0;
      if (t < 0.36) {
        const u = t / 0.36;
        y = lerp(-120, 0, u * u);
        sx = lerp(0.88, 0.94, u);
        sy = lerp(1.14, 1.08, u);
        rot = lerp(-8, -2, u);
      } else if (t < 0.56) {
        const u = (t - 0.36) / 0.20;
        const squash = Math.sin(u * Math.PI);
        sx = 1 + 0.22 * squash;
        sy = 1 - 0.20 * squash;
        y = 3 * squash;
      } else {
        const micro = t >= 1.75 && t <= 2.15 ? Math.sin(((t - 1.75) / 0.40) * Math.PI) : 0;
        y = Math.sin((t - 0.56) * 3.2) * 5 - micro * 16;
        sx = 1 - micro * 0.05;
        sy = 1 + micro * 0.07;
        rot = Math.sin((t - 0.56) * 2.4) * 2.2;
      }
      a1HeroChar.style.transform = 'translateY(' + y.toFixed(2) + 'px) scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ') rotate(' + rot.toFixed(2) + 'deg)';
      const shadowScale = clamp(1 - (-y / 160), 0.5, 1.15);
      document.getElementById('a1Shadow').style.transform = 'scaleX(' + (shadowScale * sx).toFixed(3) + ')';
      const gaze1 = interpolateKeyframes(t, [{ t: 0, x: 0, y: -0.4 }, { t: 0.9, x: 1.0, y: 0.3 }, { t: 1.7, x: 0.2, y: 0.2 }]);
      setPetFace(a1HeroChar, gaze1.x, gaze1.y, blinkScale(t, [0.90, 1.60]));

      const sp1 = easeOutBack(invLerp(0.35, 0.85, t));
      const sp2 = easeOutBack(invLerp(0.50, 1.00, t));
      document.getElementById('a1Spark1').style.transform = 'scale(' + Math.max(0, sp1).toFixed(3) + ') rotate(' + (t * 36).toFixed(1) + 'deg)';
      document.getElementById('a1Spark2').style.transform = 'scale(' + Math.max(0, sp2).toFixed(3) + ') rotate(' + (-t * 28).toFixed(1) + 'deg)';

      const pSp = easeOutCubic(invLerp(0.25, 0.82, t));
      const spEl = document.getElementById('a1SidePanel');
      spEl.style.opacity = pSp.toFixed(3);
      spEl.style.transform = 'translateX(' + lerp(44, 0, pSp).toFixed(1) + 'px)';
    }

    // ACT 2: HeyClicky Smooth Cursor & Per-Task Tab Groups
    if (op2 > 0.001) {
      const lt = Math.max(0, t - 2.45);
      const pHead = easeOutCubic(invLerp(0.0, 0.40, lt));
      const a2Head = document.getElementById('a2Head');
      a2Head.style.opacity = pHead.toFixed(3);
      a2Head.style.transform = 'translateY(' + lerp(16, 0, pHead).toFixed(1) + 'px)';

      const glideU = easeInOutCubic(invLerp(0.45, 1.75, lt));
      const pt = a2TrailPath.getPointAtLength(a2TrailLen * glideU);
      const bounceY = lt > 1.80 ? Math.sin((lt - 1.80) * 5.0) * 3 : 0;
      a2Cursor.style.transform = 'translate(' + (pt.x - 10).toFixed(1) + 'px,' + (pt.y - 8 + bounceY).toFixed(1) + 'px)';
      setPetFace(a2Cursor, lerp(-0.8, 0.9, glideU), 0.2, blinkScale(lt, [1.20, 2.40]));

      const clickU = invLerp(1.75, 2.35, lt);
      const ripple = document.getElementById('a2Ripple');
      ripple.style.opacity = (clickU > 0 && clickU < 1 ? (1 - clickU) * 0.85 : 0).toFixed(3);
      ripple.style.transform = 'scale(' + lerp(0.5, 1.85, easeOutCubic(clickU)).toFixed(3) + ')';

      const btnEl = document.getElementById('a2TargetBtn');
      const press = clickU > 0 && clickU < 0.35 ? Math.sin((clickU / 0.35) * Math.PI) : 0;
      btnEl.style.transform = 'scale(' + (1 - press * 0.06).toFixed(3) + ')';
    }

    // ACT 3: Encrypted Yogi Vault & Background Runs
    if (op3 > 0.001) {
      const lt = Math.max(0, t - 5.45);
      const pHead = easeOutCubic(invLerp(0.0, 0.40, lt));
      document.getElementById('a3Head').style.opacity = pHead.toFixed(3);

      const progU = easeInOutCubic(invLerp(0.45, 1.80, lt));
      const pct = Math.round(lerp(18, 100, progU));
      const isDone = pct >= 100;
      document.getElementById('a3BarFill').style.width = pct + '%';
      document.getElementById('a3ChipPct').textContent = isDone ? '${t.a3DoneText}' : (pct + '%');
      document.getElementById('a3ChipPct').style.color = isDone ? '#00c853' : '#4fbba8';
      document.getElementById('a3ChipLabel').textContent = isDone ? '${t.a3BgLabelDone}' : '${t.a3BgLabelRun}';

      const nS = spring(lt - 1.55, 220, 18);
      const nOp = clamp((lt - 1.55) / 0.24);
      const notif = document.getElementById('a3Notif');
      notif.style.opacity = nOp.toFixed(3);
      notif.style.transform = 'translateY(' + lerp(22, 0, nS).toFixed(1) + 'px)';
    }

    // ACT 4: Voice Picker Orb, Canvas & Artifacts
    if (op4 > 0.001) {
      const lt = Math.max(0, t - 8.50);
      const drawU = easeInOutCubic(invLerp(0.25, 1.85, lt));
      a4CurvePath.style.strokeDashoffset = (curveTotalLen * (1 - drawU)).toFixed(1);
      a4CurveGlow.style.strokeDashoffset = (curveTotalLen * (1 - drawU)).toFixed(1);

      const ptAt = a4CurvePath.getPointAtLength(curveTotalLen * drawU);
      const hopMaxU = easeInOutCubic(invLerp(1.90, 2.38, lt));
      const cx = lerp(ptAt.x, 272, hopMaxU);
      const cy = lerp(ptAt.y, 108, hopMaxU);
      const boardEl = a4YogiCursor.parentElement;
      const bw = boardEl.clientWidth || 640;
      const bh = boardEl.clientHeight || 356;
      a4YogiCursor.style.transform = 'translate(' + ((cx / 640) * bw - 9).toFixed(1) + 'px,' + ((cy / 356) * bh - 8).toFixed(1) + 'px)';
      setPetFace(a4YogiCursor, lerp(0.9, -0.6, hopMaxU), 0.3, blinkScale(lt, [1.45, 2.95]));

      const hlS = spring(lt - 2.05, 260, 18);
      const hlEl = document.getElementById('a4Highlight');
      hlEl.setAttribute('opacity', clamp((lt - 2.05) / 0.25).toFixed(3));
      hlEl.style.transformBox = 'fill-box';
      hlEl.style.transformOrigin = '242px 98px';
      hlEl.style.transform = 'scale(' + Math.max(0.01, hlS).toFixed(3) + ')';

      // Animate Voice Picker dotted orb
      const amp = 1 + 0.14 * Math.sin(lt * 7.5);
      orbDots.forEach((d, idx) => {
        const a = d.ang + lt * (d.ring % 2 === 0 ? 0.55 : -0.42);
        const r = d.baseR * amp + Math.sin(lt * 5 + idx) * 1.4;
        d.el.setAttribute('cx', (56 + Math.cos(a) * r).toFixed(2));
        d.el.setAttribute('cy', (56 + Math.sin(a) * r).toFixed(2));
      });
      document.getElementById('a4OrbGlow').style.transform = 'scale(' + (0.95 + 0.10 * Math.sin(lt * 6)).toFixed(3) + ')';

      const sVoice = spring(lt - 1.50, 240, 18);
      const opVoice = clamp((lt - 1.50) / 0.26);
      const voiceEl = document.getElementById('a4VoicePill');
      voiceEl.style.opacity = opVoice.toFixed(3);
      voiceEl.style.transform = 'translate(-50%, ' + lerp(30, 0, sVoice).toFixed(1) + 'px)';

      document.querySelectorAll('#a4VoiceEq i').forEach((bar, idx) => {
        bar.style.height = (7 + 15 * (0.5 + 0.5 * Math.sin(lt * 11.5 + idx * 1.25))).toFixed(1) + 'px';
      });
    }

    // ACT 5: Outro
    if (op5 > 0.001) {
      const lt = Math.max(0, t - 12.50);
      for (let i = 0; i < 6; i++) {
        const delay = i * 0.085;
        const enterS = spring(lt - delay, 230, 15);
        const op = clamp((lt - delay) / 0.22);
        const wavePhase = Math.max(0, lt - delay - 0.30) * 4.8 - i * 0.55;
        const hopSin = Math.max(0, Math.sin(wavePhase));
        const slot = a5PetSlots[i];
        slot.style.opacity = op.toFixed(3);
        slot.style.transform = 'translateY(' + (lerp(40, 0, enterS) - hopSin * 22).toFixed(1) + 'px) scale(' + (Math.max(0.01, enterS) * (1 - hopSin * 0.07)).toFixed(3) + ',' + (Math.max(0.01, enterS) * (1 + hopSin * 0.09)).toFixed(3) + ')';
        const sh = document.getElementById('a5Sh' + i);
        sh.style.opacity = (op * clamp(1 - hopSin * 0.42, 0.35, 1)).toFixed(3);
        setPetFace(slot, (2.5 - i) * 0.34, 0.85, (i === 0 || i === 4 || i === 5) ? blinkScale(lt, [1.15 + i * 0.12]) : 1);
      }
      const pBrand = easeOutCubic(invLerp(0.28, 0.78, lt));
      document.getElementById('a5Brand').style.opacity = pBrand.toFixed(3);
      const sCta = spring(lt - 0.56, 220, 17);
      const ctaEl = document.getElementById('a5Cta');
      ctaEl.style.opacity = clamp((lt - 0.56) / 0.28).toFixed(3);
      ctaEl.style.transform = 'translateY(' + lerp(20, 0, sCta).toFixed(1) + 'px)';
      document.getElementById('a5Url').style.opacity = easeOutCubic(invLerp(0.80, 1.20, lt)).toFixed(3);
    }
  };

  window.__renderPoster = function renderPoster() {
    actEls.forEach((el) => { el.style.display = 'none'; el.style.opacity = '0'; });
    posterEl.style.display = 'flex';
  };
})();
</script>
</body>
</html>`;
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error('JS Exception: ' + JSON.stringify(res.exceptionDetails));
    return res.result?.value;
  }
  close() { try { this.ws?.close(); } catch {} }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevToolsPort(userDataDir, timeoutMs = 15000) {
  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fs.existsSync(portFile)) {
      const lines = fs.readFileSync(portFile, 'utf8').trim().split('\n');
      if (lines[0] && /^\d+$/.test(lines[0])) return Number(lines[0]);
    }
    await sleep(80);
  }
  throw new Error('Timed out waiting for DevToolsActivePort');
}

function encodeVariantMp4(framesDir, outMp4) {
  for (const crf of [23, 25, 27]) {
    execFileSync(FFMPEG_BIN, [
      '-y',
      '-framerate', String(FPS),
      '-i', path.join(framesDir, 'frame_%05d.png'),
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-profile:v', 'high',
      '-level', '4.0',
      '-crf', String(crf),
      '-preset', 'slow',
      '-an',
      '-movflags', '+faststart',
      outMp4,
    ], { stdio: 'pipe' });
    const sizeBytes = fs.statSync(outMp4).size;
    if (sizeBytes < MAX_MP4_BYTES) return { sizeBytes, crf };
  }
  const finalSize = fs.statSync(outMp4).size;
  throw new Error(`Promo MP4 ${outMp4} exceeded 1.2 MB budget (${finalSize} bytes)`);
}

async function renderVariant(client, port, tmpDir, variant, previewDir) {
  const outMp4 = path.join(landingAssetsDir, `yogi-e2e-demo-${variant}.mp4`);
  const outPoster = path.join(landingAssetsDir, `yogi-e2e-demo-${variant}-poster.png`);
  const framesDir = path.join(tmpDir, `frames-${variant}`);
  fs.mkdirSync(framesDir, { recursive: true });

  await client.send('Page.navigate', { url: `http://127.0.0.1:${port}/?variant=${variant}` });
  await sleep(300);

  // 1. Render dedicated 2x supersampled poster -> 1280x720 PNG
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await client.eval('window.__renderPoster()');
  await sleep(80);
  const posterShot = await client.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
  });
  const rawPoster = path.join(tmpDir, `poster-2x-${variant}.png`);
  fs.writeFileSync(rawPoster, Buffer.from(posterShot.data, 'base64'));
  execFileSync(FFMPEG_BIN, [
    '-y', '-i', rawPoster,
    '-vf', `scale=${WIDTH}:${HEIGHT}:flags=lanczos`,
    '-frames:v', '1',
    outPoster,
  ], { stdio: 'pipe' });
  console.log(`✓ Saved poster [${variant}]: ${outPoster} (${(fs.statSync(outPoster).size / 1024).toFixed(1)} KB)`);

  // 2. Optional preview keyframes
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 1,
    mobile: false,
  });
  if (previewDir) {
    fs.mkdirSync(previewDir, { recursive: true });
    for (const snap of ACT_SNAPSHOT_TIMES) {
      await client.eval(`window.__renderFrame(${snap.t})`);
      const shot = await client.send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
      });
      fs.writeFileSync(path.join(previewDir, `${variant}-${snap.name}`), Buffer.from(shot.data, 'base64'));
    }
  }

  // 3. Render 450 frames @ 30fps
  const t0 = Date.now();
  for (let f = 0; f < TOTAL_FRAMES; f++) {
    const t = f / FPS;
    await client.eval(`window.__renderFrame(${t.toFixed(6)})`);
    const shot = await client.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
    });
    fs.writeFileSync(path.join(framesDir, `frame_${String(f).padStart(5, '0')}.png`), Buffer.from(shot.data, 'base64'));
    if ((f + 1) % 150 === 0 || f === TOTAL_FRAMES - 1) {
      console.log(`  [${variant}] ${f + 1}/${TOTAL_FRAMES} frames (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    }
  }

  // 4. Encode MP4 (< 1.2 MB)
  const { sizeBytes, crf } = encodeVariantMp4(framesDir, outMp4);
  const sizeKb = (sizeBytes / 1024).toFixed(1);
  const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(2);
  const probe = execFileSync(FFPROBE_BIN, [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=codec_name,pix_fmt,width,height,r_frame_rate,duration,nb_frames',
    '-of', 'default=noprint_wrappers=1',
    outMp4,
  ], { encoding: 'utf8' }).trim();
  console.log(`✓ Rendered [${variant}] crf=${crf}: ${outMp4} (${sizeKb} KB / ${sizeMb} MB)`);
  console.log(probe);

  // Backwards-compatible default alias from ko-dark
  if (variant === 'ko-dark') {
    const defaultMp4 = path.join(landingAssetsDir, 'yogi-e2e-demo.mp4');
    const defaultPoster = path.join(landingAssetsDir, 'yogi-e2e-demo-poster.png');
    fs.copyFileSync(outMp4, defaultMp4);
    fs.copyFileSync(outPoster, defaultPoster);
    console.log(`✓ Copied ko-dark -> ${defaultMp4} & ${defaultPoster}`);
  }
}

async function main() {
  const { variants, previewDir } = parseArgs(process.argv);
  fs.mkdirSync(landingAssetsDir, { recursive: true });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-promo-v27-'));
  const userDataDir = path.join(tmpDir, 'chrome-profile');
  fs.mkdirSync(userDataDir, { recursive: true });

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const v = url.searchParams.get('variant');
    const chosen = ALL_VARIANTS.includes(v) ? v : 'ko-dark';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(buildPromoHtml(chosen));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const chrome = spawn(CHROME_BIN, [
    '--headless=new',
    `--user-data-dir=${userDataDir}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    `--window-size=${WIDTH},${HEIGHT}`,
    'about:blank',
  ], { stdio: 'ignore' });

  let client = null;
  try {
    const cdpPort = await waitForDevToolsPort(userDataDir);
    const res = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' });
    const target = await res.json();
    client = new CDPClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');

    for (const variant of variants) {
      await renderVariant(client, port, tmpDir, variant, previewDir);
    }
  } finally {
    client?.close();
    chrome.kill('SIGTERM');
    await new Promise((r) => {
      const t = setTimeout(r, 1500);
      chrome.once('exit', () => { clearTimeout(t); r(); });
    });
    server.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('Promo video rendering FAILED:', err);
  process.exit(1);
});
