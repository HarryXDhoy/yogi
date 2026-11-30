'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('the public homepage advertises a local, publishable image to link preview crawlers', () => {
  const landing = path.join(__dirname, '../landing');
  const head = fs.readFileSync(path.join(landing, 'index.html'), 'utf8').split('</head>')[0];
  const metadata = new Map();
  for (const [tag] of head.matchAll(/<meta\b[^>]*>/gi)) {
    const key = tag.match(/\s(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
    const value = tag.match(/\scontent\s*=\s*["']([^"']+)["']/i)?.[1];
    if (key) metadata.set(key, value);
  }

  const homepage = 'https://yogi-yogi.vercel.app/';
  assert.equal(metadata.get('og:url'), homepage);
  const image = new URL(metadata.get('og:image'));
  assert.equal(image.origin, new URL(homepage).origin);
  assert.equal(metadata.get('twitter:image'), image.href);
  assert.equal(metadata.get('og:image:type'), 'image/png');

  const png = fs.readFileSync(path.join(landing, image.pathname));
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), Number(metadata.get('og:image:width')));
  assert.equal(png.readUInt32BE(20), Number(metadata.get('og:image:height')));
});
