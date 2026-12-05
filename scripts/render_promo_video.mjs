#!/usr/bin/env node
// Handcrafted 15-second (450 frames @ 30fps, 1280x720) Cute Grok-Bot Animated Promo Film for Yogi v2.4.
// Drives headless Google Chrome deterministically frame-by-frame via CDP (window.__renderFrame(t)),
// captures lossless PNG frames, encodes crisp web-optimized H.264 MP4 (< 2.5 MB) with ffmpeg,
// and generates the hero poster + 5 act inspection keyframes.

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const landingAssetsDir = path.join(rootDir, 'landing/assets');
const outMp4 = path.join(landingAssetsDir, 'yogi-e2e-demo.mp4');
const outPoster = path.join(landingAssetsDir, 'yogi-e2e-demo-poster.png');
const previewDir = process.env.PROMO_PREVIEW_DIR || '';

const CHROME_BIN = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FFMPEG_BIN = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg';
const FFPROBE_BIN = process.env.FFPROBE_BIN || '/opt/homebrew/bin/ffprobe';

const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 30;
const DURATION_SEC = 15;
const TOTAL_FRAMES = FPS * DURATION_SEC; // 450 frames

// Representative timestamps for visual QA of each of the 5 acts
const ACT_SNAPSHOT_TIMES = [
  { name: 'act1.png', t: 1.75 },
  { name: 'act2.png', t: 4.55 },
  { name: 'act3.png', t: 7.90 },
  { name: 'act4.png', t: 11.65 },
  { name: 'act5.png', t: 14.35 },
];

const PROMO_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>Yogi v2.4 Promo Film Stage</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 1280px;
    height: 720px;
    overflow: hidden;
    background: #131211;
    color: #ffffff;
    font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard Variable', 'Pretendard', 'Noto Sans KR', sans-serif;
    -webkit-font-smoothing: antialiased;
    word-break: keep-all;
  }

  #stage {
    position: relative;
    width: 1280px;
    height: 720px;
    overflow: hidden;
    background: #131211;
  }

  .act {
    position: absolute;
    inset: 0;
    width: 1280px;
    height: 720px;
    opacity: 0;
    pointer-events: none;
    overflow: hidden;
    will-change: opacity, transform;
  }

  /* Shared subtle architectural dot background */
  .dots-dark {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(rgba(255, 255, 255, 0.07) 1px, transparent 1px);
    background-size: 28px 28px;
    mask-image: radial-gradient(ellipse 84% 80% at 50% 48%, #000 12%, transparent 86%);
    -webkit-mask-image: radial-gradient(ellipse 84% 80% at 50% 48%, #000 12%, transparent 86%);
  }

  .dots-light {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(rgba(19, 18, 17, 0.075) 1px, transparent 1px);
    background-size: 26px 26px;
    mask-image: radial-gradient(ellipse 88% 84% at 50% 50%, #000 15%, transparent 88%);
    -webkit-mask-image: radial-gradient(ellipse 88% 84% at 50% 50%, #000 15%, transparent 88%);
  }

  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 16px;
    border-radius: 9999px;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .eyebrow-dark {
    background: #1b1a18;
    border: 1px solid #2f2d2a;
    color: #c9c4bc;
  }
  .eyebrow-light {
    background: #ffffff;
    border: 1px solid rgba(19, 18, 17, 0.10);
    color: #55514b;
    box-shadow: 0 4px 14px rgba(19, 18, 17, 0.05);
  }
  .dot-glow {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: inline-block;
  }

  /* ===================== ACT 1: MEET YOGI ===================== */
  #act1 {
    background: #131211;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  .a1-aura {
    position: absolute;
    width: 680px;
    height: 520px;
    left: 50%;
    top: 39%;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    background: radial-gradient(circle, rgba(136, 92, 245, 0.34) 0%, rgba(136, 92, 245, 0.11) 42%, rgba(19, 18, 17, 0) 72%);
  }
  .a1-ring {
    position: absolute;
    width: 310px;
    height: 310px;
    left: 50%;
    top: 36%;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    border: 1px dashed rgba(255, 255, 255, 0.09);
  }
  .a1-hero-wrap {
    position: relative;
    z-index: 4;
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-bottom: 16px;
  }
  .a1-char-slot {
    width: 196px;
    height: 196px;
    display: grid;
    place-items: center;
    transform-origin: 50% 84%;
  }
  .a1-char-slot svg {
    filter: drop-shadow(0 26px 34px rgba(0, 0, 0, 0.56)) drop-shadow(0 0 36px rgba(136, 92, 245, 0.42));
  }
  .a1-shadow {
    width: 132px;
    height: 18px;
    margin-top: -10px;
    border-radius: 50%;
    background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0.62) 0%, rgba(0, 0, 0, 0) 72%);
  }
  .a1-spark {
    position: absolute;
    z-index: 5;
  }
  .a1-copy {
    position: relative;
    z-index: 4;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 16px;
  }
  .a1-title {
    margin: 0;
    font-size: 62px;
    font-weight: 800;
    line-height: 1.14;
    letter-spacing: -0.045em;
    color: #ffffff;
  }
  .a1-title .line {
    display: block;
  }
  .a1-title .grad {
    background: linear-gradient(94deg, #ffffff 8%, #d2c2ff 60%, #9b76f7 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .a1-pill {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 9px 20px;
    border-radius: 9999px;
    background: #1c1b19;
    border: 1px solid #312e2b;
    font-size: 16px;
    font-weight: 600;
    color: #e4e0d8;
    letter-spacing: -0.015em;
  }

  /* ===================== ACT 2: PERSISTENT TEAMMATES ===================== */
  #act2 {
    background:
      radial-gradient(640px 440px at 22% 52%, rgba(136, 92, 245, 0.16) 0%, transparent 72%),
      radial-gradient(520px 380px at 80% 34%, rgba(79, 187, 168, 0.14) 0%, transparent 72%),
      #131211;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 36px 64px 44px;
    gap: 24px;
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
    font-size: 42px;
    font-weight: 800;
    letter-spacing: -0.04em;
    line-height: 1.15;
    color: #ffffff;
  }
  .act-h2-dark {
    color: #131211;
  }

  .a2-window {
    position: relative;
    z-index: 3;
    width: 1020px;
    height: 468px;
    border-radius: 28px;
    background: #1b1a18;
    border: 1px solid rgba(255, 255, 255, 0.09);
    box-shadow: 0 36px 80px -22px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.07);
    display: grid;
    grid-template-columns: 92px 1fr;
    overflow: hidden;
  }
  .a2-rail {
    background: #151412;
    border-right: 1px solid #2b2927;
    padding: 20px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
  }
  .a2-rail-btn {
    position: relative;
    width: 58px;
    height: 58px;
    border-radius: 18px;
    background: #201f1d;
    border: 1.5px solid transparent;
    display: grid;
    place-items: center;
    transform-origin: 50% 80%;
  }
  .a2-rail-btn.active {
    background: #272523;
    border-color: rgba(136, 92, 245, 0.8);
    box-shadow: 0 0 0 4px rgba(136, 92, 245, 0.18);
  }
  .a2-rail-btn.active-mint {
    background: #222826;
    border-color: rgba(79, 187, 168, 0.88);
    box-shadow: 0 0 0 4px rgba(79, 187, 168, 0.22);
  }
  .a2-rail-dot {
    position: absolute;
    right: -3px;
    bottom: -3px;
    width: 13px;
    height: 13px;
    border-radius: 50%;
    border: 2.5px solid #151412;
  }
  .a2-rail-add {
    margin-top: auto;
    width: 48px;
    height: 48px;
    border-radius: 16px;
    border: 1.5px dashed #3d3a36;
    display: grid;
    place-items: center;
    color: #9d9992;
    font-size: 24px;
    font-weight: 500;
  }

  .a2-main {
    padding: 26px 30px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .a2-main-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .a2-main-title {
    font-size: 18px;
    font-weight: 700;
    color: #ffffff;
    letter-spacing: -0.02em;
  }
  .a2-main-sub {
    font-size: 13.5px;
    font-weight: 600;
    color: #9d9992;
    padding: 6px 14px;
    border-radius: 9999px;
    background: #232220;
    border: 1px solid #302e2b;
  }

  .a2-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 16px;
    flex: 1;
  }
  .a2-card {
    position: relative;
    border-radius: 22px;
    background: #22211e;
    border: 1.5px solid #302e2b;
    padding: 20px 22px;
    display: flex;
    align-items: center;
    gap: 18px;
    overflow: hidden;
  }
  .a2-card-avatar {
    flex: none;
    width: 78px;
    height: 78px;
    border-radius: 22px;
    background: #171614;
    border: 1px solid rgba(255, 255, 255, 0.06);
    display: grid;
    place-items: center;
    transform-origin: 50% 80%;
  }
  .a2-card-info {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .a2-card-top {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .a2-card-name {
    font-size: 20px;
    font-weight: 750;
    color: #ffffff;
    letter-spacing: -0.025em;
  }
  .a2-card-tag {
    font-size: 11.5px;
    font-weight: 700;
    padding: 3px 9px;
    border-radius: 9999px;
  }
  .a2-card-role {
    font-size: 14.5px;
    color: #b5b0a8;
    line-height: 1.4;
  }
  .a2-card-rule {
    font-size: 12.5px;
    color: #7d7971;
  }

  /* ===================== ACT 3: BACKGROUND MAGIC & OS ALERT ===================== */
  #act3 {
    background:
      radial-gradient(620px 420px at 72% 24%, rgba(79, 187, 168, 0.16) 0%, transparent 70%),
      radial-gradient(480px 360px at 22% 78%, rgba(136, 92, 245, 0.13) 0%, transparent 72%),
      #131211;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 34px 58px 42px;
    gap: 22px;
  }
  .a3-browser-wrap {
    position: relative;
    z-index: 3;
    width: 1080px;
    height: 478px;
  }
  .a3-browser {
    width: 100%;
    height: 100%;
    border-radius: 26px;
    background: #1b1a18;
    border: 1px solid rgba(255, 255, 255, 0.10);
    box-shadow: 0 38px 82px -24px rgba(0, 0, 0, 0.82);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .a3-tabstrip {
    height: 54px;
    background: #141312;
    border-bottom: 1px solid #2b2927;
    padding: 10px 18px 0;
    display: flex;
    align-items: flex-end;
    gap: 10px;
  }
  .a3-lights {
    display: flex;
    gap: 7px;
    align-self: center;
    margin-bottom: 8px;
    margin-right: 10px;
  }
  .a3-lights i {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    display: block;
  }
  .a3-tab-active {
    height: 42px;
    padding: 0 18px;
    border-radius: 14px 14px 0 0;
    background: #232220;
    border: 1px solid #32302d;
    border-bottom: 0;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 13.5px;
    font-weight: 650;
    color: #ffffff;
  }
  .a3-tab-group {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding-bottom: 6px;
    margin-left: 4px;
  }
  .a3-group-pill {
    height: 28px;
    padding: 0 12px;
    border-radius: 8px;
    background: #4fbba8;
    color: #131211;
    font-size: 12.5px;
    font-weight: 800;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    box-shadow: 0 0 18px rgba(79, 187, 168, 0.32);
  }
  .a3-bg-tab {
    position: relative;
    height: 36px;
    padding: 0 14px;
    border-radius: 11px 11px 0 0;
    background: #1d2422;
    border: 1px solid rgba(79, 187, 168, 0.42);
    border-bottom: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
    color: #d7f5ef;
    overflow: hidden;
  }
  .a3-bg-shimmer {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 3px;
    background: linear-gradient(90deg, #4fbba8, #80ffe8, #00c853);
  }
  .a3-group-line {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2.5px;
    border-radius: 2px;
    background: #4fbba8;
  }

  /* Main Calm Reading Page (undisturbed) */
  .a3-page {
    position: relative;
    flex: 1;
    background: #f9f8f5;
    color: #131211;
    padding: 34px 54px;
    overflow: hidden;
  }
  .a3-article {
    max-width: 540px;
  }
  .a3-article-kicker {
    font-size: 12px;
    font-weight: 700;
    color: #885cf5;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    margin-bottom: 8px;
  }
  .a3-article h3 {
    margin: 0 0 14px;
    font-size: 28px;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: #131211;
  }
  .a3-article p {
    margin: 0 0 14px;
    font-size: 15.5px;
    line-height: 1.65;
    color: #46433e;
  }
  .a3-skeleton-card {
    margin-top: 18px;
    padding: 18px 22px;
    border-radius: 16px;
    background: #ffffff;
    border: 1px solid rgba(19, 18, 17, 0.08);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .a3-reading-badge {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    font-weight: 650;
    color: #131211;
  }
  .a3-reading-sub {
    font-size: 13px;
    color: #7b766e;
  }

  /* Bottom-left non-intrusive background progress chip */
  .a3-bg-chip {
    position: absolute;
    left: 26px;
    bottom: 24px;
    width: 380px;
    padding: 14px 18px;
    border-radius: 18px;
    background: rgba(19, 18, 17, 0.94);
    border: 1px solid rgba(79, 187, 168, 0.36);
    box-shadow: 0 20px 44px -12px rgba(0, 0, 0, 0.45);
    color: #ffffff;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .a3-bg-chip-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 13.5px;
    font-weight: 650;
  }
  .a3-bg-chip-left {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  .a3-bar-track {
    width: 100%;
    height: 7px;
    border-radius: 9999px;
    background: rgba(255, 255, 255, 0.10);
    overflow: hidden;
  }
  .a3-bar-fill {
    height: 100%;
    border-radius: 9999px;
    background: linear-gradient(90deg, #4fbba8, #00c853);
  }

  /* Flying Mint Clover */
  .a3-hopper {
    position: absolute;
    z-index: 20;
    left: 0;
    top: 0;
    width: 78px;
    height: 78px;
    display: grid;
    place-items: center;
    transform-origin: 50% 80%;
  }
  .a3-hopper svg {
    filter: drop-shadow(0 16px 24px rgba(0, 0, 0, 0.46)) drop-shadow(0 0 22px rgba(79, 187, 168, 0.48));
  }
  .a3-splash {
    position: absolute;
    z-index: 15;
    width: 64px;
    height: 64px;
    border-radius: 50%;
    border: 3px solid #4fbba8;
    pointer-events: none;
  }

  /* Frosted macOS-style OS Desktop Notification (Top-Right) */
  .a3-os-notif {
    position: absolute;
    top: 72px;
    right: 22px;
    z-index: 30;
    width: 392px;
    padding: 16px 18px;
    border-radius: 22px;
    background: rgba(24, 23, 22, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.16);
    box-shadow:
      0 26px 56px -14px rgba(0, 0, 0, 0.72),
      0 0 0 1px rgba(79, 187, 168, 0.28),
      inset 0 1px 0 rgba(255, 255, 255, 0.10);
    display: flex;
    align-items: center;
    gap: 14px;
    color: #ffffff;
  }
  .a3-notif-icon {
    position: relative;
    flex: none;
    width: 52px;
    height: 52px;
    border-radius: 15px;
    background: #1b2523;
    border: 1px solid rgba(79, 187, 168, 0.42);
    display: grid;
    place-items: center;
  }
  .a3-notif-check {
    position: absolute;
    right: -4px;
    bottom: -4px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: #00c853;
    border: 2.5px solid #181716;
    color: #ffffff;
    font-size: 11px;
    font-weight: 900;
    display: grid;
    place-items: center;
  }
  .a3-notif-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .a3-notif-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .a3-notif-title {
    font-size: 15px;
    font-weight: 750;
    color: #ffffff;
    letter-spacing: -0.02em;
  }
  .a3-notif-time {
    font-size: 12px;
    color: #9d9992;
  }
  .a3-notif-msg {
    font-size: 13.5px;
    color: #d6d3cd;
    line-height: 1.35;
  }
  .a3-notif-cta {
    margin-top: 3px;
    font-size: 12px;
    font-weight: 700;
    color: #4fbba8;
  }

  /* ===================== ACT 4: CANVAS, LIVE SUBTITLES & ARTIFACTS ===================== */
  #act4 {
    background:
      radial-gradient(560px 420px at 18% 20%, rgba(136, 92, 245, 0.11) 0%, transparent 72%),
      radial-gradient(520px 380px at 84% 76%, rgba(79, 187, 168, 0.12) 0%, transparent 72%),
      #f9f8f5;
    color: #131211;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 32px 58px 28px;
    gap: 20px;
  }
  .a4-workspace {
    position: relative;
    z-index: 3;
    width: 1140px;
    height: 444px;
    display: grid;
    grid-template-columns: 1.34fr 0.66fr;
    gap: 22px;
    align-items: stretch;
  }
  .a4-canvas-card {
    position: relative;
    border-radius: 26px;
    background: #ffffff;
    border: 1px solid rgba(19, 18, 17, 0.09);
    box-shadow: 0 22px 54px -18px rgba(19, 18, 17, 0.12);
    padding: 20px 24px 18px;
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
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 6px 14px;
    border-radius: 9999px;
    background: #f4f1ff;
    border: 1px solid rgba(136, 92, 245, 0.25);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 16px;
    font-weight: 750;
    color: #6b40d9;
  }
  .a4-tool-tag {
    font-size: 12.5px;
    font-weight: 650;
    color: #7c7770;
    padding: 5px 12px;
    border-radius: 9999px;
    background: #f5f3ef;
    border: 1px solid rgba(19, 18, 17, 0.08);
  }
  .a4-board {
    position: relative;
    flex: 1;
    border-radius: 18px;
    background: #fcfbf9;
    border: 1px solid rgba(19, 18, 17, 0.07);
    overflow: hidden;
  }
  .a4-cursor-wrap {
    position: absolute;
    left: 0;
    top: 0;
    width: 56px;
    height: 56px;
    pointer-events: none;
    z-index: 6;
  }
  .a4-cursor-wrap svg {
    filter: drop-shadow(0 10px 16px rgba(136, 92, 245, 0.36));
  }

  /* Right Artifact Cards */
  .a4-artifacts {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .a4-art-card {
    border-radius: 24px;
    background: #ffffff;
    border: 1px solid rgba(19, 18, 17, 0.09);
    box-shadow: 0 20px 44px -16px rgba(19, 18, 17, 0.12);
    padding: 18px 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    transform-origin: center;
  }
  .a4-xlsx-top {
    display: flex;
    align-items: center;
    gap: 13px;
  }
  .a4-xlsx-icon {
    width: 46px;
    height: 46px;
    border-radius: 14px;
    background: linear-gradient(135deg, #16a34a, #00c853);
    color: #ffffff;
    font-size: 13px;
    font-weight: 850;
    display: grid;
    place-items: center;
    letter-spacing: -0.02em;
    box-shadow: 0 8px 18px rgba(0, 200, 83, 0.28);
  }
  .a4-art-title {
    font-size: 15.5px;
    font-weight: 750;
    color: #131211;
    letter-spacing: -0.02em;
  }
  .a4-art-sub {
    font-size: 12.5px;
    font-weight: 600;
    color: #15803d;
    margin-top: 2px;
  }
  .a4-mini-table {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .a4-mini-row {
    display: grid;
    grid-template-columns: 1fr 0.9fr 0.7fr;
    gap: 8px;
    padding: 7px 10px;
    border-radius: 9px;
    background: #f5f4f0;
    font-size: 11.5px;
    font-weight: 600;
    color: #3f3d39;
  }
  .a4-mini-row.head {
    background: #eefaf2;
    color: #15803d;
    font-weight: 750;
  }

  .a4-img-card {
    flex: 1;
    padding: 14px 16px 15px;
    gap: 10px;
  }
  .a4-artwork-frame {
    position: relative;
    width: 100%;
    height: 144px;
    border-radius: 16px;
    overflow: hidden;
    border: 1px solid rgba(19, 18, 17, 0.08);
  }
  .a4-artwork-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .a4-img-badge {
    font-size: 11.5px;
    font-weight: 750;
    color: #6b40d9;
    background: #f2edff;
    padding: 4px 10px;
    border-radius: 9999px;
  }

  /* HeyClicky Bottom Live Voice Subtitle Pill */
  .a4-voice-pill {
    position: absolute;
    left: 50%;
    bottom: 24px;
    z-index: 20;
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 15px 26px 15px 18px;
    border-radius: 22px;
    background: rgba(14, 14, 13, 0.94);
    border: 1.5px solid rgba(136, 92, 245, 0.56);
    box-shadow:
      0 22px 48px -12px rgba(0, 0, 0, 0.44),
      0 0 28px rgba(136, 92, 245, 0.24);
    color: #ffffff;
    white-space: nowrap;
  }
  .a4-voice-eq {
    display: inline-flex;
    align-items: center;
    gap: 3.5px;
    height: 24px;
  }
  .a4-voice-eq i {
    width: 3.5px;
    border-radius: 4px;
    background: #a582f9;
    display: block;
  }
  .a4-voice-text {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #ffffff;
  }

  /* ===================== ACT 5: LIVING 6-SHAPE OUTRO ===================== */
  #act5 {
    background:
      radial-gradient(640px 440px at 50% 34%, rgba(136, 92, 245, 0.25) 0%, transparent 72%),
      radial-gradient(440px 320px at 20% 72%, rgba(79, 187, 168, 0.14) 0%, transparent 72%),
      radial-gradient(440px 320px at 82% 72%, rgba(245, 158, 11, 0.12) 0%, transparent 72%),
      #131211;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 28px;
    padding: 40px 64px;
  }
  .a5-parade {
    position: relative;
    z-index: 3;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    gap: 34px;
    height: 156px;
  }
  .a5-pet-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  .a5-pet-slot {
    width: 102px;
    height: 102px;
    display: grid;
    place-items: center;
    transform-origin: 50% 84%;
  }
  .a5-pet-slot svg {
    filter: drop-shadow(0 18px 24px rgba(0, 0, 0, 0.52));
  }
  .a5-pet-shadow {
    width: 68px;
    height: 11px;
    border-radius: 50%;
    background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0.56) 0%, rgba(0, 0, 0, 0) 74%);
  }

  .a5-brand-block {
    position: relative;
    z-index: 3;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 14px;
  }
  .a5-lockup {
    display: inline-flex;
    align-items: center;
    gap: 14px;
  }
  .a5-brand-text {
    font-size: 56px;
    font-weight: 850;
    letter-spacing: -0.045em;
    color: #ffffff;
    line-height: 1;
  }
  .a5-brand-en {
    font-size: 28px;
    font-weight: 650;
    color: #9d9992;
    letter-spacing: -0.02em;
    padding-top: 8px;
  }
  .a5-tagline {
    margin: 0;
    font-size: 23px;
    font-weight: 550;
    color: #c9c4bc;
    letter-spacing: -0.02em;
  }

  .a5-cta-row {
    position: relative;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 14px;
    margin-top: 4px;
  }
  .a5-btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    height: 58px;
    padding: 0 32px;
    border-radius: 9999px;
    background: #ffffff;
    color: #131211;
    font-size: 20px;
    font-weight: 800;
    letter-spacing: -0.025em;
    box-shadow: 0 18px 40px -12px rgba(255, 255, 255, 0.24);
  }
  .a5-trial-badge {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    height: 58px;
    padding: 0 24px;
    border-radius: 9999px;
    background: rgba(0, 200, 83, 0.14);
    border: 1.5px solid rgba(0, 200, 83, 0.45);
    color: #4ade80;
    font-size: 18px;
    font-weight: 750;
    letter-spacing: -0.02em;
  }
  .a5-url {
    position: relative;
    z-index: 3;
    font-size: 15px;
    font-weight: 600;
    color: #7d7971;
    letter-spacing: 0.01em;
  }

  /* ===================== POSTER OVERLAY MODE ===================== */
  #posterMode {
    position: absolute;
    inset: 0;
    width: 1280px;
    height: 720px;
    display: none;
    background:
      radial-gradient(700px 500px at 50% 42%, rgba(136, 92, 245, 0.28) 0%, rgba(79, 187, 168, 0.08) 46%, transparent 74%),
      #131211;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 24px;
    padding: 46px 64px;
  }
  .pm-squad {
    position: relative;
    z-index: 3;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    gap: 28px;
  }
  .pm-title {
    position: relative;
    z-index: 3;
    margin: 0;
    text-align: center;
    font-size: 56px;
    font-weight: 850;
    line-height: 1.14;
    letter-spacing: -0.045em;
    color: #ffffff;
  }
  .pm-title span {
    background: linear-gradient(96deg, #ffffff 10%, #d2c2ff 60%, #9b76f7 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .pm-pills {
    position: relative;
    z-index: 3;
    display: flex;
    gap: 12px;
  }
  .pm-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 10px 18px;
    border-radius: 9999px;
    background: #1c1b19;
    border: 1px solid #302d2a;
    font-size: 15.5px;
    font-weight: 650;
    color: #ece9e3;
  }
</style>
</head>
<body>
<div id="stage">
  <!-- ACT 1: MEET YOGI (0.0 - 2.6s) -->
  <section class="act" id="act1">
    <div class="dots-dark"></div>
    <div class="a1-aura" id="a1Aura"></div>
    <div class="a1-ring" id="a1Ring"></div>

    <div class="a1-hero-wrap">
      <svg class="a1-spark" id="a1Spark1" style="right:-42px;top:14px" width="28" height="28" viewBox="0 0 28 28" fill="none">
        <path d="M14 2 L16.4 11.6 L26 14 L16.4 16.4 L14 26 L11.6 16.4 L2 14 L11.6 11.6 Z" fill="#c4b5fd"/>
      </svg>
      <svg class="a1-spark" id="a1Spark2" style="left:-46px;bottom:26px" width="18" height="18" viewBox="0 0 28 28" fill="none">
        <path d="M14 2 L16.4 11.6 L26 14 L16.4 16.4 L14 26 L11.6 16.4 L2 14 L11.6 11.6 Z" fill="#4fbba8"/>
      </svg>
      <div class="a1-char-slot" id="a1HeroChar"></div>
      <div class="a1-shadow" id="a1Shadow"></div>
    </div>

    <div class="a1-copy">
      <div class="a1-pill" id="a1SubPill">
        <i class="dot-glow" style="background:#885cf5;box-shadow:0 0 10px #885cf5"></i>
        <span>Chrome AI 동반자 · Yogi</span>
      </div>
      <h1 class="a1-title">
        <span class="line" id="a1Line1">말로 부탁하면,</span>
        <span class="line grad" id="a1Line2">요기가 직접 해결해요.</span>
      </h1>
    </div>
  </section>

  <!-- ACT 2: PERSISTENT TEAMMATES (2.5 - 5.65s) -->
  <section class="act" id="act2">
    <div class="dots-dark"></div>
    <div class="act-head" id="a2Head">
      <div class="eyebrow eyebrow-dark">
        <i class="dot-glow" style="background:#885cf5;box-shadow:0 0 10px #885cf5"></i>
        <span>PERSISTENT TEAMMATES</span>
      </div>
      <h2 class="act-h2">각자 역할이 다른 나만의 요기 팀메이트</h2>
    </div>

    <div class="a2-window" id="a2Window">
      <aside class="a2-rail">
        <div class="a2-rail-btn active" id="a2Rail0">
          <div id="a2RailChar0"></div>
          <i class="a2-rail-dot" style="background:#00c853"></i>
        </div>
        <div class="a2-rail-btn" id="a2Rail1">
          <div id="a2RailChar1"></div>
          <i class="a2-rail-dot" style="background:#4fbba8"></i>
        </div>
        <div class="a2-rail-btn" id="a2Rail2">
          <div id="a2RailChar2"></div>
          <i class="a2-rail-dot" style="background:#4080ff"></i>
        </div>
        <div class="a2-rail-btn" id="a2Rail3">
          <div id="a2RailChar3"></div>
          <i class="a2-rail-dot" style="background:#f97316"></i>
        </div>
        <div class="a2-rail-add" id="a2RailAdd">+</div>
      </aside>

      <div class="a2-main">
        <div class="a2-main-bar">
          <span class="a2-main-title">내 요기 팀메이트 · 4명 대기 중</span>
          <span class="a2-main-sub">역할·성격·외형 영구 저장</span>
        </div>
        <div class="a2-grid">
          <div class="a2-card" id="a2Card0">
            <div class="a2-card-avatar" id="a2CardChar0"></div>
            <div class="a2-card-info">
              <div class="a2-card-top">
                <span class="a2-card-name">요기</span>
                <span class="a2-card-tag" style="background:rgba(136,92,245,0.20);color:#c4b5fd">기본</span>
              </div>
              <div class="a2-card-role">화면 클릭 · 입력 · 즉시 해결</div>
              <div class="a2-card-rule">항상 함께하는 메인 동반자</div>
            </div>
          </div>

          <div class="a2-card" id="a2Card1">
            <div class="a2-card-avatar" id="a2CardChar1"></div>
            <div class="a2-card-info">
              <div class="a2-card-top">
                <span class="a2-card-name">리서치 요기</span>
                <span class="a2-card-tag" style="background:rgba(79,187,168,0.20);color:#7fe3d2">조사</span>
              </div>
              <div class="a2-card-role">여러 사이트 비교 · 표 요약</div>
              <div class="a2-card-rule">백그라운드 탭에서 조용히 실행</div>
            </div>
          </div>

          <div class="a2-card" id="a2Card2">
            <div class="a2-card-avatar" id="a2CardChar2"></div>
            <div class="a2-card-info">
              <div class="a2-card-top">
                <span class="a2-card-name">정리 요기</span>
                <span class="a2-card-tag" style="background:rgba(64,128,255,0.20);color:#8bb4ff">문서</span>
              </div>
              <div class="a2-card-role">보고서 · .xlsx 스프레드시트</div>
              <div class="a2-card-rule">핵심 수치만 깔끔하게 파일로</div>
            </div>
          </div>

          <div class="a2-card" id="a2Card3">
            <div class="a2-card-avatar" id="a2CardChar3"></div>
            <div class="a2-card-info">
              <div class="a2-card-top">
                <span class="a2-card-name">쇼핑 요기</span>
                <span class="a2-card-tag" style="background:rgba(249,115,22,0.20);color:#fdba74">탐색</span>
              </div>
              <div class="a2-card-role">옵션 비교 · 최저가 추적</div>
              <div class="a2-card-rule">결제 전에는 항상 멈춰서 확인</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- ACT 3: BACKGROUND MAGIC & OS ALERT (5.5 - 8.65s) -->
  <section class="act" id="act3">
    <div class="dots-dark"></div>
    <div class="act-head" id="a3Head">
      <div class="eyebrow eyebrow-dark">
        <i class="dot-glow" style="background:#4fbba8;box-shadow:0 0 10px #4fbba8"></i>
        <span>BACKGROUND TAB GROUP · OS ALERT</span>
      </div>
      <h2 class="act-h2">방해 없이 백그라운드로, 끝나면 바로 알림</h2>
    </div>

    <div class="a3-browser-wrap" id="a3BrowserWrap">
      <div class="a3-browser">
        <div class="a3-tabstrip">
          <span class="a3-lights">
            <i style="background:#ff5f57"></i>
            <i style="background:#febc2e"></i>
            <i style="background:#28c840"></i>
          </span>
          <div class="a3-tab-active">
            <span style="width:9px;height:9px;border-radius:3px;background:#885cf5"></span>
            <span>읽고 있는 기사 · 2026 디자인 리포트</span>
          </div>
          <div class="a3-tab-group" id="a3TabGroup">
            <span class="a3-group-pill">요기</span>
            <div class="a3-bg-tab">
              <span id="a3MiniFavicon" style="display:grid;place-items:center"></span>
              <span>리서치 요기 · 비교표 조사</span>
              <div class="a3-bg-shimmer" id="a3TabShimmer" style="width:0%"></div>
            </div>
            <div class="a3-group-line"></div>
          </div>
        </div>

        <div class="a3-page">
          <div class="a3-article" id="a3Article">
            <div class="a3-article-kicker">READING TAB · UNINTERRUPTED</div>
            <h3>내 작업 흐름은 그대로 유지하세요</h3>
            <p>중요한 문서를 읽거나 메일을 쓰는 동안, 요기 팀메이트는 별도 탭 그룹 뒤에서 조용히 자료를 모으고 표를 정리해요.</p>
            <p>현재 보고 있는 탭을 빼앗거나 화면을 가리지 않고, 모든 조사가 끝나면 OS 알림으로 바로 알려줍니다.</p>
            <div class="a3-skeleton-card">
              <div>
                <div class="a3-reading-badge">● 현재 탭 포커스 100% 유지 중</div>
                <div class="a3-reading-sub" style="margin-top:4px">스크롤·입력 간섭 없이 자유롭게 브라우징</div>
              </div>
              <span style="padding:6px 13px;border-radius:999px;background:#eefaf2;color:#15803d;font-size:12.5px;font-weight:700">방해 0%</span>
            </div>
          </div>

          <div class="a3-bg-chip" id="a3BgChip">
            <div class="a3-bg-chip-top">
              <span class="a3-bg-chip-left">
                <i class="dot-glow" id="a3ChipDot" style="background:#4fbba8;box-shadow:0 0 8px #4fbba8"></i>
                <span id="a3ChipLabel">리서치 요기 · 백그라운드 실행 중</span>
              </span>
              <span id="a3ChipPct" style="color:#4fbba8;font-variant-numeric:tabular-nums">25%</span>
            </div>
            <div class="a3-bar-track">
              <div class="a3-bar-fill" id="a3BarFill" style="width:25%"></div>
            </div>
          </div>
        </div>
      </div>

      <!-- Flying Mint Clover hopping into the tab group -->
      <div class="a3-hopper" id="a3Hopper"></div>
      <div class="a3-splash" id="a3Splash" style="left:470px;top:-4px;opacity:0"></div>

      <!-- Frosted macOS-style OS Desktop Notification -->
      <div class="a3-os-notif" id="a3Notif">
        <div class="a3-notif-icon">
          <div id="a3NotifChar"></div>
          <span class="a3-notif-check">✓</span>
        </div>
        <div class="a3-notif-body">
          <div class="a3-notif-row">
            <span class="a3-notif-title">리서치 요기 · 작업 완료!</span>
            <span class="a3-notif-time">방금 전</span>
          </div>
          <div class="a3-notif-msg">비교표 정리가 끝났어요</div>
          <div class="a3-notif-cta">클릭해서 결과 탭 바로 열기 →</div>
        </div>
      </div>
    </div>
  </section>

  <!-- ACT 4: CANVAS, HEYCLICKY LIVE SUBTITLES & ARTIFACTS (8.5 - 12.65s) -->
  <section class="act" id="act4">
    <div class="dots-light"></div>
    <div class="act-head" id="a4Head">
      <div class="eyebrow eyebrow-light">
        <i class="dot-glow" style="background:#885cf5"></i>
        <span>CANVAS · LIVE VOICE SUBTITLES · FILES &amp; IMAGES</span>
      </div>
      <h2 class="act-h2 act-h2-dark">캔버스 작도부터 음성 자막, 파일·이미지 생성까지</h2>
    </div>

    <div class="a4-workspace">
      <div class="a4-canvas-card" id="a4CanvasCard">
        <div class="a4-card-head">
          <span class="a4-eq-pill">y = x³ − 3x</span>
          <span class="a4-tool-tag">draw_canvas · annotate</span>
        </div>
        <div class="a4-board">
          <svg id="a4Svg" width="100%" height="100%" viewBox="0 0 690 356" fill="none">
            <!-- Soft coordinate grid -->
            <g stroke="#131211" stroke-opacity="0.06" stroke-width="1">
              <line x1="95" y1="0" x2="95" y2="356"/>
              <line x1="178" y1="0" x2="178" y2="356"/>
              <line x1="261" y1="0" x2="261" y2="356"/>
              <line x1="429" y1="0" x2="429" y2="356"/>
              <line x1="512" y1="0" x2="512" y2="356"/>
              <line x1="595" y1="0" x2="595" y2="356"/>
              <line x1="0" y1="58" x2="690" y2="58"/>
              <line x1="0" y1="118" x2="690" y2="118"/>
              <line x1="0" y1="238" x2="690" y2="238"/>
              <line x1="0" y1="298" x2="690" y2="298"/>
            </g>
            <!-- Axes -->
            <g stroke="#131211" stroke-opacity="0.28" stroke-width="1.6">
              <line x1="24" y1="178" x2="666" y2="178"/>
              <line x1="345" y1="16" x2="345" y2="340"/>
            </g>
            <text x="654" y="168" fill="#7c7770" font-size="13" font-weight="700">x</text>
            <text x="356" y="30" fill="#7c7770" font-size="13" font-weight="700">y</text>
            <text x="326" y="198" fill="#7c7770" font-size="12" font-weight="600">O</text>

            <!-- Glowing Aura Curve + Crisp Primary Cubic Curve -->
            <path id="a4CurveGlow" stroke="#885cf5" stroke-opacity="0.28" stroke-width="12" stroke-linecap="round" fill="none"/>
            <path id="a4CurvePath" stroke="#885cf5" stroke-width="4.5" stroke-linecap="round" fill="none"/>

            <!-- Highlight Annotation at Local Max (-1, 2) => svg(261, 98) -->
            <g id="a4Highlight" opacity="0">
              <circle cx="261" cy="98" r="18" stroke="#ef4444" stroke-width="2.8" fill="rgba(239,68,68,0.14)"/>
              <circle cx="261" cy="98" r="5" fill="#ef4444"/>
              <rect x="134" y="54" width="110" height="30" rx="15" fill="#ef4444"/>
              <text x="189" y="73" text-anchor="middle" fill="#ffffff" font-size="12.5" font-weight="700">극댓값 (-1, 2)</text>
            </g>
          </svg>
          <div class="a4-cursor-wrap" id="a4YogiCursor"></div>
        </div>
      </div>

      <div class="a4-artifacts">
        <!-- Artifact 1: .xlsx report card -->
        <div class="a4-art-card" id="a4XlsxCard">
          <div class="a4-xlsx-top">
            <div class="a4-xlsx-icon">.xlsx</div>
            <div>
              <div class="a4-art-title">요기_비교표_보고서.xlsx</div>
              <div class="a4-art-sub">✓ 생성 및 다운로드 완료 · 42 KB</div>
            </div>
          </div>
          <div class="a4-mini-table">
            <div class="a4-mini-row head"><span>항목</span><span>분석 요약</span><span>점수</span></div>
            <div class="a4-mini-row"><span>팀메이트</span><span>최대 6명 병렬</span><span>9.9</span></div>
            <div class="a4-mini-row"><span>백그라운드</span><span>방해 없이 완료</span><span>9.8</span></div>
          </div>
        </div>

        <!-- Artifact 2: Generated Artwork Card -->
        <div class="a4-art-card a4-img-card" id="a4ImgCard">
          <div class="a4-artwork-frame">
            <svg width="100%" height="100%" viewBox="0 0 340 144" preserveAspectRatio="xMidYMid slice">
              <defs>
                <linearGradient id="artSky" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#1b1433"/>
                  <stop offset="48%" stop-color="#6d43d8"/>
                  <stop offset="82%" stop-color="#f97316"/>
                  <stop offset="100%" stop-color="#fbbf24"/>
                </linearGradient>
                <radialGradient id="artSun" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stop-color="#fff7d6"/>
                  <stop offset="55%" stop-color="#fde047" stop-opacity="0.85"/>
                  <stop offset="100%" stop-color="#f97316" stop-opacity="0"/>
                </radialGradient>
                <linearGradient id="artHill1" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#31225c"/>
                  <stop offset="100%" stop-color="#161224"/>
                </linearGradient>
                <linearGradient id="artHill2" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#4fbba8" stop-opacity="0.82"/>
                  <stop offset="100%" stop-color="#153533"/>
                </linearGradient>
              </defs>
              <rect width="340" height="144" fill="url(#artSky)"/>
              <circle cx="242" cy="54" r="52" fill="url(#artSun)"/>
              <circle cx="242" cy="54" r="22" fill="#fffbeb"/>
              <!-- Crisp starry dots -->
              <circle cx="48" cy="28" r="2" fill="#ffffff" opacity="0.85"/>
              <circle cx="96" cy="42" r="1.4" fill="#ffffff" opacity="0.7"/>
              <circle cx="146" cy="22" r="2.2" fill="#e9d5ff" opacity="0.9"/>
              <circle cx="298" cy="26" r="1.6" fill="#ffffff" opacity="0.75"/>
              <!-- Stylized layered hills & glassy lake reflection -->
              <path d="M0 112 Q85 52 178 96 T340 84 L340 144 L0 144 Z" fill="url(#artHill1)"/>
              <path d="M0 124 Q102 88 214 116 T340 104 L340 144 L0 144 Z" fill="url(#artHill2)" opacity="0.78"/>
              <path d="M196 126 Q242 119 288 126" stroke="#fff7d6" stroke-width="2.4" stroke-linecap="round" opacity="0.75"/>
              <path d="M214 134 Q242 130 272 134" stroke="#fde047" stroke-width="1.8" stroke-linecap="round" opacity="0.55"/>
            </svg>
          </div>
          <div class="a4-artwork-meta">
            <span class="a4-art-title" style="font-size:14.5px">발표_커버_이미지.png</span>
            <span class="a4-img-badge">이미지 생성 완료</span>
          </div>
        </div>
      </div>
    </div>

    <!-- HeyClicky Live Voice Subtitle Pill -->
    <div class="a4-voice-pill" id="a4VoicePill">
      <div id="a4VoiceAvatar" style="display:grid;place-items:center"></div>
      <div class="a4-voice-eq" id="a4VoiceEq">
        <i style="height:10px"></i>
        <i style="height:20px"></i>
        <i style="height:14px"></i>
        <i style="height:22px"></i>
        <i style="height:12px"></i>
      </div>
      <span class="a4-voice-text" id="a4VoiceText">그래프 완성! 보고서랑 이미지도 바로 만들었어요</span>
    </div>
  </section>

  <!-- ACT 5: CUTE LIVING 6-SHAPE SQUAD OUTRO (12.5 - 15.0s) -->
  <section class="act" id="act5">
    <div class="dots-dark"></div>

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
        <span class="a5-brand-text">요기</span>
        <span class="a5-brand-en">Yogi</span>
      </div>
      <p class="a5-tagline">말로 부탁하면, 크롬에서 직접 해결하는 나만의 AI 팀메이트</p>
    </div>

    <div class="a5-cta-row" id="a5Cta">
      <div class="a5-btn-primary">
        <span>지금 Chrome에 추가</span>
        <span style="font-size:21px;line-height:1">→</span>
      </div>
      <div class="a5-trial-badge">
        <i class="dot-glow" style="background:#00c853;box-shadow:0 0 10px #00c853"></i>
        <span>7일 무료 Pro 체험</span>
      </div>
    </div>

    <div class="a5-url" id="a5Url">yogi-yogi.vercel.app</div>
  </section>

  <!-- DEDICATED HERO POSTER LAYER -->
  <section id="posterMode">
    <div class="dots-dark"></div>
    <div class="eyebrow eyebrow-dark" style="position:relative;z-index:3">
      <i class="dot-glow" style="background:#885cf5;box-shadow:0 0 10px #885cf5"></i>
      <span>YOGI V2.4 · 요기 프로모 필름</span>
    </div>
    <div class="pm-squad" id="pmSquad"></div>
    <h1 class="pm-title">말로 부탁하면,<br><span>요기가 직접 해결해요.</span></h1>
    <div class="pm-pills">
      <span class="pm-pill"><i class="dot-glow" style="background:#885cf5"></i>나만의 AI 팀메이트</span>
      <span class="pm-pill"><i class="dot-glow" style="background:#4fbba8"></i>백그라운드 실행 · OS 알림</span>
      <span class="pm-pill"><i class="dot-glow" style="background:#f97316"></i>캔버스 · 음성 자막 · 파일/이미지 생성</span>
    </div>
  </section>
</div>

<script>
(() => {
  // === Math & Spring Easing Primitives (100% deterministic from t) ===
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

  // === Unified Grok-Bot Living SVG Builder (matches extension/content/pet-renderer.js) ===
  let gradSeq = 0;
  function hexToRgb(hex) {
    return {
      r: parseInt(hex.slice(1, 3), 16),
      g: parseInt(hex.slice(3, 5), 16),
      b: parseInt(hex.slice(5, 7), 16),
    };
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

  // === Mount Static Characters Into Every Act ===
  const a1HeroChar = document.getElementById('a1HeroChar');
  a1HeroChar.innerHTML = buildPetSvg({ shape: 'cursor', color: '#885cf5', eyes: 'classic', size: 186, idPrefix: 'a1' });

  const TEAM_SPECS = [
    { shape: 'cursor', color: '#885cf5', eyes: 'classic', accessory: 'none' },
    { shape: 'clover', color: '#4fbba8', eyes: 'happy', accessory: 'none' },
    { shape: 'squircle', color: '#4080ff', eyes: 'classic', accessory: 'glasses' },
    { shape: 'bean', color: '#f97316', eyes: 'wink', accessory: 'none' },
  ];
  const a2RailChars = [], a2CardChars = [];
  TEAM_SPECS.forEach((spec, idx) => {
    const rc = document.getElementById('a2RailChar' + idx);
    rc.innerHTML = buildPetSvg({ ...spec, size: 38, idPrefix: 'a2r' + idx });
    a2RailChars.push(rc);
    const cc = document.getElementById('a2CardChar' + idx);
    cc.innerHTML = buildPetSvg({ ...spec, size: 58, idPrefix: 'a2c' + idx });
    a2CardChars.push(cc);
  });

  // Act 3 characters
  const a3Hopper = document.getElementById('a3Hopper');
  a3Hopper.innerHTML = buildPetSvg({ shape: 'clover', color: '#4fbba8', eyes: 'happy', size: 74, idPrefix: 'a3h' });
  document.getElementById('a3MiniFavicon').innerHTML = buildPetSvg({ shape: 'clover', color: '#4fbba8', eyes: 'happy', size: 20, idPrefix: 'a3f' });
  const a3NotifChar = document.getElementById('a3NotifChar');
  a3NotifChar.innerHTML = buildPetSvg({ shape: 'clover', color: '#4fbba8', eyes: 'happy', size: 38, idPrefix: 'a3n' });

  // Act 4 characters & exact cubic curve y = x^3 - 3x
  const a4YogiCursor = document.getElementById('a4YogiCursor');
  a4YogiCursor.innerHTML = buildPetSvg({ shape: 'cursor', color: '#885cf5', eyes: 'classic', size: 54, idPrefix: 'a4c' });
  document.getElementById('a4VoiceAvatar').innerHTML = buildPetSvg({ shape: 'cursor', color: '#885cf5', eyes: 'happy', size: 32, idPrefix: 'a4v' });

  // Build smooth sampled cubic curve points in SVG space (690 x 356, origin=(345,178), scaleX=84, scaleY=40)
  const CURVE_PTS = [];
  const N_PTS = 120;
  for (let i = 0; i <= N_PTS; i++) {
    const u = i / N_PTS;
    const xVal = lerp(-2.12, 2.12, u);
    const yVal = xVal * xVal * xVal - 3 * xVal;
    const sx = 345 + xVal * 84;
    const sy = 178 - yVal * 40;
    CURVE_PTS.push({ x: sx, y: sy });
  }
  const curveD = CURVE_PTS.map((p, idx) => (idx === 0 ? 'M ' : 'L ') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' ');
  const a4CurvePath = document.getElementById('a4CurvePath');
  const a4CurveGlow = document.getElementById('a4CurveGlow');
  a4CurvePath.setAttribute('d', curveD);
  a4CurveGlow.setAttribute('d', curveD);
  const curveTotalLen = a4CurvePath.getTotalLength();
  a4CurvePath.style.strokeDasharray = curveTotalLen.toFixed(1);
  a4CurveGlow.style.strokeDasharray = curveTotalLen.toFixed(1);

  // Act 5: All 6 living Grok-Bot shapes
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
    slot.innerHTML = buildPetSvg({ ...spec, size: 96, idPrefix: 'a5_' + i });
    a5PetSlots.push(slot);
  });
  document.getElementById('a5LogoMark').innerHTML = buildPetSvg({ shape: 'cursor', color: '#885cf5', eyes: 'classic', size: 58, idPrefix: 'a5logo' });

  // Poster squad (Center Hero Cursor + 5 siblings neatly arched)
  const pmSquad = document.getElementById('pmSquad');
  const POSTER_ORDER = [
    { shape: 'orb', color: '#ef4444', eyes: 'star', size: 84, dy: 12 },
    { shape: 'clover', color: '#4fbba8', eyes: 'happy', size: 96, dy: 4 },
    { shape: 'cursor', color: '#885cf5', eyes: 'classic', size: 146, dy: -8, glow: true },
    { shape: 'squircle', color: '#4080ff', eyes: 'classic', accessory: 'glasses', size: 96, dy: 4 },
    { shape: 'bean', color: '#f97316', eyes: 'wink', size: 84, dy: 12 },
    { shape: 'dome', color: '#f59e0b', eyes: 'classic', size: 80, dy: 16 },
  ];
  POSTER_ORDER.forEach((item, i) => {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;transform:translateY(' + item.dy + 'px)';
    const svgHtml = buildPetSvg({ ...item, idPrefix: 'pm' + i });
    wrap.innerHTML = '<div style="filter:' + (item.glow ? 'drop-shadow(0 22px 30px rgba(0,0,0,0.58)) drop-shadow(0 0 34px rgba(136,92,245,0.44))' : 'drop-shadow(0 16px 22px rgba(0,0,0,0.48))') + '">' + svgHtml + '</div>' +
      '<div style="width:' + Math.round(item.size * 0.62) + 'px;height:10px;border-radius:50%;background:radial-gradient(ellipse at center,rgba(0,0,0,0.55),transparent 72%)"></div>';
    pmSquad.appendChild(wrap);
  });

  // === Cached DOM refs ===
  const actEls = [
    document.getElementById('act1'),
    document.getElementById('act2'),
    document.getElementById('act3'),
    document.getElementById('act4'),
    document.getElementById('act5'),
  ];
  const posterEl = document.getElementById('posterMode');

  // === Main Deterministic Frame Renderer ===
  window.__renderFrame = function renderFrame(t) {
    posterEl.style.display = 'none';

    // Smooth crossfade envelopes across the 5 acts (15.0s total)
    const op1 = 1 - easeInOutCubic(invLerp(2.35, 2.65, t));
    const op2 = easeInOutCubic(invLerp(2.35, 2.65, t)) * (1 - easeInOutCubic(invLerp(5.35, 5.65, t)));
    const op3 = easeInOutCubic(invLerp(5.35, 5.65, t)) * (1 - easeInOutCubic(invLerp(8.35, 8.65, t)));
    const op4 = easeInOutCubic(invLerp(8.35, 8.65, t)) * (1 - easeInOutCubic(invLerp(12.35, 12.65, t)));
    const op5 = easeInOutCubic(invLerp(12.35, 12.65, t));
    const ops = [op1, op2, op3, op4, op5];
    ops.forEach((op, idx) => {
      actEls[idx].style.opacity = op.toFixed(4);
      actEls[idx].style.display = op > 0.001 ? 'flex' : 'none';
    });

    // ------------------ ACT 1 (0.0 - 2.65s): Meet Yogi ------------------
    if (op1 > 0.001) {
      // Hop-in with real squash & stretch
      let y = 0, sx = 1, sy = 1, rot = 0;
      if (t < 0.36) {
        const u = t / 0.36;
        y = lerp(-150, 0, u * u);
        sx = lerp(0.88, 0.94, u);
        sy = lerp(1.16, 1.08, u);
        rot = lerp(-10, -2, u);
      } else if (t < 0.56) {
        // Impact squash!
        const u = (t - 0.36) / 0.20;
        const squash = Math.sin(u * Math.PI);
        sx = 1 + 0.24 * squash;
        sy = 1 - 0.22 * squash;
        y = 4 * squash;
      } else if (t < 1.15) {
        // Elastic rebound hop
        const s = spring(t - 0.56, 190, 13);
        const hop = Math.max(0, Math.sin(clamp((t - 0.56) / 0.45) * Math.PI)) * 22;
        y = -hop;
        sx = 1 + (1 - s) * 0.14;
        sy = 1 - (1 - s) * 0.12;
        rot = Math.sin((t - 0.56) * 5.2) * 3.5 * Math.exp(-(t - 0.56) * 2.5);
      } else {
        // Warm living idle float + joyful micro-hop at t=1.85
        const micro = t >= 1.80 && t <= 2.22 ? Math.sin(((t - 1.80) / 0.42) * Math.PI) : 0;
        y = Math.sin((t - 1.15) * 3.2) * 6 - micro * 18;
        sx = 1 - micro * 0.06;
        sy = 1 + micro * 0.08;
        rot = Math.sin((t - 1.15) * 2.4) * 2.4;
      }
      a1HeroChar.style.transform = 'translateY(' + y.toFixed(2) + 'px) scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ') rotate(' + rot.toFixed(2) + 'deg)';

      const shadowScale = clamp(1 - (-y / 180), 0.45, 1.18);
      document.getElementById('a1Shadow').style.transform = 'scaleX(' + (shadowScale * sx).toFixed(3) + ')';
      document.getElementById('a1Shadow').style.opacity = clamp(shadowScale * 0.9, 0.25, 0.95).toFixed(3);

      // Warm gaze tracking + two crisp blinks at 0.85s and 1.55s
      const gaze1 = interpolateKeyframes(t, [
        { t: 0.0, x: 0, y: -0.6 },
        { t: 0.6, x: 0.4, y: 0.2 },
        { t: 1.15, x: 0, y: 1.45 },   // looks warmly down at headline!
        { t: 1.75, x: 0.8, y: 0.4 },
        { t: 2.25, x: 0.1, y: 0.1 },  // back at viewer
      ]);
      setPetFace(a1HeroChar, gaze1.x, gaze1.y, blinkScale(t, [0.88, 1.56]));

      // Aura & Sparkles
      const auraS = 0.88 + 0.16 * easeOutCubic(invLerp(0, 1.1, t)) + Math.sin(t * 2.8) * 0.03;
      document.getElementById('a1Aura').style.transform = 'translate(-50%,-50%) scale(' + auraS.toFixed(3) + ')';
      document.getElementById('a1Ring').style.transform = 'translate(-50%,-50%) rotate(' + (t * 14).toFixed(1) + 'deg)';
      const sp1 = easeOutBack(invLerp(0.42, 0.92, t)) * (0.85 + 0.18 * Math.sin(t * 6.0));
      const sp2 = easeOutBack(invLerp(0.58, 1.08, t)) * (0.85 + 0.18 * Math.cos(t * 5.2));
      document.getElementById('a1Spark1').style.transform = 'scale(' + Math.max(0, sp1).toFixed(3) + ') rotate(' + (t * 36).toFixed(1) + 'deg)';
      document.getElementById('a1Spark2').style.transform = 'scale(' + Math.max(0, sp2).toFixed(3) + ') rotate(' + (-t * 28).toFixed(1) + 'deg)';

      // Kinetic headline + pill reveal
      const pPill = easeOutCubic(invLerp(0.35, 0.78, t));
      const pL1 = easeOutCubic(invLerp(0.48, 0.96, t));
      const pL2 = easeOutCubic(invLerp(0.68, 1.18, t));
      const subPill = document.getElementById('a1SubPill');
      subPill.style.opacity = pPill.toFixed(3);
      subPill.style.transform = 'translateY(' + lerp(20, 0, pPill).toFixed(2) + 'px)';
      const l1 = document.getElementById('a1Line1');
      l1.style.opacity = pL1.toFixed(3);
      l1.style.transform = 'translateY(' + lerp(28, 0, pL1).toFixed(2) + 'px)';
      l1.style.filter = 'blur(' + lerp(6, 0, pL1).toFixed(2) + 'px)';
      const l2 = document.getElementById('a1Line2');
      l2.style.opacity = pL2.toFixed(3);
      l2.style.transform = 'translateY(' + lerp(28, 0, pL2).toFixed(2) + 'px)';
      l2.style.filter = 'blur(' + lerp(6, 0, pL2).toFixed(2) + 'px)';
    }

    // ------------------ ACT 2 (2.35 - 5.65s): Persistent Teammates ------------------
    if (op2 > 0.001) {
      const lt = Math.max(0, t - 2.45);
      const pHead = easeOutCubic(invLerp(0.0, 0.45, lt));
      const a2Head = document.getElementById('a2Head');
      a2Head.style.opacity = pHead.toFixed(3);
      a2Head.style.transform = 'translateY(' + lerp(20, 0, pHead).toFixed(2) + 'px)';

      const pWin = easeOutCubic(invLerp(0.08, 0.56, lt));
      const a2Win = document.getElementById('a2Window');
      a2Win.style.opacity = pWin.toFixed(3);
      a2Win.style.transform = 'translateY(' + lerp(26, 0, pWin).toFixed(2) + 'px) scale(' + lerp(0.965, 1, pWin).toFixed(4) + ')';

      const mintSelected = lt >= 1.90;
      for (let i = 0; i < 4; i++) {
        const delay = 0.24 + i * 0.28;
        const s = spring(lt - delay, 260, 17);
        const op = clamp((lt - delay) / 0.22);

        const railBtn = document.getElementById('a2Rail' + i);
        railBtn.style.opacity = op.toFixed(3);
        const hopBoost = (i === 1 && mintSelected)
          ? Math.max(0, Math.sin(clamp((lt - 1.90) / 0.36) * Math.PI)) * -10
          : 0;
        railBtn.style.transform = 'scale(' + Math.max(0.01, s).toFixed(3) + ') translateY(' + hopBoost.toFixed(2) + 'px)';
        railBtn.className = 'a2-rail-btn' + (mintSelected ? (i === 1 ? ' active-mint' : '') : (i === 0 ? ' active' : ''));

        const card = document.getElementById('a2Card' + i);
        card.style.opacity = op.toFixed(3);
        const slideX = lerp(34, 0, easeOutCubic(clamp((lt - delay) / 0.42)));
        const isHot = mintSelected ? (i === 1) : (i === 0);
        const glowBorder = i === 1 && mintSelected ? 'rgba(79,187,168,0.82)' : (i === 0 && !mintSelected ? 'rgba(136,92,245,0.72)' : '#302e2b');
        const cardScale = isHot ? 1.015 : 1.0;
        card.style.borderColor = glowBorder;
        card.style.boxShadow = isHot ? ('0 14px 36px -14px ' + (i === 1 ? 'rgba(79,187,168,0.34)' : 'rgba(136,92,245,0.32)')) : 'none';
        card.style.transform = 'translateX(' + slideX.toFixed(2) + 'px) scale(' + cardScale.toFixed(3) + ')';

        // Living idle bounce + glance + natural blink
        const bob = Math.sin(lt * 3.4 + i * 1.4) * 3.2;
        const avatarEl = document.getElementById('a2CardChar' + i);
        avatarEl.style.transform = 'translateY(' + (bob + hopBoost * 0.6).toFixed(2) + 'px)';
        const gx = Math.sin(lt * 1.9 + i * 1.7) * 1.15;
        const gy = Math.cos(lt * 1.4 + i * 1.2) * 0.65;
        const bScale = (i === 0 || i === 2) ? blinkScale(lt, [0.95 + i * 0.35, 2.35 + i * 0.2]) : 1;
        setPetFace(a2CardChars[i], gx, gy, bScale);
        setPetFace(a2RailChars[i], gx * 0.7, gy * 0.7, bScale);
      }
    }

    // ------------------ ACT 3 (5.35 - 8.65s): Background Magic & OS Alert ------------------
    if (op3 > 0.001) {
      const lt = Math.max(0, t - 5.45);
      const pHead = easeOutCubic(invLerp(0.0, 0.42, lt));
      const a3Head = document.getElementById('a3Head');
      a3Head.style.opacity = pHead.toFixed(3);
      a3Head.style.transform = 'translateY(' + lerp(18, 0, pHead).toFixed(2) + 'px)';

      const pWin = easeOutCubic(invLerp(0.06, 0.50, lt));
      const a3Wrap = document.getElementById('a3BrowserWrap');
      a3Wrap.style.opacity = pWin.toFixed(3);
      a3Wrap.style.transform = 'translateY(' + lerp(22, 0, pWin).toFixed(2) + 'px)';

      // Mint Clover parabolic hop from left stage into "요기" Chrome Tab Group pill (0.15s -> 0.85s)
      const hopU = invLerp(0.14, 0.86, lt);
      const hopper = document.getElementById('a3Hopper');
      const splash = document.getElementById('a3Splash');
      if (hopU < 1) {
        const hx = lerp(42, 466, easeInOutCubic(hopU));
        const hy = lerp(218, -6, easeInOutCubic(hopU)) - Math.sin(hopU * Math.PI) * 110;
        const hScale = lerp(1.08, 0.46, easeInOutCubic(hopU));
        const hRot = Math.sin(hopU * Math.PI) * 18;
        hopper.style.opacity = clamp(invLerp(0.0, 0.14, lt) * (1 - invLerp(0.82, 1.0, hopU))).toFixed(3);
        hopper.style.transform = 'translate(' + hx.toFixed(1) + 'px,' + hy.toFixed(1) + 'px) scale(' + hScale.toFixed(3) + ') rotate(' + hRot.toFixed(1) + 'deg)';
      } else {
        hopper.style.opacity = '0';
      }

      // Splash ring when Mint Clover lands in Tab Group at lt=0.84s
      const spU = invLerp(0.80, 1.24, lt);
      splash.style.opacity = (spU > 0 && spU < 1 ? (1 - spU) * 0.85 : 0).toFixed(3);
      splash.style.transform = 'scale(' + lerp(0.4, 1.7, easeOutCubic(spU)).toFixed(3) + ')';

      // Calm gentle article scroll showing uninterrupted reading
      const readOffset = Math.sin(lt * 1.1) * 4;
      document.getElementById('a3Article').style.transform = 'translateY(' + readOffset.toFixed(1) + 'px)';

      // Background progress bar sweeps 12% -> 100% smoothly across lt = 0.72 -> 1.85
      const progU = easeInOutCubic(invLerp(0.68, 1.82, lt));
      const pct = Math.round(lerp(12, 100, progU));
      const isDone = pct >= 100;
      document.getElementById('a3TabShimmer').style.width = pct + '%';
      document.getElementById('a3BarFill').style.width = pct + '%';
      document.getElementById('a3ChipPct').textContent = isDone ? '완료 ✓' : (pct + '%');
      document.getElementById('a3ChipPct').style.color = isDone ? '#00c853' : '#4fbba8';
      document.getElementById('a3ChipLabel').textContent = isDone ? '리서치 요기 · 백그라운드 완료!' : '리서치 요기 · 백그라운드 실행 중';
      document.getElementById('a3ChipDot').style.background = isDone ? '#00c853' : '#4fbba8';

      const chipP = easeOutCubic(invLerp(0.45, 0.85, lt));
      const chipEl = document.getElementById('a3BgChip');
      chipEl.style.opacity = chipP.toFixed(3);
      chipEl.style.transform = 'translateY(' + lerp(18, 0, chipP).toFixed(1) + 'px)';

      // Frosted macOS OS desktop notification springs in from top-right at lt = 1.75s!
      const notifSpring = spring(lt - 1.76, 220, 18);
      const notifOp = clamp((lt - 1.76) / 0.24);
      const notifEl = document.getElementById('a3Notif');
      notifEl.style.opacity = notifOp.toFixed(3);
      notifEl.style.transform = 'translateX(' + lerp(120, 0, notifSpring).toFixed(1) + 'px) scale(' + lerp(0.94, 1, clamp(notifSpring)).toFixed(3) + ')';

      // Cheerful living micro-bounce on notification Mint Clover
      const nBounce = lt > 2.1 ? Math.sin((lt - 2.1) * 5.2) * 2.5 : 0;
      a3NotifChar.style.transform = 'translateY(' + nBounce.toFixed(2) + 'px)';
    }

    // ------------------ ACT 4 (8.35 - 12.65s): Canvas, Live Subtitles & Artifacts ------------------
    if (op4 > 0.001) {
      const lt = Math.max(0, t - 8.50);
      const pHead = easeOutCubic(invLerp(0.0, 0.42, lt));
      const a4Head = document.getElementById('a4Head');
      a4Head.style.opacity = pHead.toFixed(3);
      a4Head.style.transform = 'translateY(' + lerp(18, 0, pHead).toFixed(1) + 'px)';

      const pCard = easeOutCubic(invLerp(0.08, 0.50, lt));
      const cCard = document.getElementById('a4CanvasCard');
      cCard.style.opacity = pCard.toFixed(3);
      cCard.style.transform = 'translateY(' + lerp(22, 0, pCard).toFixed(1) + 'px)';

      // Draw cubic curve smoothly from lt = 0.25s -> 1.85s
      const drawU = easeInOutCubic(invLerp(0.25, 1.85, lt));
      const dashOffset = curveTotalLen * (1 - drawU);
      a4CurvePath.style.strokeDashoffset = dashOffset.toFixed(1);
      a4CurveGlow.style.strokeDashoffset = dashOffset.toFixed(1);

      // Sync Cute Yogi Cursor tip 1:1 with the drawing point on the curve!
      const ptAt = a4CurvePath.getPointAtLength(curveTotalLen * drawU);
      // After finishing the curve (lt >= 1.90s), Yogi hops smoothly toward the local max (-1, 2) => (261, 98)
      const hopMaxU = easeInOutCubic(invLerp(1.90, 2.38, lt));
      let cx = lerp(ptAt.x, 294, hopMaxU);
      let cy = lerp(ptAt.y, 108, hopMaxU);
      const idleFloat = lt > 2.38 ? Math.sin((lt - 2.38) * 4.0) * 4.5 : 0;
      // Scale SVG coordinates (690 x 356) to rendered board pixels (measured once dynamically)
      const boardEl = a4YogiCursor.parentElement;
      const bw = boardEl.clientWidth || 690;
      const bh = boardEl.clientHeight || 356;
      const px = (cx / 690) * bw - 9;  // tip offset of cursor path (6.2/32 * 54 ≈ 10px)
      const py = (cy / 356) * bh - 8 + idleFloat;
      a4YogiCursor.style.transform = 'translate(' + px.toFixed(1) + 'px,' + py.toFixed(1) + 'px)';
      setPetFace(a4YogiCursor, lerp(0.9, -0.6, hopMaxU), 0.3, blinkScale(lt, [1.45, 2.95]));

      // Coral highlight circle at (-1, 2) pops in at lt = 2.05s
      const hlS = spring(lt - 2.05, 260, 18);
      const hlEl = document.getElementById('a4Highlight');
      hlEl.setAttribute('opacity', clamp((lt - 2.05) / 0.25).toFixed(3));
      hlEl.style.transformBox = 'fill-box';
      hlEl.style.transformOrigin = '261px 98px';
      hlEl.style.transform = 'scale(' + Math.max(0.01, hlS).toFixed(3) + ')';

      // Right artifact cards spring in!
      const sXlsx = spring(lt - 1.65, 230, 17);
      const opXlsx = clamp((lt - 1.65) / 0.24);
      const xlsxEl = document.getElementById('a4XlsxCard');
      xlsxEl.style.opacity = opXlsx.toFixed(3);
      xlsxEl.style.transform = 'translateX(' + lerp(48, 0, sXlsx).toFixed(1) + 'px) scale(' + lerp(0.92, 1, clamp(sXlsx)).toFixed(3) + ')';

      const sImg = spring(lt - 2.05, 230, 17);
      const opImg = clamp((lt - 2.05) / 0.24);
      const imgEl = document.getElementById('a4ImgCard');
      imgEl.style.opacity = opImg.toFixed(3);
      imgEl.style.transform = 'translateX(' + lerp(48, 0, sImg).toFixed(1) + 'px) scale(' + lerp(0.92, 1, clamp(sImg)).toFixed(3) + ')';

      // HeyClicky bottom live voice subtitle pill springs up at lt = 1.75s with animated waveform!
      const sVoice = spring(lt - 1.75, 240, 18);
      const opVoice = clamp((lt - 1.75) / 0.26);
      const voiceEl = document.getElementById('a4VoicePill');
      voiceEl.style.opacity = opVoice.toFixed(3);
      voiceEl.style.transform = 'translate(-50%, ' + lerp(36, 0, sVoice).toFixed(1) + 'px) scale(' + lerp(0.94, 1, clamp(sVoice)).toFixed(3) + ')';

      // Animated equalizer bars deterministically driven by lt
      const eqBars = document.querySelectorAll('#a4VoiceEq i');
      eqBars.forEach((bar, idx) => {
        const h = 7 + 16 * (0.5 + 0.5 * Math.sin(lt * 11.5 + idx * 1.25));
        bar.style.height = h.toFixed(1) + 'px';
      });
    }

    // ------------------ ACT 5 (12.35 - 15.0s): Cute Living 6-Shape Squad Outro ------------------
    if (op5 > 0.001) {
      const lt = Math.max(0, t - 12.50);

      // All 6 shapes bounce joyfully in a staggered parade wave!
      for (let i = 0; i < 6; i++) {
        const delay = i * 0.085;
        const enterS = spring(lt - delay, 230, 15);
        const op = clamp((lt - delay) / 0.22);

        // Joyful continuous wave hop after entrance
        const wavePhase = Math.max(0, lt - delay - 0.30) * 4.8 - i * 0.55;
        const hopSin = Math.max(0, Math.sin(wavePhase));
        const hopY = -hopSin * 24;
        const sqX = 1 - hopSin * 0.07;
        const sqY = 1 + hopSin * 0.09;
        const tilt = Math.sin(wavePhase * 0.5) * 4.5;

        const slot = a5PetSlots[i];
        slot.style.opacity = op.toFixed(3);
        slot.style.transform = 'translateY(' + (lerp(42, 0, enterS) + hopY).toFixed(1) + 'px) scale(' + (Math.max(0.01, enterS) * sqX).toFixed(3) + ',' + (Math.max(0.01, enterS) * sqY).toFixed(3) + ') rotate(' + tilt.toFixed(1) + 'deg)';

        const sh = document.getElementById('a5Sh' + i);
        sh.style.opacity = (op * clamp(1 - hopSin * 0.42, 0.35, 1)).toFixed(3);
        sh.style.transform = 'scaleX(' + (1 - hopSin * 0.26).toFixed(3) + ')';

        // Expressive eyes looking gently toward the center CTA + synchronized playful blinks
        const gx = (2.5 - i) * 0.34;
        const gy = 0.85;
        const canBlink = (i === 0 || i === 4 || i === 5);
        setPetFace(slot, gx, gy, canBlink ? blinkScale(lt, [1.15 + i * 0.12]) : 1);
      }

      const pBrand = easeOutCubic(invLerp(0.28, 0.78, lt));
      const brandEl = document.getElementById('a5Brand');
      brandEl.style.opacity = pBrand.toFixed(3);
      brandEl.style.transform = 'translateY(' + lerp(24, 0, pBrand).toFixed(1) + 'px)';

      const sCta = spring(lt - 0.56, 220, 17);
      const opCta = clamp((lt - 0.56) / 0.28);
      const ctaEl = document.getElementById('a5Cta');
      ctaEl.style.opacity = opCta.toFixed(3);
      ctaEl.style.transform = 'translateY(' + lerp(22, 0, sCta).toFixed(1) + 'px) scale(' + lerp(0.94, 1, clamp(sCta)).toFixed(3) + ')';

      const opUrl = easeOutCubic(invLerp(0.80, 1.20, lt));
      document.getElementById('a5Url').style.opacity = opUrl.toFixed(3);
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

async function main() {
  fs.mkdirSync(landingAssetsDir, { recursive: true });
  if (previewDir) fs.mkdirSync(previewDir, { recursive: true });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-promo-'));
  const userDataDir = path.join(tmpDir, 'chrome-profile');
  const framesDir = path.join(tmpDir, 'frames');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(framesDir, { recursive: true });

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(PROMO_HTML);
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
    const res = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`http://127.0.0.1:${port}/`)}`, { method: 'PUT' });
    const target = await res.json();
    client = new CDPClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(500);

    // 1. Render dedicated hero poster at 2x supersampled -> crisp 1280x720 PNG
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await client.eval('window.__renderPoster()');
    await sleep(120);
    const posterShot = await client.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
    });
    const rawPoster = path.join(tmpDir, 'poster-2x.png');
    fs.writeFileSync(rawPoster, Buffer.from(posterShot.data, 'base64'));
    execFileSync(FFMPEG_BIN, [
      '-y', '-i', rawPoster,
      '-vf', `scale=${WIDTH}:${HEIGHT}:flags=lanczos`,
      '-frames:v', '1',
      outPoster,
    ], { stdio: 'pipe' });
    console.log(`✓ Saved poster: ${outPoster} (${(fs.statSync(outPoster).size / 1024).toFixed(1)} KB)`);

    // 2. Capture 5 act inspection frames (optional previewDir) at crisp 1280x720
    if (previewDir) {
      await client.send('Emulation.setDeviceMetricsOverride', {
        width: WIDTH,
        height: HEIGHT,
        deviceScaleFactor: 1,
        mobile: false,
      });
      for (const snap of ACT_SNAPSHOT_TIMES) {
        await client.eval(`window.__renderFrame(${snap.t})`);
        const shot = await client.send('Page.captureScreenshot', {
          format: 'png',
          clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
        });
        const outPath = path.join(previewDir, snap.name);
        fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
      }
      console.log(`✓ Saved 5 act preview frames to ${previewDir}`);
    }

    // 3. Render all 450 deterministic animation frames @ 30fps
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const t0 = Date.now();
    for (let f = 0; f < TOTAL_FRAMES; f++) {
      const t = f / FPS;
      await client.eval(`window.__renderFrame(${t.toFixed(6)})`);
      const shot = await client.send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
      });
      const frameFile = path.join(framesDir, `frame_${String(f).padStart(5, '0')}.png`);
      fs.writeFileSync(frameFile, Buffer.from(shot.data, 'base64'));
      if ((f + 1) % 90 === 0 || f === TOTAL_FRAMES - 1) {
        console.log(`  rendered ${f + 1}/${TOTAL_FRAMES} frames (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      }
    }

    // 4. Encode H.264 yuv420p MP4 with faststart (< 2.5 MB)
    execFileSync(FFMPEG_BIN, [
      '-y',
      '-framerate', String(FPS),
      '-i', path.join(framesDir, 'frame_%05d.png'),
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-profile:v', 'high',
      '-level', '4.0',
      '-crf', '21',
      '-preset', 'slow',
      '-an',
      '-movflags', '+faststart',
      outMp4,
    ], { stdio: 'inherit' });

    const sizeBytes = fs.statSync(outMp4).size;
    const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(2);
    const probe = execFileSync(FFPROBE_BIN, [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,pix_fmt,width,height,r_frame_rate,duration,nb_frames',
      '-of', 'default=noprint_wrappers=1',
      outMp4,
    ], { encoding: 'utf8' }).trim();

    console.log(`\n✓ Rendered Yogi v2.4 Promo Film: ${outMp4} (${sizeMb} MB)`);
    console.log(probe);
    if (sizeBytes >= 2.5 * 1024 * 1024) {
      throw new Error(`Promo MP4 exceeded 2.5 MB budget: ${sizeMb} MB`);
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
