/* Caderno — notas em Markdown, com data em tudo, modelos e sincronização com o Google Drive. */
'use strict';

/* ---------- utilidades ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const TZ = 'America/Fortaleza';
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
const nowIso = () => new Date().toISOString();

const fmt = (opts) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, ...opts });
const F_DATE = fmt({ day: '2-digit', month: '2-digit', year: 'numeric' });
const F_TIME = fmt({ hour: '2-digit', minute: '2-digit', hour23: true, hourCycle: 'h23' });
const F_WEEK = fmt({ weekday: 'long' });
const F_MONTH = fmt({ month: 'long', year: 'numeric' });
const F_YMD = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fDate = (iso) => F_DATE.format(new Date(iso));
const fTime = (iso) => F_TIME.format(new Date(iso));
const fMonth = (iso) => F_MONTH.format(new Date(iso));
const ymd = (iso) => F_YMD.format(new Date(iso));
const fileStamp = (iso) => `${ymd(iso)}_${fTime(iso).replace(':', '')}`;

function esc(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function norm(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}

/* ---------- modelos iniciais (inferidos do repositório; o Hugo ajusta) ---------- */
const DEFAULT_TEMPLATES = [
  { id: 'rapida', name: 'Nota rápida', body: '# Nota — {{data}} {{hora}}\n\n' },
  { id: 'relatoria', name: 'Relatoria de reunião', body:
`# [PROJETO] Relatoria — Reunião [tipo] — {{data}}

Data: {{data}} · Horário: {{hora}}–hh:mm · Local/plataforma:
Participantes:
Relatoria (quem anotou):

## Informes
- 

## Pauta
1. 
2. 

## Deliberações
### Item 1 — 
- 

## Encaminhamentos
| Encaminhamento | Responsável | Prazo |
|---|---|---|
| | | dd/mm/aaaa |

## Próxima reunião
Data: · Pauta prevista:

Tags: #projeto #reunião #relatoria
` },
  { id: 'palestra', name: 'Palestra / evento', body:
`# Palestra — [tema] — {{data}}

Evento/organização: · Local/plataforma: · Horário: {{hora}}
Palestrante(s):

## Ideias centrais
- 

## Citações e dados (CONFERIR na fonte)
- 

## Referências para o Zotero
- 

## Para fazer depois
- [ ] 

Tags: #palestra
` },
  { id: 'aula', name: 'Aula / disciplina', body:
`# Aula — [disciplina] — {{data}} ({{dia}})

Turma: · Tema:

## Plano
- 

## O que aconteceu
- 

## Pendências
- [ ] 

Tags: #docência
` },
  { id: 'fichamento', name: 'Fichamento de leitura', body:
`# Fichamento — [autor, ano] — {{data}}

Referência (ABNT):
Zotero (coleção/chave):

## Tese central
- 

## Argumentos
- 

## Trechos úteis (com página)
> 

## Diálogo com a minha pesquisa
- 

Tags: #leitura #fichamento
` },
  { id: 'orientacao', name: 'Orientação', body:
`# Orientação — {{data}}

Orientando(a): · Trabalho:
Horário: {{hora}}

## O que foi discutido
- 

## Combinados e prazos
- [ ] 

Tags: #orientação
` },
];

/* ---------- estado e armazenamento ---------- */
const LS = { notes: 'caderno.notes', tpls: 'caderno.templates', set: 'caderno.settings' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const state = {
  notes: load(LS.notes, []),
  templates: load(LS.tpls, null) || DEFAULT_TEMPLATES.map((t) => ({ ...t })),
  settings: Object.assign({ clientId: '', folderId: '', lastSync: '', connected: false }, load(LS.set, {})),
  selId: null, mode: 'edit',
};
function persist() {
  try {
    localStorage.setItem(LS.notes, JSON.stringify(state.notes));
    localStorage.setItem(LS.tpls, JSON.stringify(state.templates));
    localStorage.setItem(LS.set, JSON.stringify(state.settings));
  } catch (e) { toast('Sem espaço para salvar localmente. Baixe uma cópia de segurança.', 5000); }
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------- notas ---------- */
function titleOf(body) {
  for (const line of body.split('\n')) {
    const t = line.replace(/^#{1,6}\s*/, '').replace(/[*_`>#]/g, '').trim();
    if (t) return t.slice(0, 120);
  }
  return 'Sem título';
}
function fillVars(text) {
  const iso = nowIso();
  const wk = F_WEEK.format(new Date(iso));
  return text.replaceAll('{{data}}', fDate(iso)).replaceAll('{{hora}}', fTime(iso)).replaceAll('{{dia}}', wk);
}
function createNote(tpl) {
  const iso = nowIso();
  const n = { id: uid(), body: fillVars(tpl.body), tpl: tpl.name, created: iso, updated: iso, driveId: null, remoteMod: '', dirty: true, deleted: false };
  state.notes.push(n); persist();
  return n;
}
const byId = (id) => state.notes.find((n) => n.id === id);

/* ---------- lista, busca e filtros ---------- */
function haystack(n) {
  return norm([titleOf(n.body), n.body, n.tpl || '', fDate(n.created), fDate(n.updated), fMonth(n.created)].join(' \n '));
}
function filtered() {
  const q = norm($('#search').value.trim());
  const terms = q ? q.split(/\s+/) : [];
  const from = $('#dateFrom').value, to = $('#dateTo').value;
  const trash = $('#showTrash').checked, tpl = $('#tplFilter').value, sort = $('#sortBy').value;
  return state.notes
    .filter((n) => !!n.deleted === trash)
    .filter((n) => !tpl || n.tpl === tpl)
    .filter((n) => { const d = ymd(n.created), u = ymd(n.updated); return (!from || u >= from || d >= from) && (!to || d <= to || u <= to); })
    .filter((n) => { if (!terms.length) return true; const h = haystack(n); return terms.every((t) => h.includes(t)); })
    .sort((a, b) => (b[sort] || '').localeCompare(a[sort] || ''));
}
function snippet(n, terms) {
  const lines = n.body.split('\n').map((l) => l.trim()).filter(Boolean).slice(1);
  let line = lines[0] || '';
  if (terms.length) {
    const hit = lines.find((l) => terms.some((t) => norm(l).includes(t)));
    if (hit) line = hit;
  }
  return line.replace(/[#*_`>]/g, '').slice(0, 140);
}
function renderList() {
  const items = filtered();
  const q = norm($('#search').value.trim());
  const terms = q ? q.split(/\s+/) : [];
  const sort = $('#sortBy').value;
  const ul = $('#list'); ul.innerHTML = '';
  let month = '';
  for (const n of items) {
    const m = fMonth(n[sort]);
    if (m !== month) { month = m; const li = document.createElement('li'); li.className = 'month'; li.textContent = m; ul.appendChild(li); }
    const li = document.createElement('li');
    li.className = 'item' + (n.id === state.selId ? ' sel' : ''); li.dataset.id = n.id;
    li.innerHTML = `<div class="t">${esc(titleOf(n.body))}</div><div class="s">${esc(snippet(n, terms))}</div>
      <div class="d"><span>${fDate(n.created)} ${fTime(n.created)}</span>${n.tpl ? `<span>· ${esc(n.tpl)}</span>` : ''}${n.dirty && state.settings.connected ? '<span>· ⟳</span>' : ''}</div>`;
    ul.appendChild(li);
  }
  $('#count').textContent = `${items.length} nota${items.length === 1 ? '' : 's'}${$('#showTrash').checked ? ' na lixeira' : ''}`;
  if (!items.length) { const li = document.createElement('li'); li.className = 'count'; li.style.padding = '14px 4px'; li.textContent = q ? 'Nada encontrado.' : 'Nenhuma nota aqui.'; ul.appendChild(li); }
}
function refreshTplFilter() {
  const sel = $('#tplFilter'), cur = sel.value;
  const names = [...new Set([...state.templates.map((t) => t.name), ...state.notes.map((n) => n.tpl).filter(Boolean)])];
  sel.innerHTML = '<option value="">Todos os modelos</option>' + names.map((n) => `<option>${esc(n)}</option>`).join('');
  sel.value = names.includes(cur) ? cur : '';
}

/* ---------- editor ---------- */
const view = (v) => ($('#app').dataset.view = v);
function openNote(id) {
  const n = byId(id); if (!n) return;
  state.selId = id;
  $('#empty').hidden = true; $('#pane').hidden = false;
  $('#text').value = n.body;
  $('#btnDelete').hidden = !!n.deleted; $('#btnRestore').hidden = !n.deleted;
  $('#text').readOnly = !!n.deleted;
  renderMeta(); renderPreview(); renderList(); view('edit');
}
function renderMeta() {
  const n = byId(state.selId); if (!n) return;
  $('#meta').innerHTML = `<b>${esc(titleOf(n.body))}</b>Criada ${fDate(n.created)} ${fTime(n.created)} · atualizada ${fDate(n.updated)} ${fTime(n.updated)}${n.tpl ? ' · ' + esc(n.tpl) : ''}`;
  const words = (n.body.match(/\S+/g) || []).length;
  $('#statusbar').innerHTML = `<span>${words} palavras</span><span>${n.body.length} caracteres</span><span>${n.driveId ? 'no Drive' : state.settings.connected ? 'a enviar ao Drive' : 'só neste aparelho'}</span>`;
}
let saveTimer;
function onType() {
  const n = byId(state.selId); if (!n || n.deleted) return;
  n.body = $('#text').value; n.updated = nowIso(); n.dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { persist(); renderList(); scheduleSync(); }, 500);
  renderMeta();
  if (state.mode !== 'edit') renderPreview();
}
function renderPreview() {
  const n = byId(state.selId); if (!n) return;
  $('#preview').innerHTML = mdToHtml(n.body, true);
}
function mdToHtml(md, interactive) {
  let html = marked.parse(md, { gfm: true, breaks: false });
  html = html.replace(/<li>(\s*(?:<p>)?)<input (?:checked="" )?disabled="" type="checkbox">/g, (m, pre) => {
    const done = /checked/.test(m);
    return `<li class="task${done ? ' done' : ''}">${pre}<input type="checkbox"${done ? ' checked' : ''}${interactive ? '' : ' disabled'}>`;
  });
  return html;
}
function setMode(m) {
  state.mode = m;
  $('#work').dataset.mode = m;
  $$('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  $('#toolbar').hidden = m === 'read';
  if (m !== 'edit') renderPreview();
}
// marcar/desmarcar tarefa na pré-visualização altera o texto-fonte
$('#preview').addEventListener('change', (e) => {
  if (!e.target.matches('input[type=checkbox]')) return;
  const n = byId(state.selId); if (!n || n.deleted) { e.preventDefault(); return; }
  const boxes = $$('#preview input[type=checkbox]');
  const idx = boxes.indexOf(e.target);
  let i = -1;
  n.body = n.body.replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]/gm, (m, pre, st) => {
    i++; return i === idx ? `${pre}[${e.target.checked ? 'x' : ' '}]` : m;
  });
  n.updated = nowIso(); n.dirty = true; $('#text').value = n.body;
  persist(); renderPreview(); renderList(); renderMeta(); scheduleSync();
});

/* barra de formatação */
function wrap(before, after = before, placeholder = 'texto') {
  const ta = $('#text'); const { selectionStart: s, selectionEnd: e, value } = ta;
  const sel = value.slice(s, e) || placeholder;
  ta.setRangeText(before + sel + after, s, e, 'end');
  ta.setSelectionRange(s + before.length, s + before.length + sel.length);
  ta.focus(); onType();
}
function linePrefix(prefix) {
  const ta = $('#text'); const { selectionStart: s, selectionEnd: e, value } = ta;
  const a = value.lastIndexOf('\n', s - 1) + 1; let b = value.indexOf('\n', e); if (b < 0) b = value.length;
  const block = value.slice(a, b).split('\n').map((l) => prefix + l.replace(/^#{1,6}\s+/, '')).join('\n');
  ta.setRangeText(block, a, b, 'end'); ta.focus(); onType();
}
const ACTIONS = {
  h1: () => linePrefix('# '), h2: () => linePrefix('## '),
  bold: () => wrap('**'), italic: () => wrap('*'),
  ul: () => linePrefix('- '), task: () => linePrefix('- [ ] '), quote: () => linePrefix('> '),
  link: () => { const u = prompt('Endereço do link (https://…)'); if (u) wrap('[', `](${u})`, 'texto do link'); },
  table: () => { const ta = $('#text'); ta.setRangeText('\n| Coluna 1 | Coluna 2 |\n|---|---|\n|  |  |\n', ta.selectionStart, ta.selectionEnd, 'end'); ta.focus(); onType(); },
  now: () => { const iso = nowIso(); const ta = $('#text'); ta.setRangeText(`${fDate(iso)} ${fTime(iso)}`, ta.selectionStart, ta.selectionEnd, 'end'); ta.focus(); onType(); },
};
$('#toolbar').addEventListener('click', (e) => { const b = e.target.closest('button[data-act]'); if (b) ACTIONS[b.dataset.act](); });
$('#text').addEventListener('input', onType);
$('#text').addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); ACTIONS.bold(); }
  else if (mod && e.key.toLowerCase() === 'i') { e.preventDefault(); ACTIONS.italic(); }
  else if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); ACTIONS.link(); }
  else if (e.key === 'Enter' && !e.shiftKey && !mod) {
    // continua listas e tarefas
    const ta = e.target, v = ta.value, s = ta.selectionStart;
    const ls = v.lastIndexOf('\n', s - 1) + 1; const line = v.slice(ls, s);
    const m = line.match(/^(\s*)([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?(.*)$/);
    if (m && s === ta.selectionEnd) {
      e.preventDefault();
      if (!m[4]) { ta.setRangeText('', ls, s, 'end'); onType(); return; }
      let marker = m[2]; if (/^\d/.test(marker)) marker = (parseInt(marker, 10) + 1) + marker.slice(-1);
      ta.setRangeText(`\n${m[1]}${marker} ${m[3] ? '[ ] ' : ''}`, s, s, 'end'); onType();
    }
  }
});
$$('.seg button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

/* ---------- ações de nota ---------- */
function newFromTemplate(tpl) {
  const n = createNote(tpl);
  $('#search').value = ''; $('#showTrash').checked = false;
  refreshTplFilter(); openNote(n.id); setMode('edit');
  const ta = $('#text'); ta.focus(); const p = ta.value.indexOf('['); const cursor = p >= 0 ? p : ta.value.length;
  ta.setSelectionRange(cursor, p >= 0 ? ta.value.indexOf(']', p) + 1 : cursor);
  scheduleSync();
}
$('#btnQuick').addEventListener('click', () => newFromTemplate(state.templates.find((t) => t.id === 'rapida') || DEFAULT_TEMPLATES[0]));
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); $('#btnQuick').click(); } });

$('#btnNew').addEventListener('click', () => {
  const ul = $('#tplPick'); ul.innerHTML = '';
  state.templates.forEach((t) => {
    const li = document.createElement('li'); li.textContent = t.name;
    li.addEventListener('click', () => { $('#dlgTpl').close(); newFromTemplate(t); });
    ul.appendChild(li);
  });
  $('#dlgTpl').showModal();
});
$('#btnBack').addEventListener('click', () => { view('list'); });
$('#list').addEventListener('click', (e) => { const li = e.target.closest('li.item'); if (li) openNote(li.dataset.id); });

$('#btnDelete').addEventListener('click', () => {
  const n = byId(state.selId); if (!n) return;
  if (!confirm('Enviar esta nota para a lixeira? Ela pode ser restaurada.')) return;
  n.deleted = true; n.dirty = true; n.updated = nowIso(); persist();
  state.selId = null; $('#pane').hidden = true; $('#empty').hidden = false; view('list');
  renderList(); toast('Nota enviada para a lixeira'); scheduleSync();
});
$('#btnRestore').addEventListener('click', () => {
  const n = byId(state.selId); if (!n) return;
  n.deleted = false; n.dirty = true; n.updated = nowIso(); persist();
  $('#showTrash').checked = false; openNote(n.id); toast('Nota restaurada'); scheduleSync();
});
['search', 'dateFrom', 'dateTo', 'sortBy', 'tplFilter', 'showTrash'].forEach((id) => $('#' + id).addEventListener('input', renderList));

/* ---------- modelos: editar ---------- */
let tplSel = null;
function renderTplList() {
  const ul = $('#tplList'); ul.innerHTML = '';
  state.templates.forEach((t) => {
    const li = document.createElement('li'); li.textContent = t.name; if (t.id === tplSel) li.classList.add('sel');
    li.addEventListener('click', () => { tplSel = t.id; $('#tplName').value = t.name; $('#tplBody').value = t.body; renderTplList(); });
    ul.appendChild(li);
  });
}
$('#btnManageTpl').addEventListener('click', () => { $('#dlgTpl').close(); tplSel = null; $('#tplName').value = ''; $('#tplBody').value = ''; renderTplList(); $('#dlgTplEdit').showModal(); });
$('#tplNewBlank').addEventListener('click', () => { tplSel = null; $('#tplName').value = ''; $('#tplBody').value = '# Título — {{data}}\n\n'; renderTplList(); $('#tplName').focus(); });
$('#tplSave').addEventListener('click', () => {
  const name = $('#tplName').value.trim(); if (!name) return toast('Dê um nome ao modelo');
  const body = $('#tplBody').value;
  const cur = state.templates.find((t) => t.id === tplSel);
  if (cur) { cur.name = name; cur.body = body; } else { const t = { id: uid(), name, body }; state.templates.push(t); tplSel = t.id; }
  persist(); renderTplList(); refreshTplFilter(); toast('Modelo salvo');
});
$('#tplDel').addEventListener('click', () => {
  const cur = state.templates.find((t) => t.id === tplSel); if (!cur) return;
  if (!confirm(`Apagar o modelo “${cur.name}”? As notas já criadas não mudam.`)) return;
  state.templates = state.templates.filter((t) => t !== cur); tplSel = null;
  $('#tplName').value = ''; $('#tplBody').value = ''; persist(); renderTplList(); refreshTplFilter();
});

/* ---------- exportar ---------- */
$('#btnExport').addEventListener('click', () => $('#dlgExport').showModal());
function safeName(n) { return `${fileStamp(n.created)} - ${titleOf(n.body).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\\/:*?"<>|\u2013\u2014]/g, '-').replace(/\s+/g, ' ').slice(0, 70).trim()}`; }
function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
$('#dlgExport').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-exp]'); if (!b) return;
  const n = byId(state.selId); if (!n) return;
  const kind = b.dataset.exp; $('#dlgExport').close();
  try {
    if (kind === 'md') download(safeName(n) + '.md', new Blob([serialize(n)], { type: 'text/markdown;charset=utf-8' }));
    else if (kind === 'copy') { await navigator.clipboard.writeText(n.body); toast('Markdown copiado'); }
    else if (kind === 'pdf') exportPdf(n);
    else if (kind === 'docx') await exportDocx(n);
    else if (kind === 'gdoc') await exportGoogleDoc(n);
  } catch (err) { toast('Não deu certo: ' + err.message, 5000); }
});
function exportPdf(n) {
  $('#printArea').innerHTML = mdToHtml(n.body, false);
  const old = document.title; document.title = safeName(n);
  const restore = () => { document.title = old; $('#printArea').innerHTML = ''; window.removeEventListener('afterprint', restore); };
  window.addEventListener('afterprint', restore); window.print();
}
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('não carregou ' + src)); document.head.appendChild(s); }); }

async function exportDocx(n) {
  if (!window.docx) await loadScript('vendor/docx.iife.js');
  const blob = await buildDocx(n);
  download(safeName(n) + '.docx', blob);
}
async function buildDocx(n) {
  const D = window.docx;
  const FONT = 'Arial';
  let listInstance = 0;
  const bullet = (lvl) => ({ level: lvl, format: D.LevelFormat.BULLET, text: ['•', '◦', '▪', '•'][lvl % 4], alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 567 * (lvl + 1), hanging: 283 } } } });
  const dec = (lvl) => ({ level: lvl, format: D.LevelFormat.DECIMAL, text: `%${lvl + 1}.`, alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 567 * (lvl + 1), hanging: 340 } } } });
  const levels = [0, 1, 2, 3];

  function inline(tokens, st = {}) {
    const out = [];
    for (const t of tokens || []) {
      switch (t.type) {
        case 'strong': out.push(...inline(t.tokens, { ...st, bold: true })); break;
        case 'em': out.push(...inline(t.tokens, { ...st, italics: true })); break;
        case 'del': out.push(...inline(t.tokens, { ...st, strike: true })); break;
        case 'codespan': out.push(new D.TextRun({ text: t.text, font: 'Courier New', ...st })); break;
        case 'br': out.push(new D.TextRun({ break: 1 })); break;
        case 'link': out.push(new D.ExternalHyperlink({ link: t.href, children: inline(t.tokens, { ...st, style: 'Hyperlink' }) })); break;
        case 'image': out.push(new D.TextRun({ text: `[imagem: ${t.text || t.href}]`, italics: true, ...st })); break;
        case 'escape': case 'text':
          if (t.tokens && t.tokens.length) out.push(...inline(t.tokens, st));
          else out.push(new D.TextRun({ text: unent(t.text), ...st }));
          break;
        case 'html': out.push(new D.TextRun({ text: t.text.replace(/<[^>]+>/g, ''), ...st })); break;
        default: if (t.raw) out.push(new D.TextRun({ text: t.raw, ...st }));
      }
    }
    return out;
  }
  const unent = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const HEAD = [D.HeadingLevel.HEADING_1, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3, D.HeadingLevel.HEADING_4, D.HeadingLevel.HEADING_5, D.HeadingLevel.HEADING_6];

  function block(tokens, ctx = {}) {
    const out = [];
    for (const t of tokens) {
      switch (t.type) {
        case 'heading': out.push(new D.Paragraph({ heading: HEAD[t.depth - 1], children: inline(t.tokens), spacing: { before: 240, after: 120 } })); break;
        case 'paragraph': out.push(new D.Paragraph({ children: inline(t.tokens), spacing: { after: 120, line: 360 }, indent: ctx.quote ? { left: 1134 } : undefined, border: ctx.quote ? { left: { style: D.BorderStyle.SINGLE, size: 6, color: '888888', space: 8 } } : undefined })); break;
        case 'blockquote': out.push(...block(t.tokens, { ...ctx, quote: true })); break;
        case 'hr': out.push(new D.Paragraph({ border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: '999999', space: 1 } }, spacing: { after: 120 } })); break;
        case 'code': t.text.split('\n').forEach((l) => out.push(new D.Paragraph({ children: [new D.TextRun({ text: l || ' ', font: 'Courier New', size: 20 })], shading: { type: D.ShadingType.CLEAR, fill: 'F2F2F2' } }))); break;
        case 'list': out.push(...list(t, ctx.level || 0, ++listInstance)); break;
        case 'table': out.push(table(t)); out.push(new D.Paragraph({ spacing: { after: 120 } })); break;
        case 'space': break;
        case 'html': { const txt = t.text.replace(/<[^>]+>/g, '').trim(); if (txt) out.push(new D.Paragraph({ children: [new D.TextRun(txt)] })); break; }
        case 'text': out.push(new D.Paragraph({ children: inline(t.tokens || [{ type: 'text', text: t.text }]) })); break;
        default: break;
      }
    }
    return out;
  }
  function list(t, level, instance) {
    const out = [];
    for (const item of t.items) {
      const ref = t.ordered ? 'dec' : 'bul';
      const prefix = item.task ? [new D.TextRun({ text: item.checked ? '☑ ' : '☐ ' })] : [];
      let first = true;
      for (const sub of item.tokens) {
        if (sub.type === 'list') out.push(...list(sub, Math.min(level + 1, 3), ++listInstance));
        else if (sub.type === 'text' || sub.type === 'paragraph') {
          out.push(new D.Paragraph({ numbering: { reference: ref, level: Math.min(level, 3), instance }, children: [...(first ? prefix : []), ...inline(sub.tokens || [{ type: 'text', text: sub.text }])], spacing: { after: 60 } }));
          first = false;
        } else out.push(...block([sub], { level: level + 1 }));
      }
    }
    return out;
  }
  function table(t) {
    const border = { style: D.BorderStyle.SINGLE, size: 4, color: '666666' };
    const borders = { top: border, bottom: border, left: border, right: border };
    const cols = t.header.length;
    const rows = [t.header, ...t.rows].map((r, ri) => new D.TableRow({
      tableHeader: ri === 0,
      children: r.map((c, ci) => new D.TableCell({
        borders, width: { size: Math.floor(9000 / cols), type: D.WidthType.DXA },
        shading: ri === 0 ? { type: D.ShadingType.CLEAR, fill: 'E7E6E6' } : undefined,
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        children: [new D.Paragraph({ children: inline(c.tokens, ri === 0 ? { bold: true } : {}) })],
      })),
    }));
    return new D.Table({ width: { size: 9000, type: D.WidthType.DXA }, columnWidths: Array(cols).fill(Math.floor(9000 / cols)), rows });
  }

  const children = block(marked.lexer(n.body));
  const style = (id, size, bold) => ({ id, name: id.replace('Heading', 'Heading '), basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size, bold, color: '000000' } });
  const doc = new D.Document({
    creator: 'Caderno', title: titleOf(n.body),
    styles: {
      default: { document: { run: { font: FONT, size: 22 } } },
      paragraphStyles: [style('Heading1', 30, true), style('Heading2', 26, true), style('Heading3', 23, true), style('Heading4', 22, true)],
    },
    numbering: { config: [{ reference: 'bul', levels: levels.map(bullet) }, { reference: 'dec', levels: levels.map(dec) }] },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1701, left: 1701, bottom: 1134, right: 1134 } } },
      children: children.length ? children : [new D.Paragraph('')],
    }],
  });
  return D.Packer.toBlob(doc);
}

/* ---------- formato do arquivo no Drive ---------- */
function serialize(n) {
  return `---\nid: ${n.id}\ncriado: ${n.created}\natualizado: ${n.updated}\nmodelo: ${(n.tpl || '').replace(/\n/g, ' ')}\n---\n\n${n.body}`;
}
function parseFile(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: text };
  const meta = {}; m[1].split(/\r?\n/).forEach((l) => { const i = l.indexOf(':'); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  return { meta, body: m[2] };
}
const remoteName = (n) => `${fileStamp(n.created)} - ${titleOf(n.body).replace(/[\\/:*?"<>|]/g, '').slice(0, 70).trim()}.md`;

/* ---------- Google Drive ---------- */
const API = 'https://www.googleapis.com/drive/v3', UPL = 'https://www.googleapis.com/upload/drive/v3';
let token = null, tokenExp = 0, syncing = false, syncTimer;
// a autorização vale cerca de 1 h; fica guardada para não ser pedida a cada abertura
const TOKEN_KEY = 'caderno.token';
({ t: token = null, exp: tokenExp = 0 } = load(TOKEN_KEY, {}));
const hasToken = () => !!token && Date.now() < tokenExp - 60000;
function dropToken() { token = null; tokenExp = 0; localStorage.removeItem(TOKEN_KEY); }
// o iPhone/iPad costuma bloquear a janela do Google
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const askTap = () => setSyncState('Toque p/ sincronizar', 'warn');

function setSyncState(txt, cls = '') { const e = $('#syncState'); e.textContent = txt; e.className = 'sync ' + cls; }
function paintSyncState() {
  if (!state.settings.clientId || !state.settings.connected) return setSyncState('sem Drive');
  setSyncState(state.settings.lastSync ? `Drive ✓ ${fTime(state.settings.lastSync)}` : 'Drive conectado', 'ok');
}
async function loadGIS() {
  if (window.google && google.accounts && google.accounts.oauth2) return;
  await loadScript('https://accounts.google.com/gsi/client');
}
function saveToken(value, seconds) {
  token = value; tokenExp = Date.now() + (seconds || 3600) * 1000;
  try { localStorage.setItem(TOKEN_KEY, JSON.stringify({ t: token, exp: tokenExp })); } catch {}
}
// no iPhone não há janela: a própria tela vai ao Google e volta com a autorização
const OAUTH_KEY = 'caderno.oauthState';
const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
function redirectToGoogle() {
  persist();
  const st = uid(); localStorage.setItem(OAUTH_KEY, st);
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: state.settings.clientId.trim(), redirect_uri: redirectUri(), response_type: 'token',
    scope: 'https://www.googleapis.com/auth/drive.file', state: st,
  }));
  return new Promise(() => {}); // a página será recarregada na volta
}
function readRedirect() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.get('state') || !(p.get('access_token') || p.get('error'))) return;
  history.replaceState(null, '', location.pathname + location.search);
  const expected = localStorage.getItem(OAUTH_KEY); localStorage.removeItem(OAUTH_KEY);
  if (p.get('state') !== expected || p.get('error')) return toast('Google não autorizou: ' + (p.get('error') || 'resposta não reconhecida'), 6000);
  saveToken(p.get('access_token'), Number(p.get('expires_in')));
  state.settings.connected = true; persist();
}
async function getToken(interactive) {
  if (hasToken()) return token;
  if (isIOS) return redirectToGoogle();
  await loadGIS();
  return new Promise((res, rej) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: state.settings.clientId.trim(),
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: (r) => { if (r.error) return rej(new Error(r.error_description || r.error)); saveToken(r.access_token, r.expires_in); res(token); },
      error_callback: (e) => rej(new Error(e.type === 'popup_closed' ? 'janela fechada antes de autorizar' : (e.message || e.type || 'erro de autorização'))),
    });
    client.requestAccessToken({ prompt: interactive ? 'select_account' : '' });
  });
}
async function gfetch(url, opts = {}, interactive = false) {
  if (isIOS && !interactive && !hasToken()) throw new Error('sessão expirou; toque no topo para sincronizar');
  const t = await getToken(interactive);
  const r = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + t, ...(opts.headers || {}) } });
  if (r.status === 401) { dropToken(); throw new Error('sessão expirou; sincronize de novo'); }
  if (!r.ok) throw new Error(`Drive ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return r;
}
async function ensureFolder(interactive) {
  if (state.settings.folderId) {
    try { const r = await gfetch(`${API}/files/${state.settings.folderId}?fields=id,trashed`, {}, interactive); const j = await r.json(); if (!j.trashed) return state.settings.folderId; } catch (e) { if (!/404/.test(e.message)) throw e; }
  }
  const q = encodeURIComponent("name='Caderno' and mimeType='application/vnd.google-apps.folder' and trashed=false");
  const r = await gfetch(`${API}/files?q=${q}&fields=files(id)`, {}, interactive); const j = await r.json();
  if (j.files && j.files[0]) state.settings.folderId = j.files[0].id;
  else {
    const c = await gfetch(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Caderno', mimeType: 'application/vnd.google-apps.folder' }) });
    state.settings.folderId = (await c.json()).id;
  }
  persist(); return state.settings.folderId;
}
function multipart(meta, content, mime) {
  const b = 'cad' + Math.random().toString(36).slice(2);
  return { type: `multipart/related; boundary=${b}`, body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${mime}; charset=UTF-8\r\n\r\n${content}\r\n--${b}--` };
}
async function listRemote() {
  const out = []; let page = '';
  do {
    const q = encodeURIComponent(`'${state.settings.folderId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`);
    const r = await gfetch(`${API}/files?q=${q}&pageSize=200&fields=nextPageToken,files(id,name,modifiedTime)${page ? '&pageToken=' + page : ''}`);
    const j = await r.json(); out.push(...(j.files || [])); page = j.nextPageToken || '';
  } while (page);
  return out.filter((f) => /\.md$/i.test(f.name));
}
async function pushNote(n) {
  const meta = { name: remoteName(n) };
  if (!n.driveId) meta.parents = [state.settings.folderId];
  const mp = multipart(meta, serialize(n), 'text/markdown');
  const url = n.driveId ? `${UPL}/files/${n.driveId}?uploadType=multipart&fields=id,modifiedTime` : `${UPL}/files?uploadType=multipart&fields=id,modifiedTime`;
  const r = await gfetch(url, { method: n.driveId ? 'PATCH' : 'POST', headers: { 'Content-Type': mp.type }, body: mp.body });
  const j = await r.json(); n.driveId = j.id; n.remoteMod = j.modifiedTime; n.dirty = false;
}
async function pullNote(fileId) { const r = await gfetch(`${API}/files/${fileId}?alt=media`); return parseFile(await r.text()); }

async function syncNow(interactive = false) {
  if (syncing || !state.settings.clientId) return;
  if (!interactive && isIOS && !hasToken()) return askTap();
  syncing = true; setSyncState('sincronizando…');
  try {
    await ensureFolder(interactive);
    const remote = await listRemote(); const rmap = new Map(remote.map((f) => [f.id, f]));
    let pulled = 0, pushed = 0;
    // 1) o que mudou ou apareceu no Drive
    for (const f of remote) {
      const local = state.notes.find((n) => n.driveId === f.id);
      if (!local) {
        const { meta, body } = await pullNote(f.id);
        const twin = meta.id && state.notes.find((n) => n.id === meta.id);
        if (twin) { twin.driveId = f.id; twin.remoteMod = f.modifiedTime; continue; }
        const iso = nowIso();
        state.notes.push({ id: meta.id || uid(), body, tpl: meta.modelo || '', created: meta.criado || f.modifiedTime || iso, updated: meta.atualizado || f.modifiedTime || iso, driveId: f.id, remoteMod: f.modifiedTime, dirty: false, deleted: false });
        pulled++;
      } else if (f.modifiedTime !== local.remoteMod) {
        const { meta, body } = await pullNote(f.id);
        if (body === local.body) { local.remoteMod = f.modifiedTime; continue; }
        if (local.dirty) { // conflito: preserva as duas versões
          const iso = nowIso();
          state.notes.push({ id: uid(), body: body + '\n\n<!-- cópia vinda do Drive em conflito -->', tpl: meta.modelo || local.tpl, created: local.created, updated: iso, driveId: null, remoteMod: '', dirty: true, deleted: false });
          toast('Conflito numa nota: guardei as duas versões', 5000);
        } else { local.body = body; local.updated = meta.atualizado || f.modifiedTime; local.tpl = meta.modelo || local.tpl; pulled++; }
        local.remoteMod = f.modifiedTime;
      }
    }
    // 2) o que sumiu do Drive
    for (const n of state.notes) {
      if (n.driveId && !rmap.has(n.driveId)) { if (n.dirty) n.driveId = null; else { n.deleted = true; n.driveId = null; n.dirty = false; } }
    }
    // 3) o que mudou aqui
    for (const n of state.notes) {
      if (n.deleted) {
        if (n.driveId) { await gfetch(`${API}/files/${n.driveId}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); n.driveId = null; }
        n.dirty = false; continue;
      }
      if (n.dirty || !n.driveId) { await pushNote(n); pushed++; }
    }
    state.settings.connected = true; state.settings.lastSync = nowIso(); persist();
    renderList(); if (state.selId && byId(state.selId)) { const keep = $('#text').value; const n = byId(state.selId); if (keep !== n.body) $('#text').value = n.body; renderMeta(); }
    paintSyncState(); $('#syncMsg').textContent = `Última sincronização: ${fDate(state.settings.lastSync)} ${fTime(state.settings.lastSync)} · ${pulled} recebida(s), ${pushed} enviada(s).`;
  } catch (e) {
    setSyncState('Drive: erro', 'err'); $('#syncMsg').textContent = 'Erro: ' + e.message; if (interactive) toast('Erro no Drive: ' + e.message, 6000);
  } finally { syncing = false; }
}
function scheduleSync() { if (!state.settings.connected || !navigator.onLine) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(false), 4000); }

async function exportGoogleDoc(n) {
  if (!state.settings.connected) throw new Error('conecte o Drive em Configurações');
  await ensureFolder(true);
  const css = 'body{font-family:Arial;font-size:11pt} table{border-collapse:collapse} td,th{border:1px solid #666;padding:4px}';
  const html = `<html><head><meta charset="utf-8"><style>${css}</style></head><body>${mdToHtml(n.body, false)}</body></html>`;
  const mp = multipart({ name: titleOf(n.body), mimeType: 'application/vnd.google-apps.document', parents: [state.settings.folderId] }, html, 'text/html');
  const r = await gfetch(`${UPL}/files?uploadType=multipart&fields=id,webViewLink`, { method: 'POST', headers: { 'Content-Type': mp.type }, body: mp.body });
  const j = await r.json(); toast('Google Doc criado na pasta Caderno');
  if (j.webViewLink) window.open(j.webViewLink, '_blank', 'noopener');
}

/* toque no indicador do topo: autoriza (se preciso) e sincroniza */
$('#syncState').addEventListener('click', async () => {
  if (!state.settings.connected) return $('#btnSettings').click();
  try { await getToken(false); await syncNow(false); } catch (e) { setSyncState('Drive: erro', 'err'); toast('Erro no Drive: ' + e.message, 6000); }
});

/* configurações */
$('#btnSettings').addEventListener('click', () => { $('#clientId').value = state.settings.clientId; paintSyncState(); $('#dlgSettings').showModal(); });
$('#btnConnect').addEventListener('click', async () => {
  const id = $('#clientId').value.trim(); if (!id) return ($('#syncMsg').textContent = 'Cole o ID do cliente OAuth primeiro (veja o README).');
  state.settings.clientId = id; persist();
  try { await getToken(true); state.settings.connected = true; persist(); await syncNow(true); } catch (e) { $('#syncMsg').textContent = 'Erro: ' + e.message; setSyncState('Drive: erro', 'err'); }
});
$('#btnSyncNow').addEventListener('click', () => syncNow(true));
$('#btnDisconnect').addEventListener('click', () => {
  if (token && window.google) try { google.accounts.oauth2.revoke(token); } catch {}
  dropToken(); Object.assign(state.settings, { connected: false, folderId: '', lastSync: '' }); state.notes.forEach((n) => { n.driveId = null; n.remoteMod = ''; n.dirty = true; });
  persist(); paintSyncState(); renderList(); $('#syncMsg').textContent = 'Desconectado. As notas continuam neste aparelho; os arquivos no Drive não foram apagados.';
});
$('#btnBackup').addEventListener('click', () => download(`caderno-copia-${ymd(nowIso())}.json`, new Blob([JSON.stringify({ notes: state.notes, templates: state.templates }, null, 1)], { type: 'application/json' })));
$('#fileRestore').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text()); let add = 0;
    for (const n of j.notes || []) { if (!byId(n.id)) { state.notes.push({ ...n, driveId: null, remoteMod: '', dirty: true }); add++; } }
    if (Array.isArray(j.templates) && j.templates.length && confirm('Substituir também os modelos pelos da cópia?')) state.templates = j.templates;
    persist(); refreshTplFilter(); renderList(); toast(`${add} nota(s) restaurada(s)`);
  } catch { toast('Arquivo de cópia inválido'); }
  e.target.value = '';
});
window.addEventListener('online', scheduleSync);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(); });

/* ---------- início ---------- */
if (window.matchMedia('(min-width: 821px)').matches) $('#filtersBox').open = true;
refreshTplFilter(); readRedirect(); renderList(); paintSyncState(); setMode('edit');
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
// carrega o script do Google antes, para a janela abrir já no clique
if (!isIOS && state.settings.connected && navigator.onLine) loadGIS().catch(() => {});
if (state.settings.connected && navigator.onLine) setTimeout(() => syncNow(false), 1500);
