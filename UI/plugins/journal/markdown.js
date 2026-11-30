'use strict';
// A small, safe Markdown renderer for journal entries. Every piece of source text
// passes through esc(), and links are limited to http, https, and mailto.
// Supported: headings, paragraphs with line breaks, **bold**, *italic*, ~~strike~~,
// `code`, fenced code, quotes, nested and task lists, tables, rules, [links](url),
// bare URLs, DOIs, arXiv IDs, and #tags.
const JournalMarkdown = (() => {
  const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([^`\s]*)[ \t]*$/;
  const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
  const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  const QUOTE = /^ {0,3}>/;
  const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
  const TASK = /^\[([ xX])\][ \t]+([\s\S]*)$/;
  const TABLE_RULE = /^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/;
  const isTable = (lines, i) => lines[i].includes('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]) && lines[i + 1].includes('-');
  const startsBlock = (lines, i) => FENCE.test(lines[i]) || HEADING.test(lines[i]) || RULE.test(lines[i]) ||
    QUOTE.test(lines[i]) || ITEM.test(lines[i]) || isTable(lines, i);
  const width = space => space.replace(/\t/g, '    ').length;

  function safeUrl(raw) {
    let value = raw.trim();
    if (/^doi:/i.test(value)) value = 'https://doi.org/' + value.slice(4).trim();
    else if (/^www\./i.test(value)) value = 'https://' + value;
    try {
      const url = new URL(value);
      return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : '';
    } catch { return '' }
  }
  const link = (href, label) => '<a class="md-link" href="' + esc(href) + '" title="' + esc(href) + '">' + label + '</a>';

  // Punctuation that ends a sentence rather than a link, including CJK punctuation.
  const TRAIL = /[.,;:!?'"*_~)\]}>，。；：！？、）】》」』]+$/u;
  function trimLink(text) {
    let end = text.replace(TRAIL, '');
    // Keep a closing parenthesis that balances one inside the link, as in Wikipedia URLs.
    while (end.length < text.length && text[end.length] === ')' && end.split('(').length > end.split(')').length) end += ')';
    return end;
  }
  const WORD = /[\p{L}\p{N}_]/u;
  const before = ctx => ctx.src[ctx.i - 1] || '';
  const after = (ctx, m) => ctx.src[ctx.i + m[0].length] || '';

  // Each rule is tried only where its first character appears. A rule returns
  // HTML for the whole match, {html, length} for part of it, or null to pass.
  const RULES = [
    [/\\([\\`*_{}[\]()#+\-.!~>|])/y, m => esc(m[1])],
    [/(`+)(?!`)([\s\S]*?[^`])\1(?!`)/y, m => '<code>' + esc(m[2].replace(/^ ([\s\S]*) $/, '$1')) + '</code>'],
    [/\[([^\]\n]+)\]\(\s*<?([^\s<>()]+(?:\([^\s<>()]*\)[^\s<>()]*)*)>?\s*\)/y, (m, ctx) => {
      if (ctx.inLink) return null;
      const href = safeUrl(m[2]);
      return href ? link(href, inline(m[1], ctx.opts, true)) : null;
    }],
    // Full-width punctuation ends a link: Chinese text often follows one without a space.
    [/(?:https?:\/\/|www\.)[^\s<>"'`，。；：！？、（）【】《》「」『』]+/iy, (m, ctx) => {
      if (ctx.inLink || WORD.test(before(ctx))) return null;
      const text = trimLink(m[0]), href = safeUrl(text);
      return href && text.length > 8 ? {html:link(href, esc(text)), length:text.length} : null;
    }],
    [/(?:doi:[ \t]?)?10\.\d{4,9}\/[^\s<>"'`，。；：！？、（）【】《》「」『』]+/iy, (m, ctx) => {
      if (ctx.inLink || /[\w./:]/.test(before(ctx))) return null;
      const text = trimLink(m[0]), id = text.replace(/^doi:[ \t]?/i, '');
      return {html:link('https://doi.org/' + encodeURI(id), esc(text)), length:text.length};
    }],
    [/arxiv:[ \t]?(\d{4}\.\d{4,5}(?:v\d+)?)/iy, (m, ctx) => ctx.inLink || WORD.test(before(ctx)) ? null :
      link('https://arxiv.org/abs/' + m[1], esc(m[0]))],
    [/(\*\*|__)(?=\S)([\s\S]*?\S)\1/y, (m, ctx) => m[1] === '__' && (WORD.test(before(ctx)) || WORD.test(after(ctx, m))) ? null :
      '<strong>' + inline(m[2], ctx.opts, ctx.inLink) + '</strong>'],
    [/~~(?=\S)([\s\S]*?\S)~~/y, (m, ctx) => '<del>' + inline(m[1], ctx.opts, ctx.inLink) + '</del>'],
    [/([*_])(?=[^\s*_])([\s\S]*?[^\s*_])\1(?![*_])/y, (m, ctx) => m[1] === '_' && (WORD.test(before(ctx)) || WORD.test(after(ctx, m))) ? null :
      '<em>' + inline(m[2], ctx.opts, ctx.inLink) + '</em>'],
    // #tag: starts after a space or punctuation, contains a letter, and may use CJK.
    [/[#＃](?=[\p{L}\p{N}_\-/]*\p{L})[\p{L}\p{N}_][\p{L}\p{N}_\-/]{0,39}/uy, (m, ctx) => {
      if (ctx.inLink || /[\p{L}\p{N}_&/#＃\]]/u.test(before(ctx))) return null;
      const text = m[0].replace(/[-/]+$/, '');
      const name = text.slice(1);
      return {html:ctx.opts.tag ? ctx.opts.tag(name) : esc(text), length:text.length};
    }],
  ];
  const TRIGGER = /[\\`[hHwWdD1aA*_~#＃]/;

  function inline(src, opts = {}, inLink = false) {
    let html = '', plain = '', i = 0;
    const flush = () => { if (plain) { html += esc(plain).replace(/\n/g, '<br>'); plain = '' } };
    while (i < src.length) {
      let matched = false;
      if (TRIGGER.test(src[i])) {
        for (const [pattern, make] of RULES) {
          pattern.lastIndex = i;
          const m = pattern.exec(src);
          if (!m) continue;
          const out = make(m, {src, i, opts, inLink});
          if (out == null) continue;
          flush();
          if (typeof out === 'string') { html += out; i += m[0].length }
          else { html += out.html; i += out.length }
          matched = true;
          break;
        }
      }
      if (!matched) plain += src[i++];
    }
    flush();
    return html;
  }

  function cells(line) {
    let text = line.trim();
    if (text.startsWith('|')) text = text.slice(1);
    if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
    return text.split(/(?<!\\)\|/).map(cell => cell.trim());
  }
  function table(lines, start, opts) {
    const head = cells(lines[start]);
    const align = cells(lines[start + 1]).map(cell => cell.startsWith(':') && cell.endsWith(':') ? ' class="md-center"' : cell.endsWith(':') ? ' class="md-right"' : '');
    let i = start + 2, body = '';
    while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
      const row = cells(lines[i++]);
      body += '<tr>' + head.map((_, c) => '<td' + (align[c] || '') + '>' + inline(row[c] || '', opts) + '</td>').join('') + '</tr>';
    }
    return {html:'<div class="md-table"><table><thead><tr>' + head.map((cell, c) => '<th' + (align[c] || '') + '>' + inline(cell, opts) + '</th>').join('') +
      '</tr></thead>' + (body ? '<tbody>' + body + '</tbody>' : '') + '</table></div>', next:i};
  }

  function list(lines, start, opts) {
    const items = [];
    let i = start;
    while (i < lines.length) {
      const m = ITEM.exec(lines[i]);
      if (m && !RULE.test(lines[i])) { items.push({indent:width(m[1]), ordered:/\d/.test(m[2]), number:parseInt(m[2], 10), text:[m[3]]}); i++; continue }
      // An indented line continues the item above it.
      if (items.length && lines[i].trim() && /^[ \t]+/.test(lines[i]) && !startsBlock(lines, i)) { items.at(-1).text.push(lines[i].trim()); i++; continue }
      break;
    }
    let html = '';
    const stack = [];
    for (const item of items) {
      const tag = item.ordered ? 'ol' : 'ul';
      while (stack.length > 1 && item.indent < stack.at(-1).indent) html += '</li></' + stack.pop().tag + '>';
      const top = stack.at(-1);
      if (!top || item.indent > top.indent) {
        html += '<' + tag + (item.ordered && item.number !== 1 ? ' start="' + item.number + '"' : '') + '>';
        stack.push({indent:item.indent, tag});
      } else if (top.tag !== tag) {
        html += '</li></' + stack.pop().tag + '><' + tag + '>';
        stack.push({indent:item.indent, tag});
      } else html += '</li>';
      const text = item.text.join('\n');
      const task = TASK.exec(text);
      html += task ? '<li class="md-task"><span class="md-box' + (task[1] === ' ' ? '' : ' checked') + '" role="img" aria-label="' +
        (task[1] === ' ' ? 'Not done' : 'Done') + '"></span>' + inline(task[2], opts) : '<li>' + inline(text, opts);
    }
    while (stack.length) html += '</li></' + stack.pop().tag + '>';
    return {html, next:i};
  }

  function blocks(lines, opts) {
    let html = '', i = 0, m;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue }
      if ((m = FENCE.exec(line))) {
        const close = new RegExp('^ {0,3}' + (m[1][0] === '`' ? '`' : '~') + '{' + m[1].length + ',}[ \\t]*$');
        const body = [];
        for (i++; i < lines.length && !close.test(lines[i]); i++) body.push(lines[i]);
        i++;
        html += '<pre><code>' + esc(body.join('\n')) + '</code></pre>';
        continue;
      }
      if ((m = HEADING.exec(line))) {
        // Entries sit under day and title headings, so # starts at opts.headingLevel.
        const level = Math.min(m[1].length, 3), tag = 'h' + Math.min(6, (opts.headingLevel || 3) + level - 1);
        html += '<' + tag + ' class="md-h' + level + '">' + inline(m[2], opts) + '</' + tag + '>';
        i++;
        continue;
      }
      if (RULE.test(line)) { html += '<hr>'; i++; continue }
      if (QUOTE.test(line)) {
        const body = [];
        while (i < lines.length && QUOTE.test(lines[i])) body.push(lines[i++].replace(/^ {0,3}> ?/, ''));
        html += '<blockquote>' + blocks(body, opts) + '</blockquote>';
        continue;
      }
      if (isTable(lines, i)) { const out = table(lines, i, opts); html += out.html; i = out.next; continue }
      if (ITEM.test(line)) { const out = list(lines, i, opts); html += out.html; i = out.next; continue }
      const body = [line];
      for (i++; i < lines.length && lines[i].trim() && !startsBlock(lines, i); i++) body.push(lines[i]);
      html += '<p>' + inline(body.join('\n'), opts) + '</p>';
    }
    return html;
  }

  const render = (src, opts = {}) => blocks(String(src ?? '').replace(/\r\n?/g, '\n').split('\n'), opts);
  // Tags use the same rules as rendering, so code, links, and C# never count.
  function tags(src) {
    const found = new Map();
    render(src, {tag:name => { const key = name.toLocaleLowerCase(); if (!found.has(key)) found.set(key, name); return '' }});
    return found;
  }
  return {render, inline, tags, safeUrl};
})();
