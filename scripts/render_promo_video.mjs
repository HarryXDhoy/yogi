#!/usr/bin/env node
// Handcrafted 20-second (600 frames @ 30fps, 1280x720) Yogi v2.8.0 Pickle Promo Film Renderer.
// Supports 4 variants (--variant ko-dark|ko-light|en-dark|en-light, or --all):
//   - ko-dark, ko-light, en-dark, en-light + backwards-compatible yogi-e2e-demo.{mp4,-poster.png}
// Drives headless Google Chrome deterministically frame-by-frame via CDP (window.__renderFrame(t)),
// captures PNG frames, and encodes crisp web-optimized H.264 MP4 (< 1.5 MB each) with ffmpeg.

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
const DURATION_SEC = 20;
const TOTAL_FRAMES = FPS * DURATION_SEC; // 600 frames
const MAX_MP4_BYTES = 1_500_000; // Strictly < 1.5 MB

const ALL_VARIANTS = ['ko-dark', 'ko-light', 'en-dark', 'en-light'];

const SCENE_SNAPSHOT_TIMES = [
  { name: 'scene1.png', t: 3.8 },
  { name: 'scene2.png', t: 9.2 },
  { name: 'scene3.png', t: 14.8 },
  { name: 'scene4.png', t: 18.6 },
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
    posterEyebrow: 'YOGI V2.8 · 크롬 AI 친구',
    posterLine1: '크롬에서 해야 할 모든 것,',
    posterLine2: '요기에게 말만 하세요.',
    posterPills: ['그래프 · 도함수 작도', 'Classroom → Docs 자동 작성', 'PDF 파일 첨부 · 자료 조사'],
    // Scene 1: Graph + Derivative sketching
    s1Eyebrow: 'SCENE 1 · GRAPH & DERIVATIVE SKETCHING',
    s1Title: '함수 설명부터 도함수 곡선 작도까지 화면 위에서 바로',
    s1Url: 'yogi-yogi.vercel.app/study',
    s1GraphTitle: '함수 그래프 · f(x) = x³ − 3x',
    s1DerivTag: "f'(x) = 3x² − 3 작도 중",
    s1CritLeft: 'x = -1 · 기울기 0 (극대)',
    s1CritRight: 'x = +1 · 기울기 0 (극소)',
    s1ChatName: '요기 · Yogi',
    s1ChatStatus: '요기 · 작도 중',
    s1UserMsg: "f(x) = x³ − 3x 설명하고 도함수 f'(x) 직접 그려줘!",
    s1YogiMsg: "도함수는 f'(x) = 3x² − 3이에요. x = -1, +1에서 기울기가 0이 되도록 곡선을 그렸어요!",
    // Scene 2: Classroom -> Google Docs
    s2Eyebrow: 'SCENE 2 · CLASSROOM TO DOCS · LIVE ACTIVITY',
    s2Title: '과제 지시문을 읽고 Google Docs 초안을 알아서 작성해요',
    s2IslandLabel: '백그라운드 작업 중 · Docs 작성',
    s2IslandStep: '4단계',
    s2IslandBtn: '탭 보기',
    s2ClassBadge: 'Google Classroom',
    s2ClassTitle: '미적분 · 경제학 4주차 과제',
    s2ClassBody: '1) 삼차함수 극값 분석  2) 한계비용 곡선 해석  3) 핵심 요약 3단락 제출',
    s2DocsBadge: 'Google Docs',
    s2DocsTitle: '4주차 과제: 삼차함수 극값과 한계 분석',
    s2DocsLines: [
      '1. 개요: f(x) = x³ − 3x의 변화율은 f\'(x) = 3x² − 3으로 나타납니다.',
      '2. 임계점 분석: x = -1에서 극댓값 2, x = +1에서 극솟값 -2를 가집니다.',
      '3. 경제적 해석: 한계 변화율이 0이 되는 전환 구간을 기준으로 최적점을 도출했습니다.',
    ],
    s2LiveTitle: 'Docs 보고서 초안 작성 중...',
    s2LiveSub: '과제 조건에 맞춰 문단과 수식을 정리하고 있어요',
    // Scene 3: Chat file drop -> research -> deliverable + chat-only confetti
    s3Eyebrow: 'SCENE 3 · PDF FILE DROP · RESEARCH & CONFETTI',
    s3Title: '강의 PDF를 채팅에 올리면 조사부터 완성본까지 한 번에',
    s3FileName: 'lecture-week4.pdf',
    s3UserMsg: '강의자료 요약하고 참고 출처 찾아서 제출용 파일 만들어줘!',
    s3LiveLabel: 'week4_과제_최종.docx 만드는 중...',
    s3YogiDone: 'PDF 핵심 정리와 출처 검증을 마치고 제출용 파일을 완성했어요!',
    s3Cite1: 'MIT OCW · Calculus Ch.4',
    s3Cite2: 'Khan Academy · Extrema',
    s3DocDone: 'week4_과제_최종.docx',
    s3DocMeta: '✓ 생성 완료',
    s3WebNote: '웹페이지 화면은 깔끔하게 유지 · 채팅창 내부에만 축하 효과',
    // Scene 4: Outro
    s4Line1: '크롬에서 해야 할 모든 것,',
    s4Line2: '요기에게 말만 하세요.',
    s4Sub: '공부·과제·자료 조사·문서 작성까지 크롬 안에서 대신 끝내주는 내 친구',
    s4Cta: '지금 Chrome에 추가 · 7일 무료 Pro 체험',
    s4Url: 'yogi-yogi.vercel.app',
  },
  en: {
    posterEyebrow: 'YOGI V2.8 · CHROME AI FRIEND',
    posterLine1: 'Whatever you need done in Chrome,',
    posterLine2: 'just tell Yogi.',
    posterPills: ['Live Graph & Derivative Sketch', 'Classroom → Docs Drafting', 'PDF Drop & Cited Research'],
    // Scene 1
    s1Eyebrow: 'SCENE 1 · GRAPH & DERIVATIVE SKETCHING',
    s1Title: 'Explains functions and sketches derivatives right on canvas',
    s1Url: 'yogi-yogi.vercel.app/study',
    s1GraphTitle: 'Function Graph · f(x) = x³ − 3x',
    s1DerivTag: "Sketching f'(x) = 3x² − 3",
    s1CritLeft: 'x = -1 · slope 0 (local max)',
    s1CritRight: 'x = +1 · slope 0 (local min)',
    s1ChatName: 'Yogi',
    s1ChatStatus: 'Yogi · Sketching',
    s1UserMsg: "Explain f(x) = x³ − 3x and sketch f'(x) on the graph!",
    s1YogiMsg: "Since f'(x) = 3x² − 3, slope hits zero at x = -1 and +1. I sketched the parabola for you!",
    // Scene 2
    s2Eyebrow: 'SCENE 2 · CLASSROOM TO DOCS · LIVE ACTIVITY',
    s2Title: 'Reads Classroom briefs and drafts structured Docs cleanly',
    s2IslandLabel: 'Background · Drafting Docs',
    s2IslandStep: 'Step 4',
    s2IslandBtn: 'View Tab',
    s2ClassBadge: 'Google Classroom',
    s2ClassTitle: 'Calculus & Econ · Week 4 Lab',
    s2ClassBody: '1) Cubic extrema  2) Marginal slope analysis  3) Draft 3-part report in Docs',
    s2DocsBadge: 'Google Docs',
    s2DocsTitle: 'Week 4 Report: Cubic Extrema & Marginal Analysis',
    s2DocsLines: [
      "1. Overview: The rate of change of f(x) = x³ − 3x is given by f'(x) = 3x² − 3.",
      '2. Critical Points: Setting slope to zero yields local max (-1, 2) and local min (1, -2).',
      '3. Interpretation: Marginal inflection points identify key optimal operating bounds.',
    ],
    s2LiveTitle: 'Drafting Google Docs report...',
    s2LiveSub: 'Formatting headings and rubric sections cleanly',
    // Scene 3
    s3Eyebrow: 'SCENE 3 · PDF FILE DROP · RESEARCH & CONFETTI',
    s3Title: 'Drop lecture PDFs into chat for research and finished files',
    s3FileName: 'lecture-week4.pdf',
    s3UserMsg: 'Summarize this lecture PDF, check sources, and build my final report!',
    s3LiveLabel: 'Creating week4_final_report.docx...',
    s3YogiDone: 'Summarized your PDF, verified sources, and finished your deliverable!',
    s3Cite1: 'MIT OCW · Calculus Ch.4',
    s3Cite2: 'Khan Academy · Extrema',
    s3DocDone: 'week4_final_report.docx',
    s3DocMeta: '✓ Ready',
    s3WebNote: 'Host webpage stays clean · Confetti fires inside chat only',
    // Scene 4
    s4Line1: 'Whatever you need done in Chrome,',
    s4Line2: 'just tell Yogi.',
    s4Sub: 'Your AI friend in Chrome for study, assignments, research, and writing.',
    s4Cta: 'Add to Chrome · 7-Day Free Pro Trial',
    s4Url: 'yogi-yogi.vercel.app',
  },
};

function buildFriendsRowMarkup(size = 56, idPrefix = 'fr') {
  return `
    <div class="friend-slot" data-friend-idx="0">
      <svg width="${size}" height="${size}" viewBox="0 0 36 36" fill="none">
        <defs>
          <linearGradient id="${idPrefix}Lav" x1="6" y1="6" x2="30" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#C8B6FF"/><stop offset="50%" stop-color="#885CF5"/><stop offset="100%" stop-color="#5F34C7"/>
          </linearGradient>
          <radialGradient id="${idPrefix}Sheen" cx="12" cy="10" r="14" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.48"/><stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <path d="M 7.8 7.0 C 6.6 6.5 5.6 7.5 6.1 8.7 L 13.5 31.0 C 14.1 32.5 16.1 32.6 16.9 31.2 L 20.5 23.8 C 21.0 22.9 21.8 22.2 22.8 21.8 L 30.4 18.2 C 31.9 17.5 31.8 15.4 30.3 14.8 Z" fill="url(#${idPrefix}Lav)"/>
        <path d="M 7.8 7.0 C 6.6 6.5 5.6 7.5 6.1 8.7 L 13.5 31.0 C 14.1 32.5 16.1 32.6 16.9 31.2 L 20.5 23.8 C 21.0 22.9 21.8 22.2 22.8 21.8 L 30.4 18.2 C 31.9 17.5 31.8 15.4 30.3 14.8 Z" fill="url(#${idPrefix}Sheen)"/>
        <rect x="12.1" y="13.5" width="2.5" height="4.9" rx="1.25" fill="#FFFFFF"/>
        <rect x="16.9" y="13.5" width="2.5" height="4.9" rx="1.25" fill="#FFFFFF"/>
      </svg>
    </div>
    <div class="friend-slot" data-friend-idx="1">
      <svg width="${size}" height="${size}" viewBox="0 0 36 36" fill="none">
        <defs>
          <linearGradient id="${idPrefix}Sky" x1="6" y1="6" x2="30" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#B6EBFF"/><stop offset="52%" stop-color="#4DA3FF"/><stop offset="100%" stop-color="#2974D6"/>
          </linearGradient>
        </defs>
        <circle cx="18" cy="19" r="13" fill="url(#${idPrefix}Sky)"/>
        <circle cx="18" cy="19" r="13" fill="url(#${idPrefix}Sheen)"/>
        <rect x="12.5" y="16.2" width="2.6" height="5.0" rx="1.3" fill="#1F1F23"/>
        <rect x="20.9" y="16.2" width="2.6" height="5.0" rx="1.3" fill="#1F1F23"/>
      </svg>
    </div>
    <div class="friend-slot" data-friend-idx="2">
      <svg width="${size}" height="${size}" viewBox="0 0 36 36" fill="none">
        <defs>
          <linearGradient id="${idPrefix}Mint" x1="6" y1="6" x2="30" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#B6F2D6"/><stop offset="52%" stop-color="#4DC48E"/><stop offset="100%" stop-color="#2C9B68"/>
          </linearGradient>
        </defs>
        <path d="M18 6.5C22.4 6.5 25.2 9.6 25.2 12.9C28.5 12.9 31.5 15.6 31.5 19.8C31.5 24.0 28.5 26.8 25.2 26.8C25.2 30.1 22.4 33.2 18 33.2C13.6 33.2 10.8 30.1 10.8 26.8C7.5 26.8 4.5 24.0 4.5 19.8C4.5 15.6 7.5 12.9 10.8 12.9C10.8 9.6 13.6 6.5 18 6.5Z" fill="url(#${idPrefix}Mint)"/>
        <path d="M18 6.5C22.4 6.5 25.2 9.6 25.2 12.9C28.5 12.9 31.5 15.6 31.5 19.8C31.5 24.0 28.5 26.8 25.2 26.8C25.2 30.1 22.4 33.2 18 33.2C13.6 33.2 10.8 30.1 10.8 26.8C7.5 26.8 4.5 24.0 4.5 19.8C4.5 15.6 7.5 12.9 10.8 12.9C10.8 9.6 13.6 6.5 18 6.5Z" fill="url(#${idPrefix}Sheen)"/>
        <path d="M 12.0 20.4 Q 14.2 17.2 16.4 20.4" stroke="#1F1F23" stroke-width="2.1" stroke-linecap="round" fill="none"/>
        <path d="M 19.6 20.4 Q 21.8 17.2 24.0 20.4" stroke="#1F1F23" stroke-width="2.1" stroke-linecap="round" fill="none"/>
      </svg>
    </div>
    <div class="friend-slot" data-friend-idx="3">
      <svg width="${size}" height="${size}" viewBox="0 0 36 36" fill="none">
        <defs>
          <linearGradient id="${idPrefix}Coral" x1="6" y1="6" x2="30" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#FFD0BD"/><stop offset="52%" stop-color="#FF7A6B"/><stop offset="100%" stop-color="#DF5343"/>
          </linearGradient>
        </defs>
        <rect x="5" y="7" width="26" height="26" rx="10" fill="url(#${idPrefix}Coral)"/>
        <rect x="5" y="7" width="26" height="26" rx="10" fill="url(#${idPrefix}Sheen)"/>
        <rect x="12.5" y="16.5" width="2.5" height="5.0" rx="1.25" fill="#1F1F23"/>
        <rect x="21.0" y="16.5" width="2.5" height="5.0" rx="1.25" fill="#1F1F23"/>
      </svg>
    </div>
    <div class="friend-slot" data-friend-idx="4">
      <svg width="${size}" height="${size}" viewBox="0 0 36 36" fill="none">
        <defs>
          <linearGradient id="${idPrefix}Butter" x1="6" y1="6" x2="30" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#FFF0B5"/><stop offset="52%" stop-color="#F5C451"/><stop offset="100%" stop-color="#D59A24"/>
          </linearGradient>
        </defs>
        <path d="M5.5 21C5.5 11.8 11.1 6.5 18 6.5C24.9 6.5 30.5 11.8 30.5 21V29C30.5 31.2 28.7 33 26.5 33H9.5C7.3 33 5.5 31.2 5.5 29V21Z" fill="url(#${idPrefix}Butter)"/>
        <path d="M5.5 21C5.5 11.8 11.1 6.5 18 6.5C24.9 6.5 30.5 11.8 30.5 21V29C30.5 31.2 28.7 33 26.5 33H9.5C7.3 33 5.5 31.2 5.5 29V21Z" fill="url(#${idPrefix}Sheen)"/>
        <rect x="12.6" y="17.0" width="2.5" height="5.0" rx="1.25" fill="#1F1F23"/>
        <rect x="20.9" y="17.0" width="2.5" height="5.0" rx="1.25" fill="#1F1F23"/>
      </svg>
    </div>`;
}

function buildPromoHtml(variant) {
  const [lang, theme] = variant.split('-');
  const t = COPY[lang];
  const isDark = theme === 'dark';

  return `<!doctype html>
<html lang="${lang}" data-theme="${theme}">
<head>
<meta charset="utf-8">
<title>Yogi v2.8 Pickle Promo (${variant})</title>
<style>
  :root {
    --bg: ${isDark ? '#161619' : '#fbfbf9'};
    --surface: ${isDark ? 'rgba(34, 34, 40, 0.86)' : 'rgba(255, 255, 255, 0.86)'};
    --surface-solid: ${isDark ? '#222228' : '#ffffff'};
    --subtle: ${isDark ? 'rgba(46, 46, 54, 0.84)' : 'rgba(242, 241, 237, 0.90)'};
    --border: ${isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(31, 31, 35, 0.08)'};
    --ink: ${isDark ? '#f2f2f6' : '#1f1f23'};
    --muted: ${isDark ? '#a0a0ae' : '#666670'};
    --yogi: #885cf5;
    --yogi-soft: ${isDark ? 'rgba(136, 92, 245, 0.22)' : 'rgba(136, 92, 245, 0.12)'};
    --yogi-ink: ${isDark ? '#cbb8ff' : '#6a3fe0'};
    --done: #34c759;
    --done-soft: ${isDark ? 'rgba(52, 199, 89, 0.18)' : 'rgba(52, 199, 89, 0.14)'};
    --blue: #4da3ff;
    --coral: #ff7a6b;
    --shadow-win: ${isDark ? '0 32px 72px -18px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.09)' : '0 24px 60px -18px rgba(45, 36, 92, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.95)'};
    --shadow-card: ${isDark ? '0 14px 32px -10px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08)' : '0 10px 26px -8px rgba(31, 31, 35, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.9)'};
    --grad-title: ${isDark ? 'linear-gradient(96deg, #f2f2f6 8%, #cbb8ff 58%, #8ce0ff 100%)' : 'linear-gradient(96deg, #1f1f23 8%, #6e41e2 58%, #4da3ff 100%)'};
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
    background:
      radial-gradient(640px 480px at 18% 16%, rgba(136, 92, 245, ${isDark ? '0.18' : '0.12'}) 0%, transparent 72%),
      radial-gradient(580px 440px at 84% 22%, rgba(77, 163, 255, ${isDark ? '0.14' : '0.10'}) 0%, transparent 72%),
      radial-gradient(520px 400px at 74% 84%, rgba(77, 196, 142, ${isDark ? '0.12' : '0.09'}) 0%, transparent 72%),
      var(--bg);
  }

  .scene {
    position: absolute;
    inset: 0;
    width: 1280px;
    height: 720px;
    opacity: 0;
    pointer-events: none;
    overflow: hidden;
    padding: 34px 52px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 20px;
  }

  .scene-head {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 8px;
  }
  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 15px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-card);
    font-size: 12px;
    font-weight: 750;
    letter-spacing: 0.08em;
    color: var(--muted);
  }
  .eyebrow i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--yogi);
  }
  .scene-h2 {
    margin: 0;
    font-size: 35px;
    font-weight: 820;
    letter-spacing: -0.04em;
    line-height: 1.15;
  }

  /* Shared Pickle Browser + Sidepanel Split */
  .split-frame {
    width: 1176px;
    height: 540px;
    border-radius: 28px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-win);
    display: grid;
    grid-template-columns: 1.38fr 0.82fr;
    overflow: hidden;
  }

  .browser-pane {
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--border);
    background: ${isDark ? 'rgba(26, 26, 31, 0.72)' : 'rgba(251, 251, 249, 0.80)'};
  }
  .browser-bar {
    height: 46px;
    padding: 0 16px;
    border-bottom: 1px solid var(--border);
    background: var(--subtle);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .dots-mac { display: flex; gap: 6px; }
  .dots-mac i { width: 10px; height: 10px; border-radius: 50%; background: ${isDark ? 'rgba(255,255,255,0.16)' : 'rgba(31,31,35,0.14)'}; display: block; }
  .url-pill {
    padding: 4px 16px;
    border-radius: 999px;
    background: var(--surface-solid);
    border: 1px solid var(--border);
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
  }

  .chat-pane {
    display: flex;
    flex-direction: column;
    background: var(--surface);
    padding: 16px 18px;
    gap: 12px;
    position: relative;
    overflow: hidden;
  }
  .chat-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 11px;
    border-bottom: 1px solid var(--border);
  }
  .chat-contact {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .chat-avatar {
    position: relative;
    width: 38px;
    height: 38px;
    border-radius: 13px;
    background: var(--yogi-soft);
    display: grid;
    place-items: center;
  }
  .chat-dot {
    position: absolute;
    right: -2px;
    bottom: -2px;
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: var(--done);
    border: 2px solid var(--surface-solid);
  }
  .chat-name { font-size: 14.5px; font-weight: 750; }
  .chat-sub { font-size: 11.5px; font-weight: 650; color: var(--done); }

  .bubble-user {
    align-self: flex-end;
    max-width: 88%;
    padding: 11px 15px;
    border-radius: 19px 19px 5px 19px;
    background: linear-gradient(135deg, #9870fa, #7848e6);
    color: #ffffff;
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.45;
    box-shadow: 0 8px 18px -6px rgba(125, 78, 230, 0.45);
  }
  .bubble-yogi {
    align-self: flex-start;
    max-width: 92%;
    padding: 12px 15px;
    border-radius: 19px 19px 19px 5px;
    background: var(--subtle);
    border: 1px solid var(--border);
    color: var(--ink);
    font-size: 13.5px;
    font-weight: 550;
    line-height: 1.5;
    box-shadow: var(--shadow-card);
  }
  .composer-bar {
    margin-top: auto;
    height: 44px;
    border-radius: 999px;
    background: var(--surface-solid);
    border: 1px solid var(--border);
    padding: 0 7px 0 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12.5px;
    color: var(--muted);
  }
  .plus-btn {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--subtle);
    display: grid;
    place-items: center;
    font-weight: 700;
    color: var(--ink);
  }
  .send-btn {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: linear-gradient(135deg, #9870fa, #7848e6);
    color: #ffffff;
    display: grid;
    place-items: center;
    font-size: 14px;
    font-weight: 800;
  }

  /* ===================== SCENE 1: GRAPH & DERIVATIVE ===================== */
  .s1-canvas-wrap {
    flex: 1;
    padding: 18px 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .s1-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .s1-card-title { font-size: 16px; font-weight: 750; }
  .s1-pill {
    padding: 5px 12px;
    border-radius: 999px;
    background: var(--done-soft);
    color: var(--done);
    font-size: 12px;
    font-weight: 700;
  }
  .s1-board {
    position: relative;
    flex: 1;
    border-radius: 20px;
    background: var(--surface-solid);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-card);
    overflow: hidden;
  }
  .s1-callout {
    position: absolute;
    padding: 5px 11px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid rgba(255, 122, 107, 0.45);
    color: var(--ink);
    font-size: 11.5px;
    font-weight: 700;
    box-shadow: var(--shadow-card);
    white-space: nowrap;
  }
  .s1-cursor {
    position: absolute;
    left: 0;
    top: 0;
    width: 34px;
    height: 34px;
    pointer-events: none;
    filter: drop-shadow(0 8px 12px rgba(136, 92, 245, 0.4));
  }

  /* ===================== SCENE 2: CLASSROOM -> DOCS ===================== */
  .s2-browser-body {
    flex: 1;
    padding: 16px 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    position: relative;
  }
  .s2-class-card {
    padding: 13px 16px;
    border-radius: 18px;
    background: var(--surface-solid);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .s2-badge {
    width: fit-content;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 750;
  }
  .s2-docs-sheet {
    flex: 1;
    padding: 18px 22px;
    border-radius: 20px;
    background: var(--surface-solid);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .s2-docs-h {
    font-size: 17px;
    font-weight: 800;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--border);
  }
  .s2-doc-line {
    font-size: 13.5px;
    line-height: 1.55;
    color: var(--ink);
  }

  .dynamic-island {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-radius: 999px;
    background: ${isDark ? '#2a2a33' : '#1f1f25'};
    color: #ffffff;
    font-size: 11.5px;
    font-weight: 650;
    box-shadow: 0 10px 24px -6px rgba(0, 0, 0, 0.35);
  }
  .island-left { display: flex; align-items: center; gap: 7px; }
  .island-pulse { width: 8px; height: 8px; border-radius: 50%; background: #34c759; }
  .island-btn {
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.16);
    font-size: 11px;
  }

  .live-card {
    padding: 14px 15px;
    border-radius: 18px;
    background: var(--surface-solid);
    border: 1px solid rgba(136, 92, 245, 0.32);
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    gap: 9px;
  }
  .live-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .live-card-title { font-size: 13.5px; font-weight: 750; }
  .fmt-badge {
    padding: 3px 8px;
    border-radius: 8px;
    background: rgba(77, 163, 255, 0.16);
    color: var(--blue);
    font-size: 11px;
    font-weight: 800;
  }
  .shimmer-bar {
    height: 7px;
    border-radius: 999px;
    background: var(--subtle);
    overflow: hidden;
  }
  .shimmer-fill {
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #885cf5, #4da3ff, #34c759);
  }

  /* ===================== SCENE 3: PDF DROP -> DELIVERABLE & CONFETTI ===================== */
  .att-pill {
    align-self: flex-end;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 12px;
    border-radius: 999px;
    background: var(--yogi-soft);
    border: 1px solid rgba(136, 92, 245, 0.32);
    color: var(--yogi-ink);
    font-size: 12px;
    font-weight: 700;
  }
  .att-tag {
    padding: 2px 6px;
    border-radius: 6px;
    background: var(--yogi);
    color: #ffffff;
    font-size: 10px;
    font-weight: 800;
  }
  .cite-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .cite-pill {
    padding: 3px 9px;
    border-radius: 999px;
    background: var(--surface-solid);
    border: 1px solid var(--border);
    font-size: 11px;
    font-weight: 650;
    color: var(--muted);
  }
  .deliv-card {
    margin-top: 8px;
    padding: 10px 12px;
    border-radius: 14px;
    background: var(--surface-solid);
    border: 1px solid rgba(52, 199, 89, 0.36);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12.5px;
    font-weight: 700;
    white-space: nowrap;
  }
  #s3ConfettiLayer {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
  }
  .conf-bit {
    position: absolute;
    width: 9px;
    height: 5px;
    border-radius: 2px;
  }

  /* ===================== SCENE 4 & POSTER: FRIENDS + GENERAL OUTRO ===================== */
  #scene4, #posterFrame {
    align-items: center;
    text-align: center;
    gap: 20px;
  }
  .friends-lineup {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    gap: 26px;
    height: 92px;
  }
  .friend-slot {
    display: grid;
    place-items: center;
    filter: drop-shadow(0 12px 18px rgba(31, 31, 35, 0.20));
  }
  .outro-h1 {
    margin: 0;
    font-size: 56px;
    font-weight: 850;
    line-height: 1.13;
    letter-spacing: -0.045em;
  }
  .outro-h1 .hl {
    background: var(--grad-title);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .outro-sub {
    margin: 0;
    font-size: 19px;
    color: var(--muted);
    font-weight: 550;
  }
  .outro-cta {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 15px 30px;
    border-radius: 999px;
    background: linear-gradient(135deg, #9870fa, #7848e6);
    color: #ffffff;
    font-size: 17px;
    font-weight: 750;
    box-shadow: 0 18px 38px -10px rgba(125, 78, 230, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.32);
  }
  .poster-pills {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 12px;
  }
  .poster-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 10px 18px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-card);
    font-size: 14.5px;
    font-weight: 650;
  }
  .poster-pill i { width: 8px; height: 8px; border-radius: 50%; display: block; }
</style>
</head>
<body>
<div id="stage">
  <!-- Dedicated Poster -->
  <section class="scene" id="posterFrame" style="display:none; opacity:1;">
    <span class="eyebrow"><i></i><span>${t.posterEyebrow}</span></span>
    <div class="friends-lineup">${buildFriendsRowMarkup(68, 'p')}</div>
    <h1 class="outro-h1">${t.posterLine1}<br><span class="hl">${t.posterLine2}</span></h1>
    <div class="poster-pills">
      <span class="poster-pill"><i style="background:#885cf5"></i>${t.posterPills[0]}</span>
      <span class="poster-pill"><i style="background:#4da3ff"></i>${t.posterPills[1]}</span>
      <span class="poster-pill"><i style="background:#34c759"></i>${t.posterPills[2]}</span>
    </div>
  </section>

  <!-- SCENE 1: Graph + Derivative Sketching (0 - 5.5s) -->
  <section class="scene" id="scene1">
    <div class="scene-head">
      <span class="eyebrow"><i></i><span>${t.s1Eyebrow}</span></span>
      <h2 class="scene-h2">${t.s1Title}</h2>
    </div>
    <div class="split-frame">
      <div class="browser-pane">
        <div class="browser-bar">
          <div class="dots-mac"><i></i><i></i><i></i></div>
          <span class="url-pill">${t.s1Url}</span>
          <span style="width:36px"></span>
        </div>
        <div class="s1-canvas-wrap">
          <div class="s1-card-top">
            <span class="s1-card-title">${t.s1GraphTitle}</span>
            <span class="s1-pill" id="s1DerivTag">${t.s1DerivTag}</span>
          </div>
          <div class="s1-board">
            <svg viewBox="0 0 640 380" width="100%" height="100%" preserveAspectRatio="none">
              <!-- Grid -->
              <g stroke="${isDark ? 'rgba(255,255,255,0.07)' : 'rgba(31,31,35,0.07)'}" stroke-width="1">
                <line x1="120" y1="0" x2="120" y2="380"/><line x1="220" y1="0" x2="220" y2="380"/>
                <line x1="420" y1="0" x2="420" y2="380"/><line x1="520" y1="0" x2="520" y2="380"/>
                <line x1="0" y1="106" x2="640" y2="106"/><line x1="0" y1="274" x2="640" y2="274"/>
              </g>
              <line x1="0" y1="190" x2="640" y2="190" stroke="${isDark ? 'rgba(255,255,255,0.28)' : 'rgba(31,31,35,0.28)'}" stroke-width="1.6"/>
              <line x1="320" y1="0" x2="320" y2="380" stroke="${isDark ? 'rgba(255,255,255,0.28)' : 'rgba(31,31,35,0.28)'}" stroke-width="1.6"/>

              <!-- Original cubic f(x) = x^3 - 3x -->
              <path d="M 100 370 C 145 220, 175 106, 220 106 C 270 106, 370 274, 420 274 C 465 274, 495 160, 540 10" fill="none" stroke="#885cf5" stroke-width="4" stroke-linecap="round"/>

              <!-- Animated Derivative Parabola f'(x) = 3x^2 - 3 -->
              <path id="s1DerivPath" d="M 110 10 Q 320 622 530 10" fill="none" stroke="#34c759" stroke-width="4.2" stroke-linecap="round"/>

              <!-- Critical points at x = -1 (220, 190) and x = +1 (420, 190) -->
              <g id="s1CritMarkers" opacity="0">
                <circle cx="220" cy="106" r="7" fill="#ff7a6b"/>
                <circle cx="220" cy="190" r="6" fill="#34c759"/>
                <line x1="220" y1="106" x2="220" y2="190" stroke="#ff7a6b" stroke-width="1.8" stroke-dasharray="4 4"/>
                <circle cx="420" cy="274" r="7" fill="#ff7a6b"/>
                <circle cx="420" cy="190" r="6" fill="#34c759"/>
                <line x1="420" y1="190" x2="420" y2="274" stroke="#ff7a6b" stroke-width="1.8" stroke-dasharray="4 4"/>
              </g>
            </svg>
            <span class="s1-callout" id="s1CalloutL" style="left:64px;top:62px;opacity:0">${t.s1CritLeft}</span>
            <span class="s1-callout" id="s1CalloutR" style="right:62px;bottom:48px;opacity:0">${t.s1CritRight}</span>
            <div class="s1-cursor" id="s1Cursor">
              <svg width="34" height="34" viewBox="0 0 32 32" fill="none">
                <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="#885cf5"/>
                <rect x="10.45" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
                <rect x="14.65" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
              </svg>
            </div>
          </div>
        </div>
      </div>

      <div class="chat-pane">
        <div class="chat-head">
          <div class="chat-contact">
            <div class="chat-avatar">
              <svg width="24" height="24" viewBox="0 0 32 32" fill="none">
                <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="#885cf5"/>
                <rect x="10.45" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
                <rect x="14.65" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
              </svg>
              <span class="chat-dot"></span>
            </div>
            <div>
              <div class="chat-name">${t.s1ChatName}</div>
              <div class="chat-sub">${t.s1ChatStatus}</div>
            </div>
          </div>
        </div>

        <div class="bubble-user" id="s1UserMsg">${t.s1UserMsg}</div>
        <div class="bubble-yogi" id="s1YogiMsg" style="opacity:0">${t.s1YogiMsg}</div>

        <div class="composer-bar">
          <span class="plus-btn">+</span>
          <span>Ask Yogi...</span>
          <span class="send-btn">↑</span>
        </div>
      </div>
    </div>
  </section>

  <!-- SCENE 2: Classroom -> Docs + Live Activity + Dynamic Island (5.5 - 11.5s) -->
  <section class="scene" id="scene2">
    <div class="scene-head">
      <span class="eyebrow"><i></i><span>${t.s2Eyebrow}</span></span>
      <h2 class="scene-h2">${t.s2Title}</h2>
    </div>
    <div class="split-frame">
      <div class="browser-pane">
        <div class="browser-bar">
          <div class="dots-mac"><i></i><i></i><i></i></div>
          <span class="url-pill" id="s2UrlPill">classroom.google.com → docs.google.com</span>
          <span style="width:36px"></span>
        </div>
        <div class="s2-browser-body">
          <div class="s2-class-card">
            <span class="s2-badge" style="background:var(--done-soft);color:var(--done)">${t.s2ClassBadge}</span>
            <strong style="font-size:15px">${t.s2ClassTitle}</strong>
            <span style="font-size:12.5px;color:var(--muted)">${t.s2ClassBody}</span>
          </div>

          <div class="s2-docs-sheet">
            <span class="s2-badge" style="background:rgba(77,163,255,0.16);color:var(--blue)">${t.s2DocsBadge}</span>
            <div class="s2-docs-h">${t.s2DocsTitle}</div>
            <div class="s2-doc-line" id="s2Doc0" style="opacity:0">${t.s2DocsLines[0]}</div>
            <div class="s2-doc-line" id="s2Doc1" style="opacity:0">${t.s2DocsLines[1]}</div>
            <div class="s2-doc-line" id="s2Doc2" style="opacity:0">${t.s2DocsLines[2]}</div>
          </div>
        </div>
      </div>

      <div class="chat-pane">
        <div class="dynamic-island" id="s2Island">
          <span class="island-left"><i class="island-pulse"></i><span>${t.s2IslandLabel} · ${t.s2IslandStep}</span></span>
          <span class="island-btn">${t.s2IslandBtn}</span>
        </div>

        <div class="live-card" id="s2LiveCard">
          <div class="live-card-top">
            <span class="live-card-title">${t.s2LiveTitle}</span>
            <span class="fmt-badge">.docx</span>
          </div>
          <span style="font-size:12px;color:var(--muted)">${t.s2LiveSub}</span>
          <div class="shimmer-bar"><div class="shimmer-fill" id="s2ProgressFill" style="width:20%"></div></div>
        </div>

        <div class="composer-bar">
          <span class="plus-btn">+</span>
          <span>${t.s2IslandLabel}</span>
          <span class="send-btn">■</span>
        </div>
      </div>
    </div>
  </section>

  <!-- SCENE 3: PDF Drop -> Cited Research -> Deliverable & Chat-Only Confetti (11.5 - 16.5s) -->
  <section class="scene" id="scene3">
    <div class="scene-head">
      <span class="eyebrow"><i></i><span>${t.s3Eyebrow}</span></span>
      <h2 class="scene-h2">${t.s3Title}</h2>
    </div>
    <div class="split-frame">
      <div class="browser-pane">
        <div class="browser-bar">
          <div class="dots-mac"><i></i><i></i><i></i></div>
          <span class="url-pill">docs.google.com/document/week4</span>
          <span style="width:36px"></span>
        </div>
        <div class="s2-browser-body" style="justify-content:center;align-items:center;text-align:center">
          <div class="s2-docs-sheet" style="width:100%;justify-content:center;align-items:center;gap:14px">
            <span class="s2-badge" style="background:var(--done-soft);color:var(--done)">✓ Clean Webpage</span>
            <strong style="font-size:20px">${t.s2DocsTitle}</strong>
            <span style="font-size:13.5px;color:var(--muted);max-width:440px">${t.s3WebNote}</span>
          </div>
        </div>
      </div>

      <div class="chat-pane">
        <div id="s3ConfettiLayer"></div>
        <div class="att-pill" id="s3AttPill"><span class="att-tag">PDF</span><span>${t.s3FileName}</span></div>
        <div class="bubble-user" id="s3UserMsg">${t.s3UserMsg}</div>

        <div class="live-card" id="s3LiveCard">
          <div class="live-card-top">
            <span class="live-card-title">${t.s3LiveLabel}</span>
            <span class="fmt-badge">.docx</span>
          </div>
          <div class="shimmer-bar"><div class="shimmer-fill" id="s3ProgressFill" style="width:35%"></div></div>
        </div>

        <div class="bubble-yogi" id="s3YogiDone" style="opacity:0">
          <div>${t.s3YogiDone}</div>
          <div class="cite-row">
            <span class="cite-pill">1 · ${t.s3Cite1}</span>
            <span class="cite-pill">2 · ${t.s3Cite2}</span>
          </div>
          <div class="deliv-card">
            <span>📄 ${t.s3DocDone}</span>
            <span style="color:var(--done);font-size:11.5px">${t.s3DocMeta}</span>
          </div>
        </div>

        <div class="composer-bar">
          <span class="plus-btn">+</span>
          <span>Ask Yogi...</span>
          <span class="send-btn">↑</span>
        </div>
      </div>
    </div>
  </section>

  <!-- SCENE 4: General Student Friend Outro (16.5 - 20.0s) -->
  <section class="scene" id="scene4">
    <div class="friends-lineup" id="s4Friends">${buildFriendsRowMarkup(66, 's4')}</div>
    <h1 class="outro-h1">${t.s4Line1}<br><span class="hl">${t.s4Line2}</span></h1>
    <p class="outro-sub">${t.s4Sub}</p>
    <div class="outro-cta">${t.s4Cta}</div>
    <span style="font-size:14px;font-weight:700;color:var(--muted)">${t.s4Url}</span>
  </section>
</div>

<script>
(() => {
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, u) => a + (b - a) * u;
  const invLerp = (a, b, v) => clamp((v - a) / (b - a));
  const easeOutCubic = (u) => 1 - Math.pow(1 - clamp(u), 3);
  const easeInOutCubic = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

  const posterEl = document.getElementById('posterFrame');
  const scenes = [
    { el: document.getElementById('scene1'), start: 0.0, end: 5.5 },
    { el: document.getElementById('scene2'), start: 5.5, end: 11.5 },
    { el: document.getElementById('scene3'), start: 11.5, end: 16.5 },
    { el: document.getElementById('scene4'), start: 16.5, end: 20.0 },
  ];

  const s1DerivPath = document.getElementById('s1DerivPath');
  const s1DerivLen = s1DerivPath.getTotalLength();
  s1DerivPath.style.strokeDasharray = s1DerivLen.toFixed(1);
  s1DerivPath.style.strokeDashoffset = s1DerivLen.toFixed(1);

  const s1Cursor = document.getElementById('s1Cursor');
  const s1CritMarkers = document.getElementById('s1CritMarkers');
  const s1CalloutL = document.getElementById('s1CalloutL');
  const s1CalloutR = document.getElementById('s1CalloutR');
  const s1YogiMsg = document.getElementById('s1YogiMsg');

  // Pre-build deterministic confetti pieces inside Scene 3 chat-only container
  const confLayer = document.getElementById('s3ConfettiLayer');
  const confColors = ['#885cf5', '#4da3ff', '#34c759', '#ff7a6b', '#f5c451'];
  const confPieces = [];
  for (let i = 0; i < 28; i++) {
    const el = document.createElement('span');
    el.className = 'conf-bit';
    el.style.background = confColors[i % confColors.length];
    confLayer.appendChild(el);
    const angle = (i / 28) * Math.PI * 2 + (i % 3) * 0.2;
    const speed = 90 + (i % 5) * 42;
    confPieces.push({
      el,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 120,
      rot: (i * 47) % 360,
    });
  }

  window.__renderFrame = function renderFrame(t) {
    posterEl.style.display = 'none';

    for (const s of scenes) {
      const fadeIn = s.start === 0 ? 1 : invLerp(s.start, s.start + 0.35, t);
      const fadeOut = s.end >= 20 ? 1 : 1 - invLerp(s.end - 0.35, s.end, t);
      const op = clamp(Math.min(fadeIn, fadeOut));
      s.el.style.opacity = op.toFixed(3);
      s.el.style.display = op > 0.001 ? 'flex' : 'none';
    }

    // Scene 1: Graph + Derivative Sketching (0 - 5.5s)
    if (t <= 5.6) {
      const uDraw = easeInOutCubic(invLerp(0.8, 3.3, t));
      s1DerivPath.style.strokeDashoffset = (s1DerivLen * (1 - uDraw)).toFixed(1);
      const pt = s1DerivPath.getPointAtLength(s1DerivLen * uDraw);
      const board = s1Cursor.parentElement;
      const bw = board.clientWidth || 640;
      const bh = board.clientHeight || 380;
      s1Cursor.style.transform = 'translate(' + ((pt.x / 640) * bw - 8).toFixed(1) + 'px,' + ((pt.y / 380) * bh - 6).toFixed(1) + 'px)';
      s1Cursor.style.opacity = clamp(invLerp(0.5, 0.85, t) * (1 - invLerp(3.5, 3.9, t))).toFixed(3);

      const uCrit = easeOutCubic(invLerp(3.1, 3.8, t));
      s1CritMarkers.setAttribute('opacity', uCrit.toFixed(3));
      s1CalloutL.style.opacity = uCrit.toFixed(3);
      s1CalloutR.style.opacity = uCrit.toFixed(3);
      s1YogiMsg.style.opacity = easeOutCubic(invLerp(2.4, 3.1, t)).toFixed(3);
    }

    // Scene 2: Classroom -> Google Docs + Live Activity (5.5 - 11.5s)
    if (t >= 5.2 && t <= 11.6) {
      const lt = Math.max(0, t - 5.5);
      document.getElementById('s2Doc0').style.opacity = easeOutCubic(invLerp(0.8, 1.5, lt)).toFixed(3);
      document.getElementById('s2Doc1').style.opacity = easeOutCubic(invLerp(1.8, 2.5, lt)).toFixed(3);
      document.getElementById('s2Doc2').style.opacity = easeOutCubic(invLerp(2.9, 3.6, lt)).toFixed(3);
      const pct = Math.round(lerp(18, 96, easeInOutCubic(invLerp(0.4, 5.2, lt))));
      document.getElementById('s2ProgressFill').style.width = pct + '%';
    }

    // Scene 3: PDF Drop -> Research & Chat-Only Confetti (11.5 - 16.5s)
    if (t >= 11.2 && t <= 16.6) {
      const lt = Math.max(0, t - 11.5);
      const prog = easeInOutCubic(invLerp(0.3, 2.1, lt));
      document.getElementById('s3ProgressFill').style.width = Math.round(lerp(25, 100, prog)) + '%';
      const liveCard = document.getElementById('s3LiveCard');
      if (lt >= 2.25) {
        liveCard.style.display = 'none';
      } else {
        liveCard.style.display = 'flex';
        liveCard.style.opacity = (1 - invLerp(2.0, 2.25, lt)).toFixed(3);
      }
      document.getElementById('s3YogiDone').style.opacity = easeOutCubic(invLerp(2.25, 2.75, lt)).toFixed(3);

      // Chat-only confetti fires at lt >= 2.4s
      const ct = Math.max(0, lt - 2.4);
      confPieces.forEach((p) => {
        if (ct <= 0) {
          p.el.style.opacity = '0';
          return;
        }
        const x = 190 + p.vx * ct;
        const y = 240 + p.vy * ct + 260 * ct * ct;
        const op = clamp(1 - invLerp(0.9, 1.9, ct));
        p.el.style.opacity = op.toFixed(3);
        p.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) rotate(' + (p.rot + ct * 260).toFixed(0) + 'deg)';
      });
    }

    // Scene 4: 5 Yogi Friends Lineup Bounce Outro (16.5 - 20.0s)
    if (t >= 16.2) {
      const lt = Math.max(0, t - 16.5);
      document.querySelectorAll('#s4Friends .friend-slot').forEach((slot, idx) => {
        const hop = Math.max(0, Math.sin(Math.max(0, lt - idx * 0.08) * 5.2));
        slot.style.transform = 'translateY(' + (-hop * 16).toFixed(1) + 'px)';
      });
    }
  };

  window.__renderPoster = function renderPoster() {
    scenes.forEach((s) => { s.el.style.display = 'none'; s.el.style.opacity = '0'; });
    posterEl.style.display = 'flex';
    posterEl.style.opacity = '1';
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
  for (const crf of [24, 26, 28, 30, 32]) {
    execFileSync(FFMPEG_BIN, [
      '-y',
      '-framerate', String(FPS),
      '-i', path.join(framesDir, 'frame_%05d.png'),
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-profile:v', 'high',
      '-level', '4.0',
      '-g', '60',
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
  throw new Error(`Promo MP4 ${outMp4} exceeded 1.5 MB budget (${finalSize} bytes)`);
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
    for (const snap of SCENE_SNAPSHOT_TIMES) {
      await client.eval(`window.__renderFrame(${snap.t})`);
      const shot = await client.send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
      });
      fs.writeFileSync(path.join(previewDir, `${variant}-${snap.name}`), Buffer.from(shot.data, 'base64'));
    }
  }

  // 3. Render 600 frames @ 30fps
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

  // 4. Encode MP4 (< 1.5 MB)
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

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-promo-v28-'));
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
