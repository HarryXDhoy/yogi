// Lightweight, zero-dependency, XSS-safe DOM-based Markdown renderer for Yogi v2.2.
// Supports headings (#-###), bold, italic, strikethrough, unordered/ordered lists,
// tables, blockquotes, inline code, fenced code blocks (with 1-click Copy), and safe https/http links.
// Never uses unsanitized innerHTML for untrusted text; strictly rejects javascript: / data: URLs.

(function initYogiMarkdown(global) {
  function isSafeUrl(raw) {
    if (!raw || typeof raw !== 'string') return false;
    const trimmed = raw.trim();
    if (!/^https?:\/\//i.test(trimmed)) return false;
    try {
      const u = new URL(trimmed);
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      return false;
    }
  }

  function appendInline(parent, text, doc) {
    const str = String(text || '');
    // Tokenize inline code, links, bold, strikethrough, italic, bare URLs
    const TOKEN_RE = /(`[^`\n]+`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*\n]+?)\*\*|__([^_\n]+?)__)|(~~([^~\n]+?)~~)|(\*([^*\n]+?)\*|_([^_\n]+?)_)|(https?:\/\/[^\s<>()]+)/g;
    let lastIdx = 0;
    let match;

    while ((match = TOKEN_RE.exec(str)) !== null) {
      if (match.index > lastIdx) {
        parent.appendChild(doc.createTextNode(str.slice(lastIdx, match.index)));
      }

      if (match[1]) {
        const code = doc.createElement('code');
        code.className = 'ym-inline-code';
        code.textContent = match[1].slice(1, -1);
        parent.appendChild(code);
      } else if (match[2]) {
        const label = match[3];
        const href = match[4];
        if (isSafeUrl(href)) {
          const a = doc.createElement('a');
          a.className = 'ym-link';
          a.href = href.trim();
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = label;
          parent.appendChild(a);
        } else {
          parent.appendChild(doc.createTextNode(label));
        }
      } else if (match[5]) {
        const strong = doc.createElement('strong');
        appendInline(strong, match[6] ?? match[7] ?? '', doc);
        parent.appendChild(strong);
      } else if (match[8]) {
        const del = doc.createElement('del');
        appendInline(del, match[9] ?? '', doc);
        parent.appendChild(del);
      } else if (match[10]) {
        const em = doc.createElement('em');
        appendInline(em, match[11] ?? match[12] ?? '', doc);
        parent.appendChild(em);
      } else if (match[13]) {
        let rawUrl = match[13];
        let trailing = '';
        while (/[.,!?;:)\]]$/.test(rawUrl)) {
          trailing = rawUrl.slice(-1) + trailing;
          rawUrl = rawUrl.slice(0, -1);
        }
        if (isSafeUrl(rawUrl)) {
          const a = doc.createElement('a');
          a.className = 'ym-link';
          a.href = rawUrl;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = rawUrl;
          parent.appendChild(a);
        } else {
          parent.appendChild(doc.createTextNode(rawUrl));
        }
        if (trailing) parent.appendChild(doc.createTextNode(trailing));
      }

      lastIdx = TOKEN_RE.lastIndex;
    }

    if (lastIdx < str.length) {
      parent.appendChild(doc.createTextNode(str.slice(lastIdx)));
    }
  }

  function isTableDivider(line) {
    return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line || '');
  }

  function splitTableRow(line) {
    let cleaned = String(line || '').trim();
    if (cleaned.startsWith('|')) cleaned = cleaned.slice(1);
    if (cleaned.endsWith('|')) cleaned = cleaned.slice(0, -1);
    return cleaned.split('|').map((c) => c.trim());
  }

  function render(markdownText, { doc = global.document, copyLabel = '복사', copiedLabel = '복사됨' } = {}) {
    const frag = doc.createDocumentFragment();
    const root = doc.createElement('div');
    root.className = 'ym-md';

    const lines = String(markdownText || '').replace(/\r\n?/g, '\n').split('\n');
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Skip blank lines
      if (!line.trim()) {
        i++;
        continue;
      }

      // Fenced code block ```lang
      const fenceMatch = /^\s*```([a-zA-Z0-9_+-]*)\s*$/.exec(line);
      if (fenceMatch) {
        const lang = fenceMatch[1] || '';
        const codeLines = [];
        i++;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++; // consume closing fence

        const codeText = codeLines.join('\n');
        const wrap = doc.createElement('div');
        wrap.className = 'ym-code-block';

        const bar = doc.createElement('div');
        bar.className = 'ym-code-bar';
        const langEl = doc.createElement('span');
        langEl.className = 'ym-code-lang';
        langEl.textContent = lang || 'code';
        const copyBtn = doc.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'ym-code-copy';
        copyBtn.textContent = copyLabel;
        copyBtn.addEventListener?.('click', async () => {
          try {
            await global.navigator?.clipboard?.writeText(codeText);
            copyBtn.textContent = copiedLabel;
            setTimeout(() => { copyBtn.textContent = copyLabel; }, 1400);
          } catch {}
        });
        bar.appendChild(langEl);
        bar.appendChild(copyBtn);

        const pre = doc.createElement('pre');
        const code = doc.createElement('code');
        code.textContent = codeText;
        pre.appendChild(code);

        wrap.appendChild(bar);
        wrap.appendChild(pre);
        root.appendChild(wrap);
        continue;
      }

      // Headings (# - ###)
      const headMatch = /^\s*(#{1,3})\s+(.+)$/.exec(line);
      if (headMatch) {
        const level = headMatch[1].length;
        const h = doc.createElement(`h${Math.min(level + 2, 5)}`);
        h.className = `ym-h ym-h${level}`;
        appendInline(h, headMatch[2].trim(), doc);
        root.appendChild(h);
        i++;
        continue;
      }

      // Horizontal rule
      if (/^\s*(?:---+|\*\*\*+)\s*$/.test(line)) {
        const hr = doc.createElement('hr');
        hr.className = 'ym-hr';
        root.appendChild(hr);
        i++;
        continue;
      }

      // Markdown table
      if (line.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
        const headers = splitTableRow(line);
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          bodyRows.push(splitTableRow(lines[i]));
          i++;
        }

        const tableWrap = doc.createElement('div');
        tableWrap.className = 'ym-table-wrap';
        const table = doc.createElement('table');
        table.className = 'ym-table';

        const thead = doc.createElement('thead');
        const trHead = doc.createElement('tr');
        for (const cell of headers) {
          const th = doc.createElement('th');
          appendInline(th, cell, doc);
          trHead.appendChild(th);
        }
        thead.appendChild(trHead);
        table.appendChild(thead);

        if (bodyRows.length) {
          const tbody = doc.createElement('tbody');
          for (const row of bodyRows) {
            const tr = doc.createElement('tr');
            for (let c = 0; c < headers.length; c++) {
              const td = doc.createElement('td');
              appendInline(td, row[c] ?? '', doc);
              tr.appendChild(td);
            }
            tbody.appendChild(tr);
          }
          table.appendChild(tbody);
        }

        tableWrap.appendChild(table);
        root.appendChild(tableWrap);
        continue;
      }

      // Blockquote
      if (/^\s*>\s?/.test(line)) {
        const bq = doc.createElement('blockquote');
        bq.className = 'ym-quote';
        const quoteLines = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        quoteLines.forEach((ql, idx) => {
          if (idx > 0) bq.appendChild(doc.createElement('br'));
          appendInline(bq, ql, doc);
        });
        root.appendChild(bq);
        continue;
      }

      // Unordered list
      if (/^\s*[-*•]\s+/.test(line)) {
        const ul = doc.createElement('ul');
        ul.className = 'ym-list';
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          const li = doc.createElement('li');
          appendInline(li, lines[i].replace(/^\s*[-*•]\s+/, ''), doc);
          ul.appendChild(li);
          i++;
        }
        root.appendChild(ul);
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        const ol = doc.createElement('ol');
        ol.className = 'ym-list ym-olist';
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const li = doc.createElement('li');
          appendInline(li, lines[i].replace(/^\s*\d+\.\s+/, ''), doc);
          ol.appendChild(li);
          i++;
        }
        root.appendChild(ol);
        continue;
      }

      // Regular paragraph (combine adjacent plain lines)
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^\s*(?:```|#{1,3}\s|>\s?|[-*•]\s+|\d+\.\s+|---+|\*\*\*+)/.test(lines[i]) &&
        !(lines[i].includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1]))
      ) {
        pLines.push(lines[i]);
        i++;
      }
      const p = doc.createElement('p');
      p.className = 'ym-p';
      pLines.forEach((pl, idx) => {
        if (idx > 0) p.appendChild(doc.createElement('br'));
        appendInline(p, pl, doc);
      });
      root.appendChild(p);
    }

    frag.appendChild(root);
    return frag;
  }

  global.YogiMarkdown = Object.freeze({
    render,
    isSafeUrl,
  });
})(globalThis);
