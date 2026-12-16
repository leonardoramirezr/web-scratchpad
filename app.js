'use strict';

(() => {
  // ---------------------------------------------------------------------------
  // Storage
  // ---------------------------------------------------------------------------

  const KEYS = {
    text: 'scratchpad.text',
    fontSize: 'scratchpad.fontSize',
    lineNumbers: 'scratchpad.lineNumbers',
    center: 'scratchpad.center',
    markdown: 'scratchpad.markdown',
  };

  const store = {
    get(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch {
        // Storage can be full or blocked (private windows); the app keeps working.
      }
    },
  };

  const MIN_FONT_SIZE = 10;
  const MAX_FONT_SIZE = 32;
  const DEFAULT_FONT_SIZE = 15;
  const LINE_HEIGHT = 1.6; // Must match --lh in style.css.
  const MONO_ADVANCE = 0.6; // IBM Plex Mono glyphs are 600/1000 em wide.
  const MEASURE = 1000;
  const EDGE = 4;
  const SCROLL_DURATION = 500;

  const clampFontSize = (value) =>
    Number.isFinite(value) ? Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(value))) : DEFAULT_FONT_SIZE;

  const state = {
    fontSize: clampFontSize(parseInt(store.get(KEYS.fontSize), 10)),
    lineNumbers: store.get(KEYS.lineNumbers) === 'true',
    center: store.get(KEYS.center) === 'true',
    markdown: store.get(KEYS.markdown) === 'true',
  };

  // ---------------------------------------------------------------------------
  // Elements
  // ---------------------------------------------------------------------------

  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const body = document.body;
  const content = $('content');
  const editorPane = $('editor-pane');
  const editor = $('editor');
  const gutter = $('gutter');
  const mirror = $('mirror');
  const preview = $('preview');
  const markdownView = $('markdown');
  const centerToggle = $('center-toggle');
  const markdownToggle = $('markdown-toggle');
  const settingsButton = $('settings-button');
  const settingsDialog = $('settings');
  const settingsClose = $('settings-close');
  const fontSizeInput = $('font-size');
  const fontSizeValue = $('font-size-value');
  const lineNumbersInput = $('line-numbers');
  const toc = $('toc');
  const tocList = $('toc-list');
  const tocEmpty = $('toc-empty');

  // ---------------------------------------------------------------------------
  // Markdown: a small line-based parser, written for this app
  // ---------------------------------------------------------------------------

  const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escapeHtml = (text) => text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);

  /** The URL as it is safe to link to, or null for schemes such as javascript:. */
  function safeUrl(url) {
    const cleaned = url.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(cleaned);
    if (!scheme) return cleaned;
    return /^(https?|mailto|tel|ftp)$/i.test(scheme[1]) ? cleaned : null;
  }

  const ESCAPABLE = /[\\`*_{}[\]()#+\-.!|>~<"']/;
  const WORD_CHAR = /[\p{L}\p{N}]/u;

  const INLINE = {
    code: /(`+)([\s\S]*?[^`])\1(?!`)/y,
    backticks: /`+/y,
    link: /\[((?:\\[\s\S]|[^\\\]])*)\]\(\s*<?((?:[^\s()<>\\]|\\[\s\S]|\([^\s()<>]*\))*)>?(?:\s+(?:"([^"]*)"|'([^']*)'))?\s*\)/y,
    angleLink: /<((?:https?|mailto|ftp):[^\s<>]+)>/y,
    url: /https?:\/\/[^\s<>]*[^\s<>.,:;"'!?)\]*_~]/y,
    strongEm: /\*\*\*(?=\S)([\s\S]*?\S)\*\*\*/y,
    strong: /\*\*(?=\S)([\s\S]*?\S)\*\*/y,
    // Italic text may hold bold text; it starts and ends next to a non-space character.
    em: /\*(?![\s*])((?:\*\*[^\s*](?:[^*]*[^\s*])?\*\*|[^*])*?(?:\*\*[^\s*](?:[^*]*[^\s*])?\*\*|[^\s*]))\*/y,
    strongU: /__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}_])/uy,
    emU: /_(?![\s_])((?:__[^\s_](?:[^_]*[^\s_])?__|[^_])*?(?:__[^\s_](?:[^_]*[^\s_])?__|[^\s_]))_(?![\p{L}\p{N}_])/uy,
    strike: /~~(?=\S)([\s\S]*?\S)~~/y,
  };

  /** Inline Markdown (code, emphasis, links) as HTML. Everything else is escaped. */
  function renderInline(src, insideLink = false) {
    let out = '';
    let text = '';
    let i = 0;
    const flush = () => {
      if (text) {
        out += escapeHtml(text);
        text = '';
      }
    };
    const at = (re) => {
      re.lastIndex = i;
      return re.exec(src);
    };
    const wrap = (tag, inner, length) => {
      flush();
      out += `<${tag}>${renderInline(inner, insideLink)}</${tag}>`;
      i += length;
    };

    while (i < src.length) {
      const ch = src[i];
      const prev = i > 0 ? src[i - 1] : '';
      let m;

      if (ch === '\\' && i + 1 < src.length && ESCAPABLE.test(src[i + 1])) {
        text += src[i + 1];
        i += 2;
        continue;
      }

      if (ch === '`') {
        if ((m = at(INLINE.code))) {
          flush();
          let code = m[2];
          if (code.length > 2 && code[0] === ' ' && code[code.length - 1] === ' ' && code.trim()) {
            code = code.slice(1, -1);
          }
          out += `<code>${escapeHtml(code)}</code>`;
          i += m[0].length;
        } else {
          m = at(INLINE.backticks);
          text += m[0];
          i += m[0].length;
        }
        continue;
      }

      if (!insideLink && ch === '[' && (m = at(INLINE.link))) {
        const href = safeUrl(m[2].replace(/\\([^\w\s])/g, '$1'));
        flush();
        const label = renderInline(m[1], true);
        if (href === null) {
          out += label;
        } else {
          const title = m[3] ?? m[4];
          out += `<a href="${escapeHtml(href)}"${title ? ` title="${escapeHtml(title)}"` : ''} target="_blank" rel="noopener noreferrer">${label || escapeHtml(href)}</a>`;
        }
        i += m[0].length;
        continue;
      }

      if (!insideLink && ch === '<' && (m = at(INLINE.angleLink))) {
        flush();
        out += `<a href="${escapeHtml(m[1])}" target="_blank" rel="noopener noreferrer">${escapeHtml(m[1])}</a>`;
        i += m[0].length;
        continue;
      }

      if (!insideLink && ch === 'h' && !WORD_CHAR.test(prev) && (m = at(INLINE.url))) {
        flush();
        out += `<a href="${escapeHtml(m[0])}" target="_blank" rel="noopener noreferrer">${escapeHtml(m[0])}</a>`;
        i += m[0].length;
        continue;
      }

      if (ch === '*') {
        if ((m = at(INLINE.strongEm))) {
          flush();
          out += `<strong><em>${renderInline(m[1], insideLink)}</em></strong>`;
          i += m[0].length;
          continue;
        }
        if ((m = at(INLINE.strong))) {
          wrap('strong', m[1], m[0].length);
          continue;
        }
        if ((m = at(INLINE.em))) {
          wrap('em', m[1], m[0].length);
          continue;
        }
      }

      if (ch === '_' && !WORD_CHAR.test(prev)) {
        if ((m = at(INLINE.strongU))) {
          wrap('strong', m[1], m[0].length);
          continue;
        }
        if ((m = at(INLINE.emU))) {
          wrap('em', m[1], m[0].length);
          continue;
        }
      }

      if (ch === '~' && (m = at(INLINE.strike))) {
        wrap('del', m[1], m[0].length);
        continue;
      }

      text += ch;
      i += 1;
    }

    flush();
    return out;
  }

  /** The heading's text without Markdown, as the table of contents shows it. */
  const plainTextBox = document.createElement('div');
  function plainText(markdown) {
    plainTextBox.innerHTML = renderInline(markdown);
    return plainTextBox.textContent;
  }

  // Block-level helpers, shared by the renderer and the table of contents so both agree
  // on what is a heading and what is inside a code block.

  function openFence(trimmed) {
    const m = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
    if (!m || (m[1][0] === '`' && m[2].includes('`'))) return null;
    return { char: m[1][0], length: m[1].length, info: m[2].trim() };
  }

  function closesFence(trimmed, fence) {
    const m = /^(`{3,}|~{3,})\s*$/.exec(trimmed);
    return !!m && m[1][0] === fence.char && m[1].length >= fence.length;
  }

  function parseHeading(trimmed) {
    const m = /^(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(trimmed);
    return m ? { level: m[1].length, text: m[2] } : null;
  }

  const isRule = (trimmed) => /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(trimmed);
  const LIST_ITEM = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))[ \t]+(.*)$/;

  function indentWidth(line) {
    let width = 0;
    for (const ch of line) {
      if (ch === ' ') width += 1;
      else if (ch === '\t') width += 4 - (width % 4);
      else break;
    }
    return width;
  }

  /** Removes up to `count` columns of leading spaces, as CommonMark does for indented fences. */
  function stripIndent(line, count) {
    let i = 0;
    while (i < count && line[i] === ' ') i += 1;
    return line.slice(i);
  }

  const startsBlock = (line) => {
    const trimmed = line.trim();
    return (
      !trimmed ||
      openFence(trimmed) !== null ||
      parseHeading(trimmed) !== null ||
      isRule(trimmed) ||
      trimmed[0] === '>' ||
      LIST_ITEM.test(line)
    );
  };

  /** The cells of a table row. Outer pipes are optional and `\|` is a pipe inside a cell. */
  function splitRow(line) {
    let row = line.trim();
    if (row.startsWith('|')) row = row.slice(1);
    const cells = [];
    let cell = '';
    for (let i = 0; i < row.length; i += 1) {
      const ch = row[i];
      if (ch === '\\' && row[i + 1] === '|') {
        cell += '|';
        i += 1;
      } else if (ch === '|') {
        cells.push(cell);
        cell = '';
      } else {
        cell += ch;
      }
    }
    if (cell !== '' || cells.length === 0) cells.push(cell);
    return cells.map((c) => c.trim());
  }

  /** Column alignments when `header` and `delimiter` start a table, such as `| a | b |` + `| :-- | --: |`. */
  function tableAlignments(header, delimiter) {
    if (!header.includes('|') || !delimiter.includes('|')) return null;
    const aligns = [];
    for (const cell of splitRow(delimiter)) {
      if (!/^:?-+:?$/.test(cell)) return null;
      const left = cell.startsWith(':');
      const right = cell.endsWith(':');
      aligns.push(left && right ? 'center' : right ? 'right' : left ? 'left' : '');
    }
    return splitRow(header).length === aligns.length ? aligns : null;
  }

  const lineAttr = (n) => ` data-line="${n}"`;

  function renderCode(codeLines, fenceLine, info, indent) {
    const lang = info.split(/\s+/)[0];
    const rows = codeLines.length
      ? codeLines.map((l) => `<span class="cl"${lineAttr(l.n)}>${escapeHtml(stripIndent(l.t, indent))}</span>`)
      : [`<span class="cl"${lineAttr(fenceLine)}></span>`];
    return `<pre${lang ? ` data-lang="${escapeHtml(lang)}"` : ''}><code>${rows.join('')}</code></pre>`;
  }

  function renderTable(lines, start, aligns) {
    const cellHtml = (text) => text.split(/<br\s*\/?>/i).map((part) => renderInline(part)).join('<br>');
    const row = (cells, n, tag) => {
      let html = '<tr>';
      aligns.forEach((align, k) => {
        const attrs = (k === 0 ? lineAttr(n) : '') + (align ? ` class="al-${align}"` : '');
        html += `<${tag}${attrs}>${cellHtml(k < cells.length ? cells[k] : '')}</${tag}>`;
      });
      return html + '</tr>';
    };

    let html = '<div class="table-wrap"><table><thead>' + row(splitRow(lines[start].t), lines[start].n, 'th') + '</thead>';
    let i = start + 2;
    let rows = '';
    while (i < lines.length && lines[i].t.trim() && lines[i].t.includes('|')) {
      rows += row(splitRow(lines[i].t), lines[i].n, 'td');
      i += 1;
    }
    if (rows) html += `<tbody>${rows}</tbody>`;
    return { html: html + '</table></div>', next: i };
  }

  /** Ordered and unordered lists; deeper indentation nests a list in the item above it. */
  function renderList(lines, start) {
    let html = '';
    const stack = []; // Open lists, outermost first: { indent, tag }.
    let i = start;

    const close = () => {
      html += `</li></${stack.pop().tag}>`;
    };

    while (i < lines.length) {
      const line = lines[i];
      const m = LIST_ITEM.exec(line.t);

      if (!m) {
        // An indented line that starts no other block continues the item above it.
        if (line.t.trim() && indentWidth(line.t) > 0 && !startsBlock(line.t)) {
          const indent = indentWidth(line.t);
          while (stack.length > 1 && indent < stack[stack.length - 1].indent) close();
          html += `<br><span${lineAttr(line.n)}>${renderInline(line.t.trim())}</span>`;
          i += 1;
          continue;
        }
        break;
      }

      const indent = indentWidth(m[1]);
      const tag = m[2] ? 'ul' : 'ol';
      const number = m[3] ? parseInt(m[3], 10) : 1;
      const open = () => {
        html += tag === 'ol' && number !== 1 ? `<ol start="${number}">` : `<${tag}>`;
        stack.push({ indent, tag });
      };

      while (stack.length && indent < stack[stack.length - 1].indent) close();

      if (!stack.length) {
        open();
      } else {
        const top = stack[stack.length - 1];
        if (indent >= top.indent + 2) {
          open(); // Nested inside the item that is still open.
        } else if (top.tag !== tag) {
          close();
          open();
        } else {
          html += '</li>';
        }
      }

      html += `<li${lineAttr(line.n)}>${renderInline(m[5].trim())}`;
      i += 1;
    }

    while (stack.length) close();
    return { html, next: i };
  }

  /** Renders lines ({ t: text, n: source line number }) as block HTML. */
  function renderBlocks(lines) {
    let html = '';
    let paragraph = [];

    const flush = () => {
      if (!paragraph.length) return;
      html += '<p>' + paragraph.map((l) => `<span${lineAttr(l.n)}>${renderInline(l.t.trim())}</span>`).join('<br>') + '</p>';
      paragraph = [];
    };

    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.t.trim();

      if (!trimmed) {
        flush();
        i += 1;
        continue;
      }

      const fence = openFence(trimmed);
      if (fence) {
        flush();
        const indent = indentWidth(line.t);
        const code = [];
        i += 1;
        while (i < lines.length && !closesFence(lines[i].t.trim(), fence)) {
          code.push(lines[i]);
          i += 1;
        }
        i += 1; // The closing fence, if there is one.
        html += renderCode(code, line.n, fence.info, indent);
        continue;
      }

      if (isRule(trimmed)) {
        flush();
        html += `<hr${lineAttr(line.n)}>`;
        i += 1;
        continue;
      }

      const heading = parseHeading(trimmed);
      if (heading) {
        flush();
        html += `<h${heading.level}${lineAttr(line.n)}>${renderInline(heading.text)}</h${heading.level}>`;
        i += 1;
        continue;
      }

      if (trimmed[0] === '>') {
        flush();
        const quoted = [];
        while (i < lines.length) {
          const t = lines[i].t.trimStart();
          if (t[0] !== '>') break;
          quoted.push({ t: t.replace(/^> ?/, ''), n: lines[i].n });
          i += 1;
        }
        html += `<blockquote>${renderBlocks(quoted)}</blockquote>`;
        continue;
      }

      if (LIST_ITEM.test(line.t)) {
        flush();
        const list = renderList(lines, i);
        html += list.html;
        i = list.next;
        continue;
      }

      if (trimmed.includes('|') && i + 1 < lines.length) {
        const aligns = tableAlignments(trimmed, lines[i + 1].t);
        if (aligns) {
          flush();
          const table = renderTable(lines, i, aligns);
          html += table.html;
          i = table.next;
          continue;
        }
      }

      paragraph.push(line);
      i += 1;
    }

    flush();
    return html;
  }

  const renderMarkdown = (text) => renderBlocks(text.split('\n').map((t, i) => ({ t: t.replace(/\r$/, ''), n: i + 1 })));

  /** The headings, # to ######, outside fenced code blocks, with their line numbers. */
  function scanHeadings(text) {
    const headings = [];
    let fence = null;
    text.split('\n').forEach((line, index) => {
      const trimmed = line.trim();
      if (fence) {
        if (closesFence(trimmed, fence)) fence = null;
        return;
      }
      fence = openFence(trimmed);
      if (fence) return;
      const heading = parseHeading(trimmed);
      if (heading) headings.push({ level: heading.level, title: plainText(heading.text).trim(), line: index + 1 });
    });
    return headings;
  }

  // ---------------------------------------------------------------------------
  // Editor layout: where each line starts once wrapped, for the line numbers and for
  // scrolling to a heading. Lines are measured in hidden blocks styled like the editor:
  // all of them in the mirror when the width or the font changes, and only the lines
  // that changed, one at a time in the probe, while typing.
  // ---------------------------------------------------------------------------

  const probe = document.createElement('div');
  probe.className = 'mirror probe text-metrics';
  probe.setAttribute('aria-hidden', 'true');
  editorPane.appendChild(probe);

  const layout = {
    fullDirty: true, // The width or the font changed: measure every line again.
    textDirty: true, // The text changed: measure the lines that changed.
    width: -1, // The text width the heights were measured at.
    texts: [], // The text of each line, as measured.
    heights: [], // Each line's height, wrapped rows included.
    tops: [], // Each line's top, in px from the top of the text.
    rows: [], // The mirror's row elements.
    rowTexts: [], // The text of each mirror row.
    lineStarts: [0], // Each line's offset in the text.
    padTop: 0,
    lineCount: 1,
  };

  const MAX_PROBED_LINES = 200;

  const invalidateLayout = () => {
    layout.fullDirty = true;
    scheduleGutter();
  };

  const invalidateText = () => {
    layout.textDirty = true;
    scheduleGutter();
  };

  function computeLineStarts(text) {
    const starts = [0];
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
    layout.lineStarts = starts;
    layout.lineCount = starts.length;
  }

  function computeTops(from) {
    const { heights, tops } = layout;
    tops.length = heights.length;
    let y = from > 0 ? tops[from - 1] + heights[from - 1] : 0;
    for (let i = from; i < heights.length; i += 1) {
      tops[i] = y;
      y += heights[i];
    }
  }

  function measureAll(lines) {
    const { rows, rowTexts } = layout;
    for (let i = 0; i < lines.length; i += 1) {
      if (i < rows.length) {
        if (rowTexts[i] !== lines[i]) {
          rows[i].textContent = lines[i];
          rowTexts[i] = lines[i];
        }
      } else {
        const row = document.createElement('div');
        row.textContent = lines[i];
        mirror.appendChild(row);
        rows.push(row);
        rowTexts.push(lines[i]);
      }
    }
    while (rows.length > lines.length) {
      rows.pop().remove();
      rowTexts.pop();
    }

    // Fractional positions, so rounding doesn't add up over many lines.
    const origin = mirror.getBoundingClientRect().top;
    const tops = new Array(rows.length);
    for (let i = 0; i < rows.length; i += 1) tops[i] = rows[i].getBoundingClientRect().top - origin;
    const bottom = mirror.getBoundingClientRect().bottom - origin;
    layout.heights = tops.map((top, i) => (i + 1 < tops.length ? tops[i + 1] : bottom) - top);
    layout.tops = tops;
    layout.texts = lines;
  }

  function measureLine(text) {
    probe.textContent = text;
    return probe.getBoundingClientRect().height;
  }

  /** Measures again only the lines between the unchanged start and end of the text. */
  function measureChanges(lines) {
    const old = layout.texts;
    let start = 0;
    const shortest = Math.min(old.length, lines.length);
    while (start < shortest && old[start] === lines[start]) start += 1;
    let endOld = old.length;
    let endNew = lines.length;
    while (endOld > start && endNew > start && old[endOld - 1] === lines[endNew - 1]) {
      endOld -= 1;
      endNew -= 1;
    }
    if (endNew - start > MAX_PROBED_LINES) {
      measureAll(lines);
      return;
    }
    const fresh = [];
    for (let i = start; i < endNew; i += 1) fresh.push(measureLine(lines[i]));
    layout.heights = layout.heights.slice(0, start).concat(fresh, layout.heights.slice(endOld));
    layout.texts = lines;
    computeTops(start);
  }

  function ensureLayout() {
    const style = getComputedStyle(editor);
    const padLeft = parseFloat(style.paddingLeft) || 0;
    const padRight = parseFloat(style.paddingRight) || 0;
    const width = Math.max(0, editor.clientWidth - padLeft - padRight);
    layout.padTop = parseFloat(style.paddingTop) || 0;

    if (width !== layout.width) {
      layout.width = width;
      layout.fullDirty = true;
      mirror.style.width = `${width}px`;
      probe.style.width = `${width}px`;
    }

    if (layout.fullDirty) {
      measureAll(editor.value.split('\n'));
    } else if (layout.textDirty) {
      measureChanges(editor.value.split('\n'));
    }
    layout.fullDirty = false;
    layout.textDirty = false;

    const gutterWidth = parseFloat(getComputedStyle(root).getPropertyValue('--ln-col')) || 0;
    gutter.style.left = `${padLeft - gutterWidth - lineNumberGap()}px`;
    gutter.style.width = `${gutterWidth}px`;
  }

  /** The line (from 0) that contains the text offset. */
  function lineAt(offset) {
    const starts = layout.lineStarts;
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** The first line (from 0) whose box reaches below `y`, in text coordinates. */
  function lineAtY(y) {
    const tops = layout.tops;
    let lo = 0;
    let hi = tops.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (tops[mid] <= y) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  // ---------------------------------------------------------------------------
  // Line numbers
  // ---------------------------------------------------------------------------

  const numberFontSize = () => Math.max(9, state.fontSize * 0.8);
  const lineNumberGap = () => Math.round(Math.max(10, numberFontSize() * 1.1));

  /** Sizes the gutter for the number of lines, in both the editor and the preview. */
  function updateGutterWidth() {
    if (!state.lineNumbers) {
      root.style.setProperty('--ln-col', '0px');
      root.style.setProperty('--ln-gap', '0px');
      root.style.setProperty('--gutter', '0px');
      return;
    }
    const digits = Math.max(2, String(layout.lineCount).length);
    const column = Math.ceil(digits * MONO_ADVANCE * numberFontSize());
    const gap = lineNumberGap();
    const value = `${column}px`;
    if (root.style.getPropertyValue('--ln-col') !== value || root.style.getPropertyValue('--ln-gap') !== `${gap}px`) {
      root.style.setProperty('--ln-col', value);
      root.style.setProperty('--ln-gap', `${gap}px`);
      root.style.setProperty('--gutter', `${column + gap}px`);
      layout.fullDirty = true;
    }
  }

  let gutterFrame = 0;
  function scheduleGutter() {
    if (!gutterFrame) gutterFrame = requestAnimationFrame(paintGutter);
  }

  let caretLine = 0;
  const gutterPool = [];

  function paintGutter() {
    gutterFrame = 0;
    if (!state.lineNumbers || state.markdown) {
      gutter.hidden = true;
      return;
    }
    gutter.hidden = false;
    ensureLayout();

    const caret = editor.selectionDirection === 'backward' ? editor.selectionStart : editor.selectionEnd;
    caretLine = lineAt(caret);

    const { tops, padTop } = layout;
    const scrollTop = editor.scrollTop;
    const viewTop = scrollTop - padTop;
    const viewBottom = viewTop + editor.clientHeight;
    const lineHeight = state.fontSize * LINE_HEIGHT;

    let used = 0;
    for (let i = Math.max(0, lineAtY(viewTop - lineHeight)); i < tops.length && tops[i] < viewBottom; i += 1) {
      let el = gutterPool[used];
      if (!el) {
        el = document.createElement('div');
        el.className = 'ln';
        gutter.appendChild(el);
        gutterPool.push(el);
      }
      const label = String(i + 1);
      if (el.textContent !== label) el.textContent = label;
      el.style.top = `${padTop + tops[i] - scrollTop}px`;
      el.classList.toggle('current', i === caretLine);
      el.hidden = false;
      used += 1;
    }
    for (let i = used; i < gutterPool.length; i += 1) gutterPool[i].hidden = true;
  }

  // ---------------------------------------------------------------------------
  // Smooth scrolling (0.5 s, ease-in-out)
  // ---------------------------------------------------------------------------

  /** CSS's cubic-bezier() timing function. */
  function cubicBezier(x1, y1, x2, y2) {
    const cx = 3 * x1;
    const bx = 3 * (x2 - x1) - cx;
    const ax = 1 - cx - bx;
    const cy = 3 * y1;
    const by = 3 * (y2 - y1) - cy;
    const ay = 1 - cy - by;
    const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
    const sampleY = (t) => ((ay * t + by) * t + cy) * t;
    const slopeX = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let t = x;
      for (let k = 0; k < 8; k += 1) {
        const error = sampleX(t) - x;
        if (Math.abs(error) < 1e-6) return sampleY(t);
        const slope = slopeX(t);
        if (Math.abs(slope) < 1e-6) break;
        t -= error / slope;
      }
      let lo = 0;
      let hi = 1;
      t = x;
      for (let k = 0; k < 30; k += 1) {
        const value = sampleX(t);
        if (Math.abs(value - x) < 1e-6) break;
        if (value < x) lo = t;
        else hi = t;
        t = (lo + hi) / 2;
      }
      return sampleY(t);
    };
  }

  const easeInOut = cubicBezier(0.42, 0, 0.58, 1);
  let scrollAnimation = 0;

  function stopScrollAnimation() {
    if (scrollAnimation) cancelAnimationFrame(scrollAnimation);
    scrollAnimation = 0;
  }

  function animateScroll(scroller, target) {
    stopScrollAnimation();
    const max = scroller.scrollHeight - scroller.clientHeight;
    const to = Math.max(0, Math.min(max, Math.round(target)));
    const from = scroller.scrollTop;
    if (to === from) return;
    const start = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - start) / SCROLL_DURATION);
      scroller.scrollTop = from + (to - from) * easeInOut(progress);
      scrollAnimation = progress < 1 ? requestAnimationFrame(step) : 0;
    };
    scrollAnimation = requestAnimationFrame(step);
  }

  // Scrolling, clicking or typing stops a scroll in progress where it is.
  for (const scroller of [editor, preview]) {
    for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
      scroller.addEventListener(type, stopScrollAnimation, { passive: true });
    }
  }

  /** Where an element of the preview starts, as a scrollTop that puts it at the top. */
  function previewOffset(el) {
    const padTop = parseFloat(getComputedStyle(preview).paddingTop) || 0;
    return el.getBoundingClientRect().top - preview.getBoundingClientRect().top + preview.scrollTop - padTop;
  }

  function scrollToLine(line) {
    if (state.markdown) {
      const heading = markdownView.querySelector(
        ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((h) => `${h}[data-line="${line}"]`).join(',')
      );
      if (heading) animateScroll(preview, previewOffset(heading));
      return;
    }

    ensureLayout();
    const index = Math.min(line - 1, layout.tops.length - 1);
    const scrollTop = editor.scrollTop;
    const offset = layout.lineStarts[index] ?? 0;
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(offset, offset);
    editor.scrollTop = scrollTop; // Placing the caret mustn't jump; the animation scrolls.
    animateScroll(editor, layout.tops[index]);
    scheduleGutter();
  }

  // ---------------------------------------------------------------------------
  // Markdown view
  // ---------------------------------------------------------------------------

  let renderedText = null;

  function renderPreview() {
    if (renderedText === editor.value) return;
    renderedText = editor.value;
    markdownView.innerHTML = renderMarkdown(renderedText);
  }

  /** The first source line visible at the top of the editor. */
  function editorTopLine() {
    ensureLayout();
    return lineAtY(editor.scrollTop) + 1;
  }

  /** Scrolls the preview to the block of `line`, or the last one before it. */
  function scrollPreviewToLine(line) {
    if (line <= 1) {
      preview.scrollTop = 0;
      return;
    }
    let target = null;
    for (const el of markdownView.querySelectorAll('[data-line]')) {
      if (Number(el.dataset.line) > line) break;
      target = el;
    }
    preview.scrollTop = target ? previewOffset(target) : 0;
  }

  /** The source line of the first block at the top of the preview. */
  function previewTopLine() {
    if (preview.scrollTop <= 0) return 1;
    const top = preview.getBoundingClientRect().top + (parseFloat(getComputedStyle(preview).paddingTop) || 0);
    for (const el of markdownView.querySelectorAll('[data-line]')) {
      if (el.getBoundingClientRect().bottom > top) return Number(el.dataset.line);
    }
    return layout.lineCount;
  }

  function applyMarkdown({ keepPosition = false } = {}) {
    stopScrollAnimation();
    markdownToggle.checked = state.markdown;
    if (state.markdown) {
      const line = keepPosition ? editorTopLine() : 1;
      renderPreview();
      editorPane.hidden = true;
      preview.hidden = false;
      if (keepPosition) scrollPreviewToLine(line);
    } else {
      const line = keepPosition && !preview.hidden ? previewTopLine() : 1;
      preview.hidden = true;
      editorPane.hidden = false;
      if (keepPosition) {
        ensureLayout();
        editor.scrollTop = layout.tops[Math.min(line, layout.tops.length) - 1] ?? 0;
      }
      editor.focus({ preventScroll: true });
    }
    scheduleGutter();
  }

  // ---------------------------------------------------------------------------
  // Table of contents
  // ---------------------------------------------------------------------------

  let tocOpen = false;
  let tocFrame = 0;

  function buildToc() {
    tocFrame = 0;
    const headings = scanHeadings(editor.value);
    tocList.textContent = '';
    tocEmpty.hidden = headings.length > 0;
    const topLevel = headings.reduce((min, h) => Math.min(min, h.level), 6);
    const fragment = document.createDocumentFragment();
    for (const heading of headings) {
      const depth = heading.level - topLevel;
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `toc-item${depth === 0 ? ' top' : ''}${depth >= 2 ? ' deep' : ''}`;
      button.style.setProperty('--depth', String(depth));
      button.dataset.line = String(heading.line);
      button.textContent = heading.title || ' ';
      item.appendChild(button);
      fragment.appendChild(item);
    }
    tocList.appendChild(fragment);
  }

  function openToc() {
    if (tocOpen) return;
    tocOpen = true;
    buildToc();
    toc.classList.add('open');
  }

  function closeToc() {
    if (!tocOpen) return;
    tocOpen = false;
    toc.classList.remove('open');
    if (toc.contains(document.activeElement)) {
      if (state.markdown) preview.focus({ preventScroll: true });
      else editor.focus({ preventScroll: true });
    }
  }

  const withinContent = (y) => {
    const rect = content.getBoundingClientRect();
    return y >= rect.top && y < rect.bottom;
  };

  document.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || settingsDialog.open) return;
    if (!tocOpen) {
      if (event.clientX < EDGE && event.buttons === 0 && withinContent(event.clientY)) openToc();
    } else if (event.clientX >= toc.offsetWidth || !withinContent(event.clientY)) {
      closeToc();
    }
  });

  // Leaving the window over the left edge also brings the panel in; leaving it
  // anywhere else takes it away.
  document.addEventListener('mouseout', (event) => {
    if (event.relatedTarget || settingsDialog.open) return;
    if (event.clientX < EDGE && withinContent(event.clientY)) openToc();
    else closeToc();
  });

  tocList.addEventListener('click', (event) => {
    const button = event.target.closest('.toc-item');
    if (button) scrollToLine(Number(button.dataset.line));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && tocOpen) closeToc();
  });

  // ---------------------------------------------------------------------------
  // Settings and switches
  // ---------------------------------------------------------------------------

  function applyFontSize() {
    root.style.setProperty('--fs', `${state.fontSize}px`);
    fontSizeInput.value = String(state.fontSize);
    fontSizeValue.textContent = `${state.fontSize} px`;
    updateGutterWidth();
    invalidateLayout();
  }

  function applyLineNumbers() {
    lineNumbersInput.checked = state.lineNumbers;
    body.classList.toggle('line-numbers', state.lineNumbers);
    updateGutterWidth();
    invalidateLayout();
  }

  function applyCenter() {
    centerToggle.checked = state.center;
    body.classList.toggle('centered', state.center);
    invalidateLayout();
  }

  fontSizeInput.addEventListener('input', () => {
    state.fontSize = clampFontSize(Number(fontSizeInput.value));
    store.set(KEYS.fontSize, String(state.fontSize));
    applyFontSize();
  });

  lineNumbersInput.addEventListener('change', () => {
    state.lineNumbers = lineNumbersInput.checked;
    store.set(KEYS.lineNumbers, String(state.lineNumbers));
    applyLineNumbers();
  });

  centerToggle.addEventListener('change', () => {
    state.center = centerToggle.checked;
    store.set(KEYS.center, String(state.center));
    applyCenter();
  });

  markdownToggle.addEventListener('change', () => {
    state.markdown = markdownToggle.checked;
    store.set(KEYS.markdown, String(state.markdown));
    applyMarkdown({ keepPosition: true });
  });

  settingsButton.addEventListener('click', () => {
    closeToc();
    settingsDialog.showModal();
  });

  settingsClose.addEventListener('click', () => settingsDialog.close());

  // A click on the backdrop closes the dialog. Both ends of the click must be outside it,
  // so dragging the slider out of the dialog doesn't close it.
  const outsideDialog = (event) => {
    const rect = settingsDialog.getBoundingClientRect();
    return (
      event.target === settingsDialog &&
      (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)
    );
  };
  let pressedOutside = false;
  settingsDialog.addEventListener('pointerdown', (event) => {
    pressedOutside = outsideDialog(event);
  });
  settingsDialog.addEventListener('click', (event) => {
    if (pressedOutside && outsideDialog(event)) settingsDialog.close();
    pressedOutside = false;
  });

  settingsDialog.addEventListener('close', () => {
    if (!state.markdown) editor.focus({ preventScroll: true });
  });

  // ---------------------------------------------------------------------------
  // Text
  // ---------------------------------------------------------------------------

  function textChanged() {
    computeLineStarts(editor.value);
    updateGutterWidth();
    invalidateText();
    if (tocOpen && !tocFrame) tocFrame = requestAnimationFrame(buildToc);
  }

  editor.addEventListener('input', () => {
    store.set(KEYS.text, editor.value);
    textChanged();
  });

  editor.addEventListener('scroll', () => {
    if (state.lineNumbers) paintGutter();
  });

  const caretMoved = () => {
    if (state.lineNumbers) scheduleGutter();
  };
  for (const type of ['keyup', 'mouseup', 'focus', 'select', 'selectionchange']) {
    editor.addEventListener(type, caretMoved);
  }
  document.addEventListener('selectionchange', () => {
    if (document.activeElement === editor) caretMoved();
  });

  new ResizeObserver(invalidateLayout).observe(editorPane);

  if (document.fonts) {
    document.fonts.addEventListener('loadingdone', invalidateLayout);
    document.fonts.ready.then(invalidateLayout);
  }

  // Keep tabs in step: a change saved in another tab shows up here.
  window.addEventListener('storage', (event) => {
    if (event.storageArea !== localStorage || event.newValue === null) return;
    switch (event.key) {
      case KEYS.text: {
        if (event.newValue === editor.value) return;
        const { selectionStart, selectionEnd, scrollTop } = editor;
        editor.value = event.newValue;
        editor.setSelectionRange(Math.min(selectionStart, editor.value.length), Math.min(selectionEnd, editor.value.length));
        editor.scrollTop = scrollTop;
        textChanged();
        if (state.markdown) {
          const top = preview.scrollTop;
          renderPreview();
          preview.scrollTop = top;
        }
        break;
      }
      case KEYS.fontSize:
        state.fontSize = clampFontSize(parseInt(event.newValue, 10));
        applyFontSize();
        break;
      case KEYS.lineNumbers:
        state.lineNumbers = event.newValue === 'true';
        applyLineNumbers();
        break;
      case KEYS.center:
        state.center = event.newValue === 'true';
        applyCenter();
        break;
      case KEYS.markdown:
        state.markdown = event.newValue === 'true';
        applyMarkdown({ keepPosition: true });
        break;
      default:
    }
  });

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------

  editor.value = store.get(KEYS.text) ?? '';
  editor.setSelectionRange(0, 0); // Setting the value leaves the caret at the end; the view starts at the top.
  computeLineStarts(editor.value);
  applyFontSize();
  applyLineNumbers();
  applyCenter();
  applyMarkdown();
})();
