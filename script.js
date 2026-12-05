/* ==========================================================
   CalcPro – Smart Calculator
   No eval(): expressions are tokenized and parsed by a small
   recursive-descent parser that respects BODMAS.
   ========================================================== */

// ENGINE START
const OPS = '+-×÷';
const MAX_DIGITS = 15;
const ERR_DIV0 = 'Cannot divide by zero';
const ERR_INVALID = 'Invalid expression';
const ERR_LARGE = 'Number too large';

/** Split an expression string into number / operator / percent tokens. */
function tokenize(src) {
  const tokens = [];
  const numRe = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/;
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const ch = src[i];
    const m = numRe.exec(rest);
    if (m) {
      tokens.push({ type: 'num', value: parseFloat(m[0]) });
      i += m[0].length;
    } else if (OPS.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
    } else if (ch === '%') {
      tokens.push({ type: 'pct' });
      i++;
    } else {
      throw new Error(ERR_INVALID);
    }
  }
  return tokens;
}

/**
 * Evaluate an expression string.
 * Grammar:  expr  := term (('+'|'-') term)*
 *           term  := unary (('×'|'÷') unary)*
 *           unary := '-' unary | number '%'*
 * "a + b%" means a + (a × b/100); elsewhere b% means b/100.
 */
function evaluate(src) {
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (t, set) => t && t.type === 'op' && set.includes(t.value);

  function parseUnary() {
    const t = peek();
    if (isOp(t, '-')) { pos++; const u = parseUnary(); return { v: -u.v, pct: u.pct }; }
    if (!t || t.type !== 'num') throw new Error(ERR_INVALID);
    pos++;
    let v = t.value, pct = false;
    while (peek() && peek().type === 'pct') { pos++; v /= 100; pct = true; }
    return { v, pct };
  }

  function parseTerm() {
    let left = parseUnary();
    while (isOp(peek(), '×÷')) {
      const op = tokens[pos++].value;
      const right = parseUnary();
      if (op === '÷' && right.v === 0) throw new Error(ERR_DIV0);
      left = { v: op === '×' ? left.v * right.v : left.v / right.v, pct: false };
    }
    return left;
  }

  function parseExpr() {
    let left = parseTerm().v;
    while (isOp(peek(), '+-')) {
      const op = tokens[pos++].value;
      const right = parseTerm();
      const amount = right.pct ? left * right.v : right.v;
      left = op === '+' ? left + amount : left - amount;
    }
    return left;
  }

  if (!tokens.length) throw new Error(ERR_INVALID);
  const result = parseExpr();
  if (pos !== tokens.length) throw new Error(ERR_INVALID);
  if (!isFinite(result)) throw new Error(ERR_LARGE);
  // 15 significant digits removes floating-point noise (0.1 + 0.2 → 0.3)
  return Number(result.toPrecision(15));
}

/** Format a number for display (thousands separators, exponent for extremes). */
function formatNumber(n) {
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e15 || abs < 1e-9) {
    return n.toExponential(8).replace(/\.?0+e/, 'e');
  }
  return n.toLocaleString('en-US', { maximumFractionDigits: 12 });
}

/** Add commas to a number string that is still being typed ("1234.5" → "1,234.5"). */
function formatTyping(str) {
  const neg = str.startsWith('-');
  const [int, dec] = str.replace('-', '').split('.');
  const withCommas = (int || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + withCommas + (dec !== undefined ? '.' + dec : '');
}
// ENGINE END

/* ---------- State ---------- */
const state = {
  expr: '',        // raw expression, e.g. "12+3×-4"
  label: '',       // expression line shown after "="
  done: false,     // true right after "=" (expr holds the result)
  error: '',       // current error message
  history: []
};

const $ = (id) => document.getElementById(id);
let els = {};

const STORAGE = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } }
};

/* ---------- Rendering ---------- */
/** Put thin spaces around binary operators for readability. */
const prettyExpr = (e) => e.replace(/(?<=[\d%])([+\-×÷])/g, ' $1 ').replace(/-/g, '−');

function currentResultText() {
  const { expr } = state;
  if (!expr || expr === '-') return '0';
  if (/^-?[\d.]*$/.test(expr)) return formatTyping(expr);       // plain number being typed
  if (state.done) return formatNumber(Number(expr));
  try {
    const clean = expr.replace(/[+\-×÷]+$/, '');                // live preview ignores trailing operator
    return formatNumber(evaluate(clean));
  } catch {
    const last = expr.match(/-?[\d.]+%?$/);                      // fall back to the number being typed
    return last ? formatTyping(last[0].replace('%', '')) + (last[0].endsWith('%') ? '%' : '') : '0';
  }
}

function render() {
  const hasError = Boolean(state.error);
  els.result.textContent = hasError ? state.error : currentResultText();
  els.result.classList.toggle('is-error', hasError);
  els.expression.textContent = state.done || hasError ? state.label : prettyExpr(state.expr);
  fitResult();
}

/** Shrink the result font until it fits on one line. */
function fitResult() {
  const r = els.result;
  r.style.fontSize = '';
  let size = parseFloat(getComputedStyle(r).fontSize);
  while (r.scrollWidth > r.clientWidth && size > 16) {
    size -= 2;
    r.style.fontSize = size + 'px';
  }
}

/* ---------- Input handling ---------- */
function resetAll() { Object.assign(state, { expr: '', label: '', done: false, error: '' }); }

const currentSegment = () => state.expr.match(/[\d.]*$/)[0];

function inputDigit(d) {
  if (state.done) resetAll();
  const { expr } = state;
  if (expr.endsWith('%')) return;
  const seg = currentSegment();
  if (seg.replace('.', '').length >= MAX_DIGITS) return;
  if (d === '00') {
    if (seg === '0') return;
    state.expr += seg === '' ? '0' : '00';
  } else if (seg === '0') {
    state.expr = expr.slice(0, -1) + d;              // avoid leading zeros ("05")
  } else {
    state.expr += d;
  }
}

function inputDecimal() {
  if (state.done) resetAll();
  if (state.expr.endsWith('%')) return;
  const seg = currentSegment();
  if (seg.includes('.')) return;                      // one decimal point per number
  state.expr += seg === '' ? '0.' : '.';
}

function inputOperator(op) {
  state.done = false;
  const { expr } = state;
  if (expr === '') { if (op === '-') state.expr = '-'; return; }
  if (expr === '-') return;
  if (/[+\-×÷]$/.test(expr)) {
    if (op === '-' && /[×÷]$/.test(expr)) state.expr += '-';          // allow 5×-3
    else state.expr = expr.replace(/[+\-×÷]+$/, '') + op;               // replace operator
    return;
  }
  state.expr += op;
}

function inputPercent() {
  state.done = false;
  if (/\d$/.test(state.expr)) state.expr += '%';
}

function toggleSign() {
  if (!state.expr) return;
  state.done = false;
  const m = state.expr.match(/(^|[+\-×÷])(-?)(\d*\.?\d+|\d+\.)(%*)$/);
  if (!m) return;
  const start = m.index + m[1].length;
  const negative = m[2] === '-';
  state.expr = state.expr.slice(0, start) + (negative ? '' : '-') + state.expr.slice(start + m[2].length);
}

function deleteLast() {
  if (state.error || (state.done && /e/.test(state.expr))) { resetAll(); return; }
  state.done = false;
  state.expr = state.expr.slice(0, -1);
}

function calculate() {
  const clean = state.expr.replace(/[+\-×÷]+$/, '');
  if (!clean || /^-?[\d.]*$/.test(clean)) return;      // nothing to calculate
  try {
    const result = evaluate(clean);
    addHistory(clean, result);
    state.label = prettyExpr(clean) + ' =';
    state.expr = String(result);
    state.done = true;
    state.error = '';
  } catch (err) {
    state.error = err.message === ERR_DIV0 || err.message === ERR_LARGE ? err.message : ERR_INVALID;
    state.label = prettyExpr(clean);
    state.done = false;
    state.expr = '';
  }
}

/** Single entry point for buttons and keyboard. */
function press(key) {
  if (state.error && key !== 'AC' && key !== 'DEL') resetAll();
  if (/^\d$/.test(key) || key === '00') inputDigit(key);
  else if (key === '.') inputDecimal();
  else if (OPS.includes(key)) inputOperator(key);
  else if (key === '%') inputPercent();
  else if (key === '±') toggleSign();
  else if (key === 'DEL') deleteLast();
  else if (key === 'AC') resetAll();
  else if (key === '=') calculate();
  render();
}

/* ---------- History ---------- */
function addHistory(expr, result) {
  state.history.unshift({ expr: prettyExpr(expr), result: String(result) });
  state.history = state.history.slice(0, 30);
  saveHistory();
  renderHistory();
}

function saveHistory() { STORAGE.set('calcpro-history', JSON.stringify(state.history)); }

function loadHistory() {
  try {
    const data = JSON.parse(STORAGE.get('calcpro-history', '[]'));
    state.history = Array.isArray(data)
      ? data.filter((h) => h && typeof h.expr === 'string' && typeof h.result === 'string').slice(0, 30)
      : [];
  } catch { state.history = []; }
}

function renderHistory() {
  const list = els.historyList;
  list.textContent = '';
  if (!state.history.length) {
    const empty = document.createElement('li');
    empty.className = 'history__empty';
    empty.textContent = 'No calculations yet. Results you calculate appear here.';
    list.append(empty);
    return;
  }
  state.history.forEach((item) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'history__item';
    btn.title = 'Use this result';
    btn.innerHTML = '<span class="history__expr"></span><span class="history__res"></span>';
    btn.firstChild.textContent = item.expr + ' =';
    btn.lastChild.textContent = formatNumber(Number(item.result));
    btn.addEventListener('click', () => {
      Object.assign(state, { expr: item.result, label: item.expr + ' =', done: true, error: '' });
      render();
      setDrawer(false);
    });
    li.append(btn);
    list.append(li);
  });
}

function setDrawer(open) {
  els.history.classList.toggle('is-open', open);
  els.historyToggle.setAttribute('aria-expanded', String(open));
  els.historyToggle.setAttribute('aria-label', open ? 'Hide history' : 'Show history');
}

/* ---------- Theme ---------- */
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  els.themeToggle.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  STORAGE.set('calcpro-theme', theme);
}

/* ---------- Copy & toast ---------- */
let toastTimer;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 1800);
}

async function copyResult() {
  if (state.error) { showToast('Nothing to copy'); return; }
  let text;
  if (state.done) text = state.expr;
  else {
    try { text = String(evaluate(state.expr.replace(/[+\-×÷]+$/, '') || '0')); } catch { text = ''; }
  }
  if (!text) { showToast('Nothing to copy'); return; }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');       // fallback for older browsers / file://
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta);
    ta.select();
    try { document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove();
  }
  showToast('Copied ' + text);
}

/* ---------- Visual feedback ---------- */
function flashKey(key, x, y) {
  const btn = els.keypad.querySelector(`[data-key="${CSS.escape(key)}"]`);
  if (!btn) return;
  btn.classList.add('is-pressed');
  setTimeout(() => btn.classList.remove('is-pressed'), 120);
  const rect = btn.getBoundingClientRect();
  const ripple = document.createElement('span');
  ripple.className = 'ripple';
  ripple.style.left = (x ?? rect.left + rect.width / 2) - rect.left + 'px';
  ripple.style.top = (y ?? rect.top + rect.height / 2) - rect.top + 'px';
  btn.append(ripple);
  ripple.addEventListener('animationend', () => ripple.remove());
}

/* ---------- Keyboard ---------- */
const KEY_MAP = { '*': '×', 'x': '×', 'X': '×', '/': '÷', 'Enter': '=', '=': '=', 'Backspace': 'DEL', 'Escape': 'AC', 'Delete': 'AC', ',': '.' };

function onKeydown(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  let key = KEY_MAP[e.key] ?? e.key;
  const valid = /^\d$/.test(key) || ['.', '+', '-', '×', '÷', '%', '=', 'DEL', 'AC'].includes(key);
  if (!valid) return;
  // Let Enter/Space activate a focused non-keypad control normally
  if (e.key === 'Enter' && document.activeElement && document.activeElement.closest('.toolbar, .copy-btn, .history')) return;
  e.preventDefault();
  press(key);
  flashKey(key);
}

/* ---------- Init ---------- */
function init() {
  els = {
    expression: $('expression'), result: $('result'), keypad: $('keypad'),
    history: $('history'), historyList: $('historyList'), historyToggle: $('historyToggle'),
    themeToggle: $('themeToggle'), copyBtn: $('copyBtn'), clearHistory: $('clearHistory'), toast: $('toast')
  };

  els.keypad.addEventListener('click', (e) => {
    const btn = e.target.closest('.key');
    if (!btn) return;
    press(btn.dataset.key);
    flashKey(btn.dataset.key, e.clientX || undefined, e.clientY || undefined);
  });

  els.copyBtn.addEventListener('click', copyResult);
  els.themeToggle.addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });
  els.historyToggle.addEventListener('click', () => setDrawer(!els.history.classList.contains('is-open')));
  els.clearHistory.addEventListener('click', () => {
    state.history = [];
    saveHistory();
    renderHistory();
    showToast('History cleared');
  });

  document.addEventListener('keydown', onKeydown);
  window.addEventListener('resize', fitResult);

  const savedTheme = STORAGE.get('calcpro-theme', 'dark');
  applyTheme(savedTheme === 'light' ? 'light' : 'dark');
  loadHistory();
  renderHistory();
  render();
}

document.addEventListener('DOMContentLoaded', init);
