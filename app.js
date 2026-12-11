'use strict';

/* ============================================================
 * PythonKit Web
 * 纯静态：文件/编辑器/主题/AI 在 localStorage；Python 运行时按需从 CDN 加载。
 * ============================================================ */

const DEFAULT_FILE = 'hello.py';
const DEFAULT_CODE = `# PythonKit Web
# 直接改代码，点「运行」执行；AI 页可以让助手生成/解释/修复。

def main():
    print("你好，PythonKit Web!")
    for i in range(1, 4):
        print("Python", i)

if __name__ == "__main__":
    main()
`;

const FILES_KEY = 'pythonkit-web.files.v1';
const CURRENT_KEY = 'pythonkit-web.current.v1';
const THEME_KEY = 'pythonkit-web.theme.v1';
const AI_CONFIG_KEY = 'pythonkit-web.aiConfig.v1';
const AI_HISTORY_KEY = 'pythonkit-web.aiHistory.v1';
const FONT_KEY = 'pythonkit-web.fontScale.v1';
const AI_SYSTEM_PROMPT = '你是 PythonKit Web 的 Python 编程助手。请用中文回答，紧扣用户问题，不要空泛寒暄。需要给代码时使用 ```python 代码块，代码要完整可运行，并尽量简短说明关键点。';
const AI_ACTIONS = {
  generate: '生成',
  explain: '解释',
  comment: '注释',
  review: '审查',
  fix: '修复'
};
const AI_MAX_MESSAGES = 20;
const CDN_BASES = [
  // unpkg 实测国内最快（约 3MB/s），且带 CORS 头
  'https://unpkg.com/pyodide@0.28.0/',
  'https://fastly.jsdelivr.net/pyodide/v0.28.0/full/',
  // 同源目录（如果部署了 pyodide/ 就作为本地兜底）
  new URL('pyodide/', location.href).href,
  // npmmirror 的 files CDN 不带 CORS 头，跨域 import 会被浏览器拒绝，只能最后兜底
  'https://cdn.npmmirror.com/packages/pyodide/0.28.0/files/'
];

const $ = function (id) { return document.getElementById(id); };
const ui = {
  tabCode: $('tabBtnCode'),
  tabOutput: $('tabBtnOutput'),
  tabTools: $('tabBtnTools'),
  tabAi: $('tabBtnAi'),
  panelCode: $('panelCode'),
  panelOutput: $('panelOutput'),
  panelTools: $('panelTools'),
  panelAi: $('panelAi'),
  settingsBtn: $('settingsBtn'),
  topRuntimeStatus: $('topRuntimeStatus'),
  topRuntimeText: $('topRuntimeText'),
  currentFileName: $('currentFileName'),
  fileMenuBtn: $('fileMenuBtn'),
  newFileBtn: $('newFileBtn'),
  importFileInput: $('importFileInput'),
  lineNumbers: $('lineNumbers'),
  editorShell: $('editorShell'),
  codeHighlight: $('codeHighlight'),
  codeHighlightCode: $('codeHighlightCode'),
  codeEditor: $('codeEditor'),
  cursorPos: $('cursorPos'),
  saveStatus: $('saveStatus'),
  runBtn: $('runBtn'),
  checkBtn: $('checkBtn'),
  clearCodeBtn: $('clearCodeBtn'),
  clearOutputBtn: $('clearOutputBtn'),
  output: $('output'),
  terminalEmpty: $('terminalEmpty'),
  taskState: $('taskState'),
  toolPython: $('toolPython'),
  toolRuntime: $('toolRuntime'),
  toolVersion: $('toolVersion'),
  toolFileCount: $('toolFileCount'),
  toolResetBtn: $('toolResetBtn'),
  toolClearDataBtn: $('toolClearDataBtn'),
  toolExportAllBtn: $('toolExportAllBtn'),
  runtimeBadge: $('runtimeBadge'),
  stdinBar: $('stdinBar'),
  stdinInput: $('stdinInput'),
  stdinSendBtn: $('stdinSendBtn'),
  stdinEofBtn: $('stdinEofBtn'),
  aiActions: $('aiActions'),
  aiSourceName: $('aiSourceName'),
  aiConfigBadge: $('aiConfigBadge'),
  aiMoreBtn: $('aiMoreBtn'),
  aiMoreLayer: $('aiMoreLayer'),
  aiMoreMenu: $('aiMoreMenu'),
  aiMessages: $('aiMessages'),
  aiOutputEmpty: $('aiOutputEmpty'),
  aiState: $('aiState'),
  aiInput: $('aiInput'),
  aiExecBtn: $('aiExecBtn'),
  aiSendBtn: $('aiSendBtn'),
  aiStopBtn: $('aiStopBtn'),
  aiNewChatBtn: $('aiNewChatBtn'),
  aiImportBtn: $('aiImportBtn'),
  aiClearHistoryBtn: $('aiClearHistoryBtn'),
  aiHistoryInput: $('aiHistoryInput'),
  fileModal: $('fileModal'),
  fileList: $('fileList'),
  newFileName: $('newFileName'),
  createFileBtn: $('createFileBtn'),
  modalImportBtn: $('modalImportBtn'),
  modalExportBtn: $('modalExportBtn'),
  modalExportAllBtn: $('modalExportAllBtn'),
  settingsModal: $('settingsModal'),
  themeOptions: document.querySelectorAll('[data-theme-choice]'),
  fontSizeRange: $('fontSizeRange'),
  fontSizeValue: $('fontSizeValue'),
  baseUrlInput: $('baseUrlInput'),
  modelInput: $('modelInput'),
  apiKeyInput: $('apiKeyInput'),
  saveSettingsBtn: $('saveSettingsBtn'),
  toast: $('toast')
};


const state = {
  files: {},
  current: '',
  dirty: false,
  saveTimer: 0,
  tab: 'code',
  themePref: 'system',
  systemDark: false,
  fontScale: 100,
  stdinQueue: [],
  stdinEof: false,
  checking: false,
  aiMenuOpen: false,
  editorTouched: false,
  lastSelection: { start: 0, end: 0 },
  composing: false,
  relayoutFrame: 0,
  pyodide: null,
  pyodidePromise: null,
  pyodideBase: '',
  pyGen: 0,
  running: false,
  runToken: 0,
  aiConfig: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: '' },
  aiMessages: [],
  aiAction: 'generate',
  aiRunning: false,
  aiAbort: null,
  aiSeq: 0,
  aiRenderFrame: 0,
  aiCodeBlocks: {},
  toastTimer: 0
};

/* ============================== 工具函数 ============================== */

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseJSON(raw, fallback) {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    const value = JSON.parse(raw);
    return value == null ? fallback : value;
  } catch (err) {
    return fallback;
  }
}

function readStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw;
  } catch (err) {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    showToast('本地存储不可用或已满', 'error');
    return false;
  }
}

function removeStorage(key) {
  try { localStorage.removeItem(key); } catch (err) {}
}

function showToast(message, kind) {
  if (!ui.toast) return;
  ui.toast.textContent = String(message);
  ui.toast.className = 'toast is-visible' + (kind ? ' is-' + kind : '');
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(function () {
    state.toastTimer = 0;
    ui.toast.classList.remove('is-visible');
  }, 2200);
}

async function copyText(text) {
  const value = String(text == null ? '' : text);
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (err) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (err) {
    return false;
  }
}

function setSaveStatus(text, dirty) {
  ui.saveStatus.textContent = text;
  ui.saveStatus.style.color = dirty ? 'var(--yellow-ink)' : '';
}

/* ============================== 文件存储 ============================== */

function normalizeFileName(raw) {
  let name = String(raw == null ? '' : raw).trim();
  if (!name) return '';
  name = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').slice(0, 80);
  if (!/\.py$/i.test(name)) name += '.py';
  if (!name || name === '.py') return '';
  return name;
}

function loadFilesFromStorage() {
  const stored = parseJSON(readStorage(FILES_KEY, ''), null);
  const files = {};
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    Object.keys(stored).forEach(function (key) {
      const name = normalizeFileName(key);
      if (name && typeof stored[key] === 'string') files[name] = stored[key];
    });
  }
  if (!Object.keys(files).length) files[DEFAULT_FILE] = DEFAULT_CODE;
  state.files = files;
  const savedCurrent = readStorage(CURRENT_KEY, '');
  state.current = files[savedCurrent] != null
    ? savedCurrent
    : (files[DEFAULT_FILE] != null ? DEFAULT_FILE : Object.keys(files)[0]);
}

function persistFiles() {
  writeStorage(FILES_KEY, JSON.stringify(state.files));
  writeStorage(CURRENT_KEY, state.current || '');
}

function saveCurrentFile(silent) {
  if (!state.current || !ui.codeEditor) return true;
  state.files[state.current] = ui.codeEditor.value;
  const ok = persistFiles();
  state.dirty = false;
  if (!silent) setSaveStatus('已保存', false);
  return ok;
}

function scheduleSave() {
  state.dirty = true;
  setSaveStatus('编辑中…', true);
  if (state.saveTimer) clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(function () {
    state.saveTimer = 0;
    saveCurrentFile(false);
  }, 320);
}

function loadFileIntoEditor(name, skipSave) {
  if (skipSave !== true) saveCurrentFile(true);
  if (!state.files[name]) return false;
  state.current = name;
  if (state.saveTimer) {
    clearTimeout(state.saveTimer);
    state.saveTimer = 0;
  }
  ui.codeEditor.value = state.files[name];
  ui.codeEditor.scrollTop = 0;
  ui.codeEditor.scrollLeft = 0;
  ui.codeEditor.selectionStart = 0;
  ui.codeEditor.selectionEnd = 0;
  state.editorTouched = false;
  state.lastSelection = { start: 0, end: 0 };
  state.dirty = false;
  updateFileLabels();
  renderHighlight();
  updateCursorStatus();
  setSaveStatus('已保存', false);
  persistFiles();
  // 程序化设置 value/selection 可能触发 select 事件，别把它当成用户操作；
  // 下一拍若编辑器没有真正获得焦点，就恢复“未触碰”，让 AI 插入默认追加到文件末尾。
  setTimeout(function () {
    if (document.activeElement !== ui.codeEditor) {
      state.editorTouched = false;
      state.lastSelection = { start: 0, end: 0 };
    }
  }, 0);
  return true;
}

function updateFileLabels() {
  ui.currentFileName.textContent = state.current || '未命名.py';
  ui.aiSourceName.textContent = state.current || '（无文件）';
  document.title = (state.current ? state.current + ' · ' : '') + 'PythonKit Web';
  updateTools();
}

const FILE_ICON = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14 3v5h5M9 13h6M9 17h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function renderFileList() {
  if (!ui.fileList) return;
  const names = Object.keys(state.files).sort(function (a, b) {
    if (a === state.current) return -1;
    if (b === state.current) return 1;
    return a.localeCompare(b);
  });
  ui.fileList.innerHTML = names.map(function (name) {
    const current = name === state.current;
    const size = new TextEncoder().encode(state.files[name] || '').length;
    return '<li class="file-row' + (current ? ' is-current' : '') + '">'
      + '<button class="file-open" type="button" data-file-open="' + escapeHtml(name) + '">'
      + '<span class="file-icon">' + FILE_ICON + '</span>'
      + '<span class="file-meta"><span class="file-name">' + escapeHtml(name) + '</span><span class="file-size">' + size + ' B</span></span>'
      + (current ? '<span class="file-tag">当前</span>' : '')
      + '</button>'
      + '<button class="file-edit" type="button" data-file-rename="' + escapeHtml(name) + '" aria-label="重命名">✎</button>'
      + '<button class="file-del" type="button" data-file-delete="' + escapeHtml(name) + '" aria-label="删除">🗑</button>'
      + '</li>';
  }).join('');
}

function createFile(name) {
  const normalized = normalizeFileName(name);
  if (!normalized) {
    showToast('请输入有效的文件名（.py）', 'error');
    return false;
  }
  if (state.files[normalized] != null) {
    showToast('文件已存在：' + normalized, 'error');
    return false;
  }
  saveCurrentFile(true);
  state.files[normalized] = '# ' + normalized + '\n\n';
  state.current = normalized;
  persistFiles();
  loadFileIntoEditor(normalized, true);
  renderFileList();
  updateFileLabels();
  closeModal('fileModal');
  showToast('已新建 ' + normalized, 'success');
  focusEditorAtEnd();
  return true;
}

function switchFile(name) {
  if (!state.files[name]) return;
  if (name === state.current) {
    closeModal('fileModal');
    return;
  }
  saveCurrentFile(true);
  loadFileIntoEditor(name, true);
  renderFileList();
  closeModal('fileModal');
  showToast('已打开 ' + name);
}

function renameFile(name) {
  if (!state.files[name]) return;
  saveCurrentFile(true);
  const next = window.prompt('重命名为（.py）：', name);
  if (next == null) return;
  const normalized = normalizeFileName(next);
  if (!normalized) { showToast('文件名无效', 'error'); return; }
  if (normalized === name) return;
  if (state.files[normalized] != null) { showToast('文件已存在：' + normalized, 'error'); return; }
  const content = state.files[name];
  delete state.files[name];
  state.files[normalized] = content;
  if (state.current === name) state.current = normalized;
  persistFiles();
  updateFileLabels();
  renderFileList();
  showToast('已重命名', 'success');
}

function deleteFile(name) {
  if (!state.files[name]) return;
  const names = Object.keys(state.files);
  if (names.length <= 1) {
    showToast('至少保留一个文件', 'error');
    return;
  }
  if (!window.confirm('删除 ' + name + '？此操作不可撤销。')) return;
  delete state.files[name];
  if (state.current === name) {
    state.current = Object.keys(state.files)[0] || DEFAULT_FILE;
    persistFiles();
    loadFileIntoEditor(state.current, true);
  } else {
    persistFiles();
  }
  renderFileList();
  updateFileLabels();
  showToast('已删除 ' + name, 'success');
}

function exportCurrentFile() {
  saveCurrentFile(true);
  const name = state.current || DEFAULT_FILE;
  const blob = new Blob([ui.codeEditor.value], { type: 'text/x-python;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  showToast('已导出 ' + name, 'success');
}

function importFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function () {
    const base = normalizeFileName(file.name || 'imported.py');
    if (!base) { showToast('文件名无效', 'error'); return; }
    let name = base;
    if (state.files[name] != null) {
      if (!window.confirm('已存在 ' + name + '，覆盖？')) return;
    }
    saveCurrentFile(true);
    state.files[name] = String(reader.result || '');
    state.current = name;
    persistFiles();
    loadFileIntoEditor(name, true);
    renderFileList();
    updateFileLabels();
    closeModal('fileModal');
    showToast('已导入 ' + name, 'success');
  };
  reader.onerror = function () { showToast('读取文件失败', 'error'); };
  reader.readAsText(file);
  if (ui.importFileInput) ui.importFileInput.value = '';
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
}

// 无依赖的 ZIP（store，不压缩）：导出全部文件用。
let CRC_TABLE = null;
function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function zipStore(entries) {
  const encoder = new TextEncoder();
  const locals = [];
  const centrals = [];
  let offset = 0;

  entries.forEach(function (entry) {
    const nameBytes = encoder.encode(entry.name);
    const data = encoder.encode(entry.content || '');
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0x0800, true); // UTF-8 文件名
    dv.setUint16(8, 0, true);      // store
    dv.setUint16(10, 0, true);
    dv.setUint16(12, 0, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, data.length, true);
    dv.setUint32(22, data.length, true);
    dv.setUint16(26, nameBytes.length, true);
    dv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    locals.push(local, data);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);
    offset += local.length + data.length;
  });

  let centralSize = 0;
  centrals.forEach(function (part) { centralSize += part.length; });
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);
  return new Blob(locals.concat(centrals, [end]), { type: 'application/zip' });
}

function exportAllFiles() {
  saveCurrentFile(true);
  const entries = Object.keys(state.files).sort().map(function (name) {
    return { name: name, content: state.files[name] || '' };
  });
  if (!entries.length) {
    showToast('没有可导出的文件', 'error');
    return;
  }
  downloadBlob(zipStore(entries), 'pythonkit-files.zip');
  showToast('已导出 ' + entries.length + ' 个文件', 'success');
}

/* ============================== 编辑器高亮 / 行号 ============================== */

const IDENT_START_RE = /[A-Za-z_\p{L}]/u;
const IDENT_PART_RE = /[A-Za-z0-9_\p{L}\p{N}]/u;
const NUMBER_RE = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*)(?:\.[\d_]*)?(?:[eE][+-]?[\d_]+)?[jJ]?|\.\d[\d_]*(?:[eE][+-]?[\d_]+)?[jJ]?)/;
const PYTHON_KEYWORDS = new Set((
  'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case'
).split(' '));
const PAIR_OPEN = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
const PAIR_CLOSE = { ')': '(', ']': '[', '}': '{', '"': '"', "'": "'" };
const PAIR_CONTEXT_CHARS = '([{,;=:+-*/&|!?';

function highlightLine(line, lineState) {
  const parts = [];
  let plain = '';
  let i = 0;

  function flushPlain() {
    if (!plain) return;
    parts.push(escapeHtml(plain));
    plain = '';
  }

  function pushToken(kind, value) {
    if (!value) return;
    flushPlain();
    parts.push('<span class="tok-' + kind + '">' + escapeHtml(value) + '</span>');
  }

  while (i < line.length) {
    if (lineState.triple) {
      const triple = lineState.triple.quote;
      const close = line.indexOf(triple, i);
      if (close === -1) {
        pushToken(lineState.triple.kind, line.slice(i));
        i = line.length;
        break;
      }
      pushToken(lineState.triple.kind, line.slice(i, close + triple.length));
      lineState.triple = null;
      i = close + triple.length;
      continue;
    }

    const ch = line.charAt(i);
    const next = line.charAt(i + 1);

    if (ch === '#') {
      pushToken('comment', line.slice(i));
      i = line.length;
      continue;
    }

    const stringMatch = /^(?:[rRbBuUfF]{1,2})?("""|'''|"|')/.exec(line.slice(i));
    if (stringMatch) {
      const quote = stringMatch[1];
      const prefix = stringMatch[0].slice(0, stringMatch[0].length - quote.length);
      const kind = /f/i.test(prefix) ? 'fstring' : 'string';
      const quoteStart = i + prefix.length;
      if (quote.length === 3) {
        const close = line.indexOf(quote, quoteStart + 3);
        if (close === -1) {
          pushToken(kind, line.slice(i));
          lineState.triple = { quote: quote, kind: kind };
          i = line.length;
        } else {
          pushToken(kind, line.slice(i, close + 3));
          i = close + 3;
        }
      } else {
        let j = quoteStart + 1;
        while (j < line.length) {
          const c = line.charAt(j);
          if (c === '\\') { j += 2; continue; }
          if (c === quote) { j += 1; break; }
          j += 1;
        }
        pushToken(kind, line.slice(i, j));
        i = j;
      }
      continue;
    }

    if (ch === '@' && IDENT_START_RE.test(next)) {
      const decorator = /^@[A-Za-z_\p{L}][A-Za-z0-9_.\p{L}\p{N}]*/u.exec(line.slice(i));
      if (decorator) {
        pushToken('annotation', decorator[0]);
        i += decorator[0].length;
        continue;
      }
    }

    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(next))) {
      const numberMatch = NUMBER_RE.exec(line.slice(i));
      if (numberMatch) {
        pushToken('number', numberMatch[0]);
        i += numberMatch[0].length;
        continue;
      }
    }

    if (IDENT_START_RE.test(ch)) {
      let j = i + 1;
      while (j < line.length && IDENT_PART_RE.test(line.charAt(j))) j += 1;
      const word = line.slice(i, j);
      if (PYTHON_KEYWORDS.has(word)) pushToken('keyword', word);
      else plain += word;
      i = j;
      continue;
    }

    plain += ch;
    i += 1;
    if (plain.length > 4096) flushPlain();
  }

  flushPlain();
  return parts.join('');
}

function highlightPython(source) {
  const lines = String(source == null ? '' : source).split('\n');
  const lineState = { triple: null };
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const html = highlightLine(lines[i], lineState);
    // 用 HTML 实体补一个零宽空格，保证空逻辑行也有真实行盒。
    // 不要用 CSS 的零宽空格转义：部分单文件内联工具会把它折成控制字符。
    out.push('<span class="ln">' + (html || '&#8203;') + '</span>');
  }
  return out.join('\n');
}

function syncEditorScroll() {
  if (!ui.codeEditor) return;
  const top = ui.codeEditor.scrollTop;
  const left = ui.codeEditor.scrollLeft;
  if (ui.lineNumbers) ui.lineNumbers.scrollTop = top;
  if (ui.codeHighlight) {
    ui.codeHighlight.scrollTop = top;
    ui.codeHighlight.scrollLeft = left;
  }
}

function countVisualLines(span) {
  let rects;
  try { rects = span.getClientRects(); } catch (err) { return 1; }
  if (!rects || !rects.length) return 1;
  const tops = {};
  let hasTops = false;
  for (let i = 0; i < rects.length; i += 1) {
    const rect = rects[i];
    if (rect && typeof rect.top === 'number') {
      hasTops = true;
      tops[Math.round(rect.top)] = true;
    }
  }
  if (hasTops) {
    const count = Object.keys(tops).length;
    return count > 0 ? count : 1;
  }
  return Math.max(1, rects.length);
}

function measureEditorLines() {
  if (!ui.codeHighlightCode || state.tab !== 'code' || !ui.panelCode.classList.contains('is-active')) return;
  const lineSpans = ui.codeHighlightCode.querySelectorAll('span.ln');
  if (!lineSpans.length) {
    ui.lineNumbers.textContent = '1';
    syncEditorScroll();
    return;
  }
  const rows = [];
  for (let i = 0; i < lineSpans.length; i += 1) {
    const visualLines = countVisualLines(lineSpans[i]);
    rows.push('<span class="ln-num">' + (i + 1) + '</span>');
    for (let j = 1; j < visualLines; j += 1) rows.push('<span class="ln-dot">&middot;</span>');
  }
  ui.lineNumbers.innerHTML = rows.join('\n');
  syncEditorScroll();
}

function refreshHighlightLayout() {
  if (!ui.codeHighlightCode) return;
  const oldFiller = ui.codeHighlightCode.querySelector('.hl-fill');
  if (oldFiller && oldFiller.parentNode) oldFiller.parentNode.removeChild(oldFiller);
  try {
    const missing = ui.codeEditor.scrollHeight - ui.codeHighlight.scrollHeight;
    if (missing > 0) {
      const filler = document.createElement('span');
      filler.className = 'hl-fill';
      filler.setAttribute('aria-hidden', 'true');
      filler.style.height = missing + 'px';
      ui.codeHighlightCode.appendChild(filler);
    }
  } catch (err) {}
  measureEditorLines();
}

function renderHighlight() {
  if (!ui.codeHighlightCode) return;
  ui.codeHighlightCode.innerHTML = highlightPython(ui.codeEditor.value);
  refreshHighlightLayout();
}

function scheduleEditorRelayout() {
  if (state.relayoutFrame) return;
  const raf = window.requestAnimationFrame
    ? window.requestAnimationFrame.bind(window)
    : function (cb) { return setTimeout(cb, 16); };
  state.relayoutFrame = raf(function () {
    state.relayoutFrame = 0;
    refreshHighlightLayout();
  });
}

function updateCursorStatus() {
  const editor = ui.codeEditor;
  const pos = editor.selectionStart || 0;
  const before = editor.value.slice(0, pos);
  const line = before.split('\n').length;
  const lastBreak = before.lastIndexOf('\n');
  const col = pos - lastBreak;
  ui.cursorPos.textContent = '行 ' + line + '，列 ' + col;
}

function rememberSelection() {
  state.lastSelection = {
    start: ui.codeEditor.selectionStart || 0,
    end: ui.codeEditor.selectionEnd || 0
  };
  state.editorTouched = true;
}

function afterEditorMutation(options) {
  const opts = options || {};
  rememberSelection();
  scheduleSave();
  renderHighlight();
  updateCursorStatus();
  if (opts.focus !== false) {
    try { ui.codeEditor.focus({ preventScroll: true }); } catch (err) { ui.codeEditor.focus(); }
  }
}

function setEditorValue(value, options) {
  const opts = options || {};
  ui.codeEditor.value = String(value == null ? '' : value);
  ui.codeEditor.scrollTop = 0;
  ui.codeEditor.scrollLeft = 0;
  ui.codeEditor.selectionStart = 0;
  ui.codeEditor.selectionEnd = 0;
  state.lastSelection = { start: 0, end: 0 };
  state.editorTouched = false;
  renderHighlight();
  updateCursorStatus();
  setTimeout(function () {
    if (document.activeElement !== ui.codeEditor) {
      state.editorTouched = false;
      state.lastSelection = { start: 0, end: 0 };
    }
  }, 0);
  if (opts.focus) {
    try { ui.codeEditor.focus({ preventScroll: true }); } catch (err) { ui.codeEditor.focus(); }
  }
}

function focusEditorAtEnd() {
  try { ui.codeEditor.focus({ preventScroll: true }); } catch (err) { ui.codeEditor.focus(); }
  const end = ui.codeEditor.value.length;
  ui.codeEditor.selectionStart = end;
  ui.codeEditor.selectionEnd = end;
  rememberSelection();
  updateCursorStatus();
  syncEditorScroll();
}

function canAutoPairAt(value, position) {
  if (position <= 0) return true;
  const previous = value.charAt(position - 1);
  if (previous === '\n' || previous === '\r' || previous === ' ' || previous === '\t') return true;
  return PAIR_CONTEXT_CHARS.indexOf(previous) !== -1;
}

function insertTextAtCursor(text) {
  const editor = ui.codeEditor;
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  editor.value = editor.value.slice(0, start) + text + editor.value.slice(end);
  const caret = start + text.length;
  editor.selectionStart = caret;
  editor.selectionEnd = caret;
  afterEditorMutation();
}

function wrapSelectionWithPair(open, close) {
  const editor = ui.codeEditor;
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  const selected = editor.value.slice(start, end);
  editor.value = editor.value.slice(0, start) + open + selected + close + editor.value.slice(end);
  editor.selectionStart = start + open.length;
  editor.selectionEnd = start + open.length + selected.length;
  afterEditorMutation();
}

function insertPair(open, close) {
  const editor = ui.codeEditor;
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  editor.value = editor.value.slice(0, start) + open + close + editor.value.slice(end);
  editor.selectionStart = start + open.length;
  editor.selectionEnd = start + open.length;
  afterEditorMutation();
}

// 返回 true 表示已处理。keydown 和 beforeinput 共用。
function handlePairSymbol(symbol) {
  const editor = ui.codeEditor;
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  const value = editor.value;
  const open = PAIR_OPEN[symbol];

  if (start !== end && open) {
    wrapSelectionWithPair(symbol, open);
    return true;
  }
  if ((symbol === '"' || symbol === "'") && value.charAt(start) === symbol) {
    editor.selectionStart = start + 1;
    editor.selectionEnd = start + 1;
    return true;
  }
  if (open && canAutoPairAt(value, start)) {
    insertPair(symbol, open);
    return true;
  }
  if (PAIR_CLOSE[symbol] && start === end && value.charAt(start) === symbol) {
    editor.selectionStart = start + 1;
    editor.selectionEnd = start + 1;
    return true;
  }
  return false;
}

function handlePairBackspace(event) {
  if (event.key !== 'Backspace' || event.ctrlKey || event.metaKey || event.altKey) return false;
  const editor = ui.codeEditor;
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  if (start !== end || start <= 0) return false;
  const value = editor.value;
  const open = value.charAt(start - 1);
  const close = value.charAt(start);
  if (PAIR_OPEN[open] && PAIR_OPEN[open] === close) {
    event.preventDefault();
    editor.value = value.slice(0, start - 1) + value.slice(start + 1);
    editor.selectionStart = start - 1;
    editor.selectionEnd = start - 1;
    afterEditorMutation();
    return true;
  }
  return false;
}

function handleTab(event) {
  if (event.key !== 'Tab') return false;
  event.preventDefault();
  const editor = ui.codeEditor;
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  const value = editor.value;

  if (event.shiftKey) {
    // 选区多行整体反缩进；光标处则删掉左侧最多 4 个空格。
    if (start === end) {
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const leading = value.slice(lineStart, start).match(/^ +/);
      if (leading) {
        const remove = Math.min(4, leading[0].length);
        const from = start - remove;
        editor.value = value.slice(0, from) + value.slice(start);
        editor.selectionStart = from;
        editor.selectionEnd = from;
        afterEditorMutation();
      }
      return true;
    }
    const before = value.slice(0, start);
    const lineStart = before.lastIndexOf('\n') + 1;
    const after = value.slice(end);
    const nextBreak = after.indexOf('\n');
    const lineEnd = nextBreak === -1 ? value.length : end + nextBreak;
    const block = value.slice(lineStart, lineEnd);
    const lines = block.split('\n');
    let removedFirst = 0;
    const out = lines.map(function (line) {
      const match = line.match(/^ {1,4}/);
      if (!match) return line;
      if (!removedFirst) removedFirst = match[0].length;
      return line.slice(match[0].length);
    });
    editor.value = value.slice(0, lineStart) + out.join('\n') + value.slice(lineEnd);
    editor.selectionStart = Math.max(lineStart, start - removedFirst);
    editor.selectionEnd = Math.max(editor.selectionStart, end - (block.length - out.join('\n').length));
    afterEditorMutation();
    return true;
  }

  if (start !== end) {
    const before = value.slice(0, start);
    const lineStart = before.lastIndexOf('\n') + 1;
    const after = value.slice(end);
    const nextBreak = after.indexOf('\n');
    const lineEnd = nextBreak === -1 ? value.length : end + nextBreak;
    const block = value.slice(lineStart, lineEnd);
    const lines = block.split('\n');
    const indented = lines.map(function (line) { return '    ' + line; }).join('\n');
    editor.value = value.slice(0, lineStart) + indented + value.slice(lineEnd);
    editor.selectionStart = start + 4;
    editor.selectionEnd = end + 4 * lines.length;
    afterEditorMutation();
  } else {
    editor.value = value.slice(0, start) + '    ' + value.slice(end);
    editor.selectionStart = start + 4;
    editor.selectionEnd = start + 4;
    afterEditorMutation();
  }
  return true;
}

function handleEditorKeydown(event) {
  if (state.composing || event.isComposing || event.keyCode === 229) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  if (handleTab(event)) return;
  if (handlePairBackspace(event)) return;

  if (event.key && event.key.length === 1 && (PAIR_OPEN[event.key] || PAIR_CLOSE[event.key])) {
    const handled = handlePairSymbol(event.key);
    if (handled) {
      event.preventDefault();
      return;
    }
  }
  if (event.key === 'Enter') rememberSelection();
}

function handleEditorBeforeInput(event) {
  if (state.composing || event.isComposing) return;
  if (event.inputType !== 'insertText' || !event.data || event.data.length !== 1) return;
  const symbol = event.data;
  if (!PAIR_OPEN[symbol] && !PAIR_CLOSE[symbol]) return;
  // 软键盘的 beforeinput 如果不 cancelable，就交给默认输入，不强求配对。
  if (!event.cancelable) return;
  const handled = handlePairSymbol(symbol);
  if (handled) event.preventDefault();
}

/* ============================== 运行：Pyodide ============================== */

function setRuntimeStatus(text) {
  const value = String(text || '未加载');
  if (ui.toolRuntime) ui.toolRuntime.textContent = value;
  if (!ui.topRuntimeStatus) return;
  ui.topRuntimeStatus.classList.remove('is-ready', 'is-busy', 'is-error');
  if (value.indexOf('加载') === 0 || value === '检查中…') ui.topRuntimeStatus.classList.add('is-busy');
  else if (value === '就绪') ui.topRuntimeStatus.classList.add('is-ready');
  else if (value === '运行失败') ui.topRuntimeStatus.classList.add('is-error');
}

function setTaskState(text, mode) {
  if (!ui.taskState) return;
  ui.taskState.textContent = text || '';
  ui.taskState.className = 'task-state' + (mode ? ' is-' + mode : '');
}

function appendTerminal(text, kind) {
  const value = String(text == null ? '' : text);
  if (!value) return;
  if (ui.terminalEmpty && ui.terminalEmpty.parentNode) ui.terminalEmpty.parentNode.removeChild(ui.terminalEmpty);
  const span = document.createElement('span');
  span.className = 'term-line' + (kind ? ' term-' + kind : '');
  span.textContent = value;
  ui.output.appendChild(span);
  ui.output.scrollTop = ui.output.scrollHeight;
}

// Pyodide 的 batched 回调按行给出内容，但不带行尾换行；这里补回来。
// 如果一段文本自带换行就不重复补，兼容多行 batch。
function appendTerminalBatch(text, kind) {
  const value = String(text == null ? '' : text);
  if (!value) return;
  appendTerminal(value, kind);
  if (!value.endsWith('\n')) appendTerminal('\n', kind);
}

function clearOutput() {
  ui.output.textContent = '';
  ui.terminalEmpty = null;
  if (state.pyodide) setRuntimeStatus('就绪');
}

function setRunUi(running) {
  state.running = !!running;
  ui.runBtn.disabled = state.running || state.checking;
  ui.checkBtn.disabled = state.running || state.checking;
  ui.clearCodeBtn.disabled = state.running;
  ui.runBtn.textContent = state.running ? '运行中…' : '▶ 运行';
}

function setCheckUi(checking) {
  state.checking = !!checking;
  ui.runBtn.disabled = state.running || state.checking;
  ui.checkBtn.disabled = state.running || state.checking;
  ui.checkBtn.textContent = state.checking ? '检查中…' : '检查';
}

function setStdinRun(running) {
  state.stdinEof = false;
  if (!ui.stdinBar) return;
  ui.stdinInput.disabled = false;
  ui.stdinSendBtn.disabled = false;
  ui.stdinEofBtn.disabled = !running;
}

function sendStdinLine() {
  if (!ui.stdinInput || state.stdinEof) return;
  const text = String(ui.stdinInput.value || '');
  if (!text) return;
  if (state.stdinQueue.length >= 20) {
    showToast('输入队列已满（最多 20 条）', 'error');
    return;
  }
  state.stdinQueue.push(text);
  appendTerminal('> ' + text + '\n', 'stdin');
  ui.stdinInput.value = '';
  try { ui.stdinInput.focus({ preventScroll: true }); }
  catch (err) { ui.stdinInput.focus(); }
  try { ui.stdinInput.setSelectionRange(0, 0); } catch (err) {}
}

function sendStdinEof() {
  if (!state.running || state.stdinEof) return;
  state.stdinEof = true;
  ui.stdinInput.value = '';
  ui.stdinInput.disabled = true;
  ui.stdinSendBtn.disabled = true;
  ui.stdinEofBtn.disabled = true;
  appendTerminal('> [EOF]\n', 'stdin');
  appendTerminal('EOF 已送到下一次 input()；若程序已结束，输入会失效。\n', 'muted');
}

function loadScript(url, timeoutMs) {
  return new Promise(function (resolve, reject) {
    const script = document.createElement('script');
    script.src = url;
    script.async = true;
    script.dataset.pyodide = '1';
    let done = false;
    const timer = setTimeout(function () {
      if (done) return;
      done = true;
      script.remove();
      reject(new Error('加载超时'));
    }, timeoutMs || 30000);
    script.onload = function () {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    script.onerror = function () {
      if (done) return;
      done = true;
      clearTimeout(timer);
      script.remove();
      reject(new Error('脚本加载失败'));
    };
    document.head.appendChild(script);
  });
}

async function installInputBridge(pyodide) {
  pyodide.globals.set('__pykit_prompt', function (message) {
    const promptText = String(message == null ? '' : message);
    if (state.stdinEof) {
      if (promptText) appendTerminal(promptText + '\n', 'stdin');
      return null;
    }
    if (state.stdinQueue.length) {
      const value = state.stdinQueue.shift();
      appendTerminal((promptText ? promptText : '') + '> ' + value + '\n', 'stdin');
      return String(value);
    }
    const value = window.prompt(promptText);
    if (value === null) return null;
    appendTerminal((promptText ? promptText : '') + '> ' + String(value) + '\n', 'stdin');
    return String(value);
  });
  await pyodide.runPythonAsync(
    'import builtins\n'
    + 'def __pykit_input(prompt=""):\n'
    + '    value = __pykit_prompt(str(prompt))\n'
    + '    if value is None:\n'
    + '        raise EOFError("EOF")\n'
    + '    return value\n'
    + 'builtins.input = __pykit_input\n'
  );
}

async function ensurePyodide(gen) {
  if (state.pyodide) return state.pyodide;
  if (state.pyodidePromise) return state.pyodidePromise;

  state.pyodidePromise = (async function () {
    let lastError = null;
    appendTerminal('正在加载 Python 运行时（约 12MB）…\n', 'muted');
    for (let i = 0; i < CDN_BASES.length; i += 1) {
      if (gen !== state.pyGen) throw new Error('运行时已重置');
      const base = CDN_BASES[i];
      setRuntimeStatus('加载中 ' + (i + 1) + '/' + CDN_BASES.length);
      appendTerminal('CDN ' + (i + 1) + '/' + CDN_BASES.length + '：' + base + '\n', 'muted');
      try {
        await loadScript(base + 'pyodide.js', 30000);
        if (gen !== state.pyGen) throw new Error('运行时已重置');
        if (typeof window.loadPyodide !== 'function') throw new Error('loadPyodide 不可用');
        const pyodide = await window.loadPyodide({ indexURL: base });
        if (gen !== state.pyGen) {
          try { pyodide.destroy && pyodide.destroy(); } catch (err) {}
          throw new Error('运行时已重置');
        }
        await installInputBridge(pyodide);
        state.pyodide = pyodide;
        state.pyodideBase = base;
        appendTerminal('运行时加载完成。\n', 'ok');
        setRuntimeStatus('就绪');
        return pyodide;
      } catch (err) {
        lastError = err;
        appendTerminal('这个 CDN 加载失败：' + (err && err.message ? err.message : String(err)) + '\n', 'bad');
        document.querySelectorAll('script[data-pyodide]').forEach(function (node) { node.remove(); });
        if (gen !== state.pyGen) throw err;
      }
    }
    throw new Error('Python 运行时加载失败，请检查网络后重试。' + (lastError && lastError.message ? '（' + lastError.message + '）' : ''));
  })();

  const pending = state.pyodidePromise;
  try {
    return await pending;
  } catch (err) {
    if (state.pyodidePromise === pending) state.pyodidePromise = null;
    throw err;
  }
}

function formatPyError(err) {
  if (!err) return '未知错误';
  if (err.message) return String(err.message);
  return String(err);
}

async function runPython() {
  if (state.running || state.checking) return;
  saveCurrentFile(false);
  if (state.saveTimer) { clearTimeout(state.saveTimer); state.saveTimer = 0; }
  setTab('output');
  state.runToken += 1;
  const token = state.runToken;
  const gen = state.pyGen;
  setRunUi(true);
  setTaskState('运行中', 'running');
  setStdinRun(true);
  ui.output.textContent = '';
  ui.terminalEmpty = null;
  appendTerminal('$ python3 ' + (state.current || 'code.py') + '\n', 'cmd');
  setRuntimeStatus('加载中…');
  let pyodide = null;
  let runFailed = false;
  try {
    pyodide = await ensurePyodide(gen);
    if (token !== state.runToken) return;
    const started = performance.now();
    pyodide.setStdout({
      batched: function (text) {
        if (token !== state.runToken) return;
        appendTerminalBatch(text);
      }
    });
    pyodide.setStderr({
      batched: function (text) {
        if (token !== state.runToken) return;
        appendTerminalBatch(text, 'bad');
      }
    });
    await pyodide.runPythonAsync(ui.codeEditor.value);
    if (token !== state.runToken) return;
    const elapsed = Math.max(0, Math.round(performance.now() - started));
    if (ui.output.textContent && !ui.output.textContent.endsWith('\n')) appendTerminal('\n');
    appendTerminal('\n[完成 · 耗时 ' + elapsed + ' ms]\n', 'ok');
    setRuntimeStatus('就绪');
    setTaskState('完成', 'done');
  } catch (err) {
    if (token !== state.runToken) return;
    runFailed = true;
    const message = formatPyError(err);
    if (message) appendTerminal(message + '\n', 'bad');
    if (!ui.output.textContent.endsWith('\n')) appendTerminal('\n');
    appendTerminal('\n[失败 · 错误]\n', 'bad');
    setRuntimeStatus('运行失败');
    setTaskState('失败', 'failed');
  } finally {
    if (token === state.runToken) {
      setRunUi(false);
      setStdinRun(false);
      if (state.pyodide) setRuntimeStatus('就绪');
      else setRuntimeStatus('未加载');
      updateTools();
    }
  }
}

async function checkSyntax() {
  if (state.running || state.checking) return;
  saveCurrentFile(false);
  if (state.saveTimer) { clearTimeout(state.saveTimer); state.saveTimer = 0; }
  const gen = state.pyGen;
  setCheckUi(true);
  setRuntimeStatus('检查中…');
  try {
    const pyodide = await ensurePyodide(gen);
    if (gen !== state.pyGen) return;
    await pyodide.runPythonAsync('compile(' + JSON.stringify(ui.codeEditor.value) + ', "<editor>", "exec")');
    setRuntimeStatus('就绪');
    showToast('语法 OK', 'success');
  } catch (err) {
    setRuntimeStatus(state.pyodide ? '就绪' : '未加载');
    const message = formatPyError(err).split('\n').slice(-3).join(' ').slice(0, 240);
    showToast('语法错误：' + message, 'error');
  } finally {
    setCheckUi(false);
    updateTools();
  }
}

function resetRuntime() {
  const wasRunning = state.running;
  if (wasRunning && !window.confirm('Python 可能仍在执行阻塞代码，重置不一定能立刻中断。仍要重置吗？')) return;
  state.runToken += 1;
  state.pyGen += 1;
  state.pyodide = null;
  state.pyodidePromise = null;
  state.pyodideBase = '';
  state.checking = false;
  document.querySelectorAll('script[data-pyodide]').forEach(function (node) { node.remove(); });
  setRunUi(false);
  setCheckUi(false);
  setStdinRun(false);
  setTaskState('');
  setRuntimeStatus('未加载');
  clearOutput();
  appendTerminal('运行时已重置，下次运行会重新加载。\n', 'muted');
  showToast('运行时已重置', 'success');
  updateTools();
}

/* ============================== Markdown ============================== */

function renderInline(text) {
  let safe = escapeHtml(text);
  const codes = [];
  safe = safe.replace(/`([^`]+)`/g, function (_, code) {
    codes.push(code);
    return '\u0000' + (codes.length - 1) + '\u0000';
  });
  safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  safe = safe.replace(/\u0000(\d+)\u0000/g, function (_, index) {
    return '<code>' + codes[Number(index)] + '</code>';
  });
  return safe;
}

function renderMarkdown(source, blocks, streaming) {
  const lines = String(source == null ? '' : source).replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let paragraph = [];
  let listType = '';
  let listItems = [];
  let i = 0;

  function flushParagraph() {
    if (!paragraph.length) return;
    out.push('<p>' + paragraph.map(renderInline).join('<br>') + '</p>');
    paragraph = [];
  }

  function flushList() {
    if (!listItems.length) return;
    out.push('<' + listType + '>' + listItems.map(function (item) { return '<li>' + renderInline(item) + '</li>'; }).join('') + '</' + listType + '>');
    listItems = [];
    listType = '';
  }

  function flushAll() {
    flushParagraph();
    flushList();
  }

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      flushAll();
      const match = /^\s*```([A-Za-z0-9_+.-]*)/.exec(line);
      const lang = match ? match[1] : '';
      const codeLines = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const code = codeLines.join('\n');
      const index = blocks.length;
      blocks.push({ lang: lang || 'code', code: code });
      const disabled = streaming ? ' disabled' : '';
      out.push('<div class="md-code-block" data-code-block="' + index + '">'
        + '<div class="md-code-head"><span class="md-code-lang">' + escapeHtml(lang || 'python') + '</span>'
        + '<div class="md-code-actions">'
        + '<button class="md-copy-btn" type="button" data-code-copy="' + index + '"' + disabled + '>复制</button>'
        + '<button class="md-copy-btn" type="button" data-code-insert="' + index + '"' + disabled + '>插入到编辑器</button>'
        + '<button class="md-copy-btn" type="button" data-code-overwrite="' + index + '"' + disabled + '>覆盖文件</button>'
        + '</div></div>'
        + '<pre class="md-code"><code>' + escapeHtml(code) + '</code></pre></div>');
      continue;
    }

    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      flushAll();
      const level = heading[1].length === 1 ? 3 : 4;
      out.push('<h' + level + '>' + renderInline(heading[2]) + '</h' + level + '>');
      i += 1;
      continue;
    }

    const unordered = /^\s*[-*+]\s+(.+)$/.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (unordered || ordered) {
      flushParagraph();
      const type = unordered ? 'ul' : 'ol';
      if (listType && listType !== type) flushList();
      listType = type;
      listItems.push((unordered || ordered)[1]);
      i += 1;
      continue;
    }

    if (!line.trim()) {
      flushAll();
      i += 1;
      continue;
    }

    flushList();
    paragraph.push(line);
    i += 1;
  }

  flushAll();
  return out.join('');
}

/* ============================== AI ============================== */

function loadAiConfig() {
  const stored = parseJSON(readStorage(AI_CONFIG_KEY, ''), {});
  const baseUrl = stored && typeof stored.baseUrl === 'string' && stored.baseUrl.trim()
    ? stored.baseUrl.trim()
    : 'https://api.deepseek.com/v1';
  const model = stored && typeof stored.model === 'string' && stored.model.trim()
    ? stored.model.trim()
    : 'deepseek-chat';
  const apiKey = stored && typeof stored.apiKey === 'string' ? stored.apiKey : '';
  state.aiConfig = { baseUrl: baseUrl, model: model, apiKey: apiKey };
}

function persistAiConfig() {
  writeStorage(AI_CONFIG_KEY, JSON.stringify(state.aiConfig));
}

function loadAiHistory() {
  const stored = parseJSON(readStorage(AI_HISTORY_KEY, ''), []);
  if (!Array.isArray(stored)) {
    state.aiMessages = [];
    return;
  }
  state.aiMessages = stored
    .filter(function (m) { return m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'; })
    .slice(-AI_MAX_MESSAGES)
    .map(function (m) {
      return {
        id: String(m.id || ('h-' + (++state.aiSeq))),
        role: m.role,
        content: m.content,
        prompt: typeof m.prompt === 'string' ? m.prompt : '',
        action: m.action || '',
        stopped: !!m.stopped,
        error: !!m.error
      };
    });
  state.aiSeq = Math.max(state.aiSeq, state.aiMessages.length + 1);
  // 本地历史只保留最近 20 条，读到旧数据时顺手裁剪落盘。
  if (stored.length > AI_MAX_MESSAGES) persistAiHistory();
}

function persistAiHistory() {
  const data = state.aiMessages.slice(-AI_MAX_MESSAGES).map(function (m) {
    return {
      id: m.id,
      role: m.role,
      content: m.content,
      prompt: m.prompt || '',
      action: m.action || '',
      stopped: !!m.stopped,
      error: !!m.error
    };
  });
  writeStorage(AI_HISTORY_KEY, JSON.stringify(data));
}

function aiActionLabel(action) {
  return AI_ACTIONS[action] || '生成';
}

function updateAiActionChips() {
  const chips = ui.aiActions.querySelectorAll('[data-ai-action]');
  Array.prototype.forEach.call(chips, function (chip) {
    const active = chip.dataset.aiAction === state.aiAction;
    chip.classList.toggle('is-active', active);
    chip.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function updateAiSource() {
  ui.aiSourceName.textContent = state.current || '（无文件）';
  updateAiConfigBadge();
}

function chatIsNearBottom() {
  const el = ui.aiMessages;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 56;
}

function scrollChatToBottom() {
  ui.aiMessages.scrollTop = ui.aiMessages.scrollHeight;
}

function setAiState(text, mode) {
  if (!ui.aiState) return;
  ui.aiState.textContent = text || '';
  ui.aiState.className = 'ai-state' + (mode ? ' is-' + mode : '');
}

function updateAiConfigBadge() {
  if (!ui.aiConfigBadge) return;
  const configured = !!(state.aiConfig.apiKey && state.aiConfig.baseUrl && state.aiConfig.model);
  ui.aiConfigBadge.textContent = configured ? '已配置' : '未配置';
  ui.aiConfigBadge.classList.toggle('badge-orange', !configured);
}

function renderChat() {
  const nearBottom = chatIsNearBottom();
  ui.aiMessages.innerHTML = '';
  state.aiCodeBlocks = {};
  const messages = state.aiMessages.slice(-AI_MAX_MESSAGES);
  if (!messages.length) {
    const empty = document.createElement('div');
    empty.className = 'ai-output-empty';
    empty.id = 'aiOutputEmpty';
    empty.textContent = '还没有对话。选好动作，在下面输入问题发送。';
    ui.aiMessages.appendChild(empty);
    ui.aiOutputEmpty = empty;
  } else {
    messages.forEach(function (message) {
      const wrap = document.createElement('div');
      wrap.className = 'ai-msg ai-msg-' + (message.role === 'assistant' ? 'assistant' : 'user') + (message.streaming ? ' is-streaming' : '');
      wrap.dataset.messageId = message.id;
      const role = document.createElement('div');
      role.className = 'ai-msg-role';
      if (message.role === 'user') {
        role.textContent = '你';
      } else {
        role.textContent = 'AI · ' + (message.stopped ? '已停止' : (message.action ? aiActionLabel(message.action) : '对话'));
      }
      const body = document.createElement('div');
      body.className = 'ai-msg-body' + (message.role === 'assistant' ? ' md-body' : '');
      if (message.role === 'user') {
        body.textContent = message.content;
      } else {
        const blocks = [];
        state.aiCodeBlocks[message.id] = blocks;
        body.innerHTML = message.content
          ? renderMarkdown(message.content, blocks, !!message.streaming)
          : (message.streaming ? '<p class="ai-thinking">正在思考…</p>' : '');
      }
      wrap.appendChild(role);
      wrap.appendChild(body);
      ui.aiMessages.appendChild(wrap);
    });
  }
  if (nearBottom || state.aiRunning) {
    try { scrollChatToBottom(); } catch (err) {}
  }
}

function scheduleChatRender() {
  if (state.aiRenderFrame) return;
  const raf = window.requestAnimationFrame
    ? window.requestAnimationFrame.bind(window)
    : function (cb) { return setTimeout(cb, 30); };
  state.aiRenderFrame = raf(function () {
    state.aiRenderFrame = 0;
    renderChat();
  });
}

function autoResizeAiInput() {
  const input = ui.aiInput;
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 112) + 'px';
}

function buildModelPrompt(text, action) {
  const file = state.current || '未命名.py';
  const code = ui.codeEditor.value || '';
  const ask = String(text || '').trim();
  const actionLabel = aiActionLabel(action);
  let instruction = '';
  if (action === 'generate') {
    instruction = '请根据下面的现有代码和用户要求，生成/补全完整可运行的 Python 代码。';
  } else if (action === 'explain') {
    instruction = '请解释下面代码的关键逻辑，指出容易出错的地方。';
  } else if (action === 'comment') {
    instruction = '请给下面代码补充简洁、有用的中文注释，并给出完整代码。';
  } else if (action === 'review') {
    instruction = '请审查下面代码的正确性、健壮性和可读性，指出问题；如果有修改，请给出完整修复代码。';
  } else if (action === 'fix') {
    instruction = '请修复下面代码中的错误，并给出完整修复后的代码。';
  }
  return '动作：' + actionLabel + '\n'
    + instruction + '\n'
    + '当前文件：' + file + '\n'
    + '当前代码：\n```python\n' + code + '\n```\n'
    + (ask ? '\n用户要求：' + ask : '\n请直接按动作处理。');
}

function buildAiPayload() {
  const messages = [{ role: 'system', content: AI_SYSTEM_PROMPT }];
  state.aiMessages.slice(-AI_MAX_MESSAGES).forEach(function (message) {
    if (message.streaming) return;
    const content = message.role === 'user' ? (message.prompt || message.content) : message.content;
    if (!content) return;
    messages.push({ role: message.role, content: content });
  });
  return messages;
}

function setAiControls() {
  ui.aiExecBtn.disabled = state.aiRunning;
  ui.aiSendBtn.disabled = state.aiRunning;
  ui.aiInput.disabled = state.aiRunning;
  ui.aiStopBtn.classList.toggle('hidden', !state.aiRunning);
  ui.aiStopBtn.disabled = !state.aiRunning;
}

function aiEndpoint() {
  const base = (state.aiConfig.baseUrl || '').replace(/\/+$/, '');
  if (!base) return '';
  return /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
}

async function readErrorResponse(response) {
  let detail = '';
  try {
    const text = await response.text();
    const obj = parseJSON(text, null);
    if (obj && obj.error && obj.error.message) detail = obj.error.message;
    else if (obj && obj.message) detail = obj.message;
    else detail = text.slice(0, 400);
  } catch (err) {}
  return 'HTTP ' + response.status + (detail ? '：' + detail : '');
}

async function startAi(useDefaultPrompt) {
  if (state.aiRunning) return;
  if (!state.aiConfig.apiKey) {
    showToast('先填写 API Key', 'error');
    openSettingsModal();
    return;
  }
  if (!state.aiConfig.baseUrl || !state.aiConfig.model) {
    showToast('先填写 Base URL 和模型', 'error');
    openSettingsModal();
    return;
  }
  const text = ui.aiInput.value.trim();
  if (!useDefaultPrompt && !text) {
    showToast('先输入问题', 'error');
    return;
  }
  const action = state.aiAction;
  const display = text || (aiActionLabel(action) + '当前代码');
  const prompt = buildModelPrompt(text, action);
  const userMessage = {
    id: 'u-' + (++state.aiSeq) + '-' + Date.now(),
    role: 'user',
    content: display,
    prompt: prompt,
    action: action
  };
  state.aiMessages.push(userMessage);
  if (state.aiMessages.length > AI_MAX_MESSAGES) state.aiMessages = state.aiMessages.slice(-AI_MAX_MESSAGES);
  const payload = buildAiPayload();

  const assistant = {
    id: 'a-' + (++state.aiSeq) + '-' + Date.now(),
    role: 'assistant',
    content: '',
    action: action,
    streaming: true,
    stopped: false,
    error: false
  };
  state.aiMessages.push(assistant);
  if (state.aiMessages.length > AI_MAX_MESSAGES) state.aiMessages = state.aiMessages.slice(-AI_MAX_MESSAGES);
  ui.aiInput.value = '';
  autoResizeAiInput();
  state.aiRunning = true;
  setAiControls();
  setAiState('生成中…', 'running');
  renderChat();
  persistAiHistory();
  scrollChatToBottom();

  const controller = new AbortController();
  state.aiAbort = controller;
  const url = aiEndpoint();
  let received = false;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
        'Authorization': 'Bearer ' + state.aiConfig.apiKey
      },
      body: JSON.stringify({
        model: state.aiConfig.model,
        messages: payload,
        stream: true
      }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(await readErrorResponse(response));

    const contentType = response.headers.get('content-type') || '';
    if (contentType.indexOf('text/event-stream') === -1) {
      const raw = await response.text();
      const obj = parseJSON(raw, null);
      const content = obj && obj.choices && obj.choices[0] && obj.choices[0].message
        ? obj.choices[0].message.content
        : '';
      if (content) {
        assistant.content += content;
        received = true;
        scheduleChatRender();
      } else {
        throw new Error('返回内容为空');
      }
    } else if (response.body && response.body.getReader) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let doneReading = false;
      while (!doneReading) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        buffer = buffer.replace(/\r\n/g, '\n');
        const events = buffer.split('\n\n');
        buffer = events.pop();
        for (let e = 0; e < events.length; e += 1) {
          const dataLines = events[e].split('\n').filter(function (line) { return line.indexOf('data:') === 0; });
          if (!dataLines.length) continue;
          const dataText = dataLines.map(function (line) { return line.slice(5).trim(); }).join('\n');
          if (!dataText) continue;
          if (dataText === '[DONE]') { doneReading = true; break; }
          const obj = parseJSON(dataText, null);
          if (!obj) continue;
          const delta = obj.choices && obj.choices[0] && obj.choices[0].delta
            ? obj.choices[0].delta.content
            : (obj.choices && obj.choices[0] && obj.choices[0].message ? obj.choices[0].message.content : '');
          if (typeof delta === 'string' && delta) {
            assistant.content += delta;
            received = true;
            scheduleChatRender();
          }
        }
      }
      if (!doneReading && buffer.trim()) {
        const dataLines = buffer.split('\n').filter(function (line) { return line.indexOf('data:') === 0; });
        dataLines.forEach(function (line) {
          const dataText = line.slice(5).trim();
          if (!dataText || dataText === '[DONE]') return;
          const obj = parseJSON(dataText, null);
          const delta = obj && obj.choices && obj.choices[0] && obj.choices[0].delta
            ? obj.choices[0].delta.content : '';
          if (typeof delta === 'string' && delta) {
            assistant.content += delta;
            received = true;
          }
        });
      }
    } else {
      throw new Error('浏览器不支持流式读取');
    }
  } catch (err) {
    if (err && err.name === 'AbortError') {
      assistant.stopped = true;
      if (!assistant.content) assistant.content = '（已停止）';
    } else {
      assistant.error = true;
      assistant.content += (assistant.content ? '\n\n' : '') + '**请求失败：** ' + (err && err.message ? err.message : String(err));
      showToast('AI 请求失败', 'error');
    }
  } finally {
    assistant.streaming = false;
    state.aiRunning = false;
    if (state.aiAbort === controller) state.aiAbort = null;
    state.aiRenderFrame && window.cancelAnimationFrame && window.cancelAnimationFrame(state.aiRenderFrame);
    state.aiRenderFrame = 0;
    if (!received && !assistant.content) assistant.content = assistant.stopped ? '（已停止）' : '（没有返回内容）';
    persistAiHistory();
    renderChat();
    setAiControls();
    if (assistant.stopped) setAiState('已停止', 'stopped');
    else if (assistant.error) setAiState('失败', 'failed');
    else setAiState('完成', 'done');
  }
}

function stopAi() {
  if (state.aiAbort) {
    state.aiAbort.abort();
    state.aiAbort = null;
    showToast('已停止生成');
  }
}

function clearAiHistory() {
  closeAiMoreMenu();
  if (state.aiRunning) { showToast('请先停止当前回答', 'error'); return; }
  if (!state.aiMessages.length) { showToast('历史已为空'); return; }
  if (!window.confirm('清空全部 AI 对话历史？')) return;
  state.aiMessages = [];
  state.aiCodeBlocks = {};
  removeStorage(AI_HISTORY_KEY);
  renderChat();
  setAiState('');
  showToast('已清空历史', 'success');
}

function findCodeBlock(messageId, index) {
  const blocks = state.aiCodeBlocks[messageId];
  if (!blocks || !blocks[index]) return null;
  return blocks[index];
}

function insertCodeBlock(code) {
  const value = String(code == null ? '' : code);
  saveCurrentFile(true);
  setTab('code');
  const editor = ui.codeEditor;
  const selection = state.lastSelection || { start: 0, end: editor.value.length };
  const start = Math.max(0, Math.min(selection.start, editor.value.length));
  const end = Math.max(start, Math.min(selection.end, editor.value.length));
  if (!state.editorTouched) {
    const existing = editor.value;
    const prefix = existing && !/\n$/.test(existing) ? '\n\n' : (existing ? '\n' : '');
    editor.value = existing + prefix + value + (/\n$/.test(value) ? '' : '\n');
    const caret = editor.value.length;
    editor.selectionStart = caret;
    editor.selectionEnd = caret;
  } else if (start !== end) {
    editor.value = editor.value.slice(0, start) + value + editor.value.slice(end);
    const caret = start + value.length;
    editor.selectionStart = caret;
    editor.selectionEnd = caret;
  } else {
    const before = editor.value.charAt(start - 1);
    const after = editor.value.charAt(start);
    const prefix = before && before !== '\n' ? '\n' : '';
    const suffix = after && after !== '\n' ? '\n' : '';
    const insertion = prefix + value + suffix;
    editor.value = editor.value.slice(0, start) + insertion + editor.value.slice(start);
    const caret = start + insertion.length;
    editor.selectionStart = caret;
    editor.selectionEnd = caret;
  }
  state.editorTouched = true;
  afterEditorMutation();
  saveCurrentFile(false);
  focusEditorAtEnd();
  showToast('代码已插入', 'success');
}

function overwriteFileWithCode(code) {
  const value = String(code == null ? '' : code);
  if (!window.confirm('用这段代码整体覆盖当前文件？')) return;
  saveCurrentFile(true);
  setTab('code');
  ui.codeEditor.value = value;
  ui.codeEditor.scrollTop = 0;
  ui.codeEditor.scrollLeft = 0;
  state.editorTouched = true;
  afterEditorMutation();
  saveCurrentFile(false);
  focusEditorAtEnd();
  showToast('文件已覆盖', 'success');
}

async function handleChatCodeAction(button) {
  const messageEl = button.closest('.ai-msg');
  if (!messageEl) return;
  const messageId = messageEl.dataset.messageId;
  const index = Number(button.dataset.codeCopy != null ? button.dataset.codeCopy
    : (button.dataset.codeInsert != null ? button.dataset.codeInsert : button.dataset.codeOverwrite));
  const block = findCodeBlock(messageId, index);
  if (!block) return;
  if (button.hasAttribute('data-code-copy')) {
    const ok = await copyText(block.code);
    showToast(ok ? '已复制代码' : '复制失败', ok ? 'success' : 'error');
  } else if (button.hasAttribute('data-code-insert')) {
    insertCodeBlock(block.code);
  } else if (button.hasAttribute('data-code-overwrite')) {
    overwriteFileWithCode(block.code);
  }
}

/* ============================== 设置 / 主题 / 弹层 ============================== */

function systemPrefersDark() {
  return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

function updateThemeOptions() {
  if (!ui.themeOptions) return;
  Array.prototype.forEach.call(ui.themeOptions, function (button) {
    const active = button.dataset.themeChoice === state.themePref;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function applyTheme() {
  state.systemDark = systemPrefersDark();
  const effective = state.themePref === 'system'
    ? (state.systemDark ? 'dark' : 'light')
    : state.themePref;
  document.documentElement.setAttribute('data-theme', effective === 'dark' ? 'dark' : 'light');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', effective === 'dark' ? '#0E1A24' : '#F7F9FB');
  updateThemeOptions();
}

function loadTheme() {
  const stored = readStorage(THEME_KEY, 'system');
  state.themePref = stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
  applyTheme();
}

function saveThemePref(pref) {
  state.themePref = pref === 'light' || pref === 'dark' ? pref : 'system';
  writeStorage(THEME_KEY, state.themePref);
  applyTheme();
}

function applyFontScale(value) {
  const scale = Math.max(70, Math.min(130, Math.round(Number(value) || 100)));
  state.fontScale = scale;
  document.documentElement.style.setProperty('--code-font-size', (13 * scale / 100).toFixed(2) + 'px');
  document.documentElement.style.setProperty('--code-line-height', (21 * scale / 100).toFixed(2) + 'px');
  if (ui.fontSizeValue) ui.fontSizeValue.textContent = scale + '%';
  if (ui.fontSizeRange) ui.fontSizeRange.value = String(scale);
  scheduleEditorRelayout();
}

function loadFontScale() {
  const raw = Number(readStorage(FONT_KEY, '100'));
  applyFontScale(raw >= 70 && raw <= 130 ? raw : 100);
}

function saveFontScale(value) {
  const scale = Math.max(70, Math.min(130, Math.round(Number(value) || 100)));
  writeStorage(FONT_KEY, String(scale));
  applyFontScale(scale);
}

function openSettingsModal() {
  ui.baseUrlInput.value = state.aiConfig.baseUrl || 'https://api.deepseek.com/v1';
  ui.modelInput.value = state.aiConfig.model || 'deepseek-chat';
  ui.apiKeyInput.value = state.aiConfig.apiKey || '';
  ui.fontSizeRange.value = String(state.fontScale || 100);
  ui.fontSizeValue.textContent = (state.fontScale || 100) + '%';
  updateThemeOptions();
  openModal('settingsModal');
}

function saveSettings() {
  const base = ui.baseUrlInput.value.trim() || 'https://api.deepseek.com/v1';
  const model = ui.modelInput.value.trim() || 'deepseek-chat';
  state.aiConfig = {
    baseUrl: base.replace(/\/+$/, '') || 'https://api.deepseek.com/v1',
    model: model,
    apiKey: ui.apiKeyInput.value.trim()
  };
  persistAiConfig();
  saveFontScale(ui.fontSizeRange.value);
  closeModal('settingsModal');
  updateAiConfigBadge();
  showToast('设置已保存', 'success');
}

function openModal(id) {
  const modal = $(id);
  if (!modal) return;
  modal.classList.remove('hidden');
}

function closeModal(id) {
  const modal = $(id);
  if (!modal) return;
  modal.classList.add('hidden');
}

function openFileModal(focusNew) {
  saveCurrentFile(true);
  ui.newFileName.value = '';
  renderFileList();
  openModal('fileModal');
  if (focusNew) {
    setTimeout(function () { try { ui.newFileName.focus(); } catch (err) {} }, 30);
  }
}

/* ============================== 工具 / AI 菜单 ============================== */

function updateTools() {
  if (ui.toolFileCount) ui.toolFileCount.textContent = Object.keys(state.files).length + ' 个';
  if (ui.toolVersion) ui.toolVersion.textContent = '1.0.0 Web';
  if (ui.runtimeBadge) ui.runtimeBadge.textContent = 'Pyodide';
  if (ui.toolRuntime && !ui.toolRuntime.textContent) ui.toolRuntime.textContent = '未加载';
}

function clearLocalData() {
  if (!window.confirm('清空本机保存的文件、AI 配置和对话历史？此操作不可撤销。')) return;
  [FILES_KEY, CURRENT_KEY, THEME_KEY, FONT_KEY, AI_CONFIG_KEY, AI_HISTORY_KEY].forEach(function (key) {
    removeStorage(key);
  });
  window.location.reload();
}

function closeAiMoreMenu() {
  if (!ui.aiMoreLayer) return;
  ui.aiMoreLayer.classList.add('hidden');
  if (ui.aiMoreBtn) ui.aiMoreBtn.setAttribute('aria-expanded', 'false');
  state.aiMenuOpen = false;
}

function openAiMoreMenu() {
  if (!ui.aiMoreLayer || !ui.aiMoreMenu) return;
  ui.aiMoreLayer.classList.remove('hidden');
  ui.aiMoreBtn.setAttribute('aria-expanded', 'true');
  state.aiMenuOpen = true;
  const rect = ui.aiMoreBtn.getBoundingClientRect();
  const menuWidth = 160;
  let left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
  let top = rect.bottom + 6;
  if (top + 150 > window.innerHeight) top = Math.max(8, rect.top - 150);
  ui.aiMoreMenu.style.left = left + 'px';
  ui.aiMoreMenu.style.top = top + 'px';
}

function toggleAiMoreMenu() {
  if (state.aiMenuOpen) closeAiMoreMenu();
  else openAiMoreMenu();
}

function newConversation() {
  closeAiMoreMenu();
  if (state.aiRunning) {
    showToast('请先停止当前回答', 'error');
    return;
  }
  state.aiMessages = [];
  state.aiCodeBlocks = {};
  removeStorage(AI_HISTORY_KEY);
  renderChat();
  setAiState('');
  showToast('已开始新对话', 'success');
}

function importAiHistory(file) {
  closeAiMoreMenu();
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function () {
    const raw = parseJSON(String(reader.result || ''), null);
    const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.messages) ? raw.messages : null);
    if (!list) {
      showToast('历史文件格式不正确', 'error');
      return;
    }
    const messages = list
      .filter(function (m) { return m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'; })
      .slice(-AI_MAX_MESSAGES)
      .map(function (m) {
        return {
          id: String(m.id || ('i-' + (++state.aiSeq))),
          role: m.role,
          content: m.content,
          prompt: typeof m.prompt === 'string' ? m.prompt : '',
          action: m.action || '',
          stopped: !!m.stopped,
          error: !!m.error
        };
      });
    state.aiMessages = messages;
    persistAiHistory();
    renderChat();
    setAiState(messages.length ? '' : '');
    showToast('已导入 ' + messages.length + ' 条历史', 'success');
  };
  reader.onerror = function () { showToast('读取历史文件失败', 'error'); };
  reader.readAsText(file);
  if (ui.aiHistoryInput) ui.aiHistoryInput.value = '';
}

/* ============================== 页面切换 ============================== */

function setTab(tab) {
  const valid = tab === 'output' || tab === 'tools' || tab === 'ai' ? tab : 'code';
  state.tab = valid;
  const panels = {
    code: ui.panelCode,
    output: ui.panelOutput,
    tools: ui.panelTools,
    ai: ui.panelAi
  };
  const tabs = {
    code: ui.tabCode,
    output: ui.tabOutput,
    tools: ui.tabTools,
    ai: ui.tabAi
  };
  Object.keys(panels).forEach(function (key) {
    const active = key === valid;
    if (panels[key]) panels[key].classList.toggle('is-active', active);
    if (tabs[key]) {
      tabs[key].classList.toggle('is-active', active);
      tabs[key].setAttribute('aria-selected', active ? 'true' : 'false');
    }
  });
  closeAiMoreMenu();
  if (valid === 'code') {
    scheduleEditorRelayout();
    updateCursorStatus();
  } else if (valid === 'ai') {
    updateAiSource();
    updateAiActionChips();
    renderChat();
    setTimeout(function () {
      if (chatIsNearBottom()) scrollChatToBottom();
    }, 20);
  } else if (valid === 'tools') {
    updateTools();
  }
}

/* ============================== 事件绑定 ============================== */

function clearEditor() {
  if (!ui.codeEditor.value) return;
  if (!window.confirm('清空当前文件内容？')) return;
  ui.codeEditor.value = '';
  state.editorTouched = true;
  afterEditorMutation();
  saveCurrentFile(false);
  showToast('已清空当前文件', 'success');
}

function bindEvents() {
  ui.tabCode.addEventListener('click', function () { setTab('code'); });
  ui.tabOutput.addEventListener('click', function () { setTab('output'); });
  ui.tabTools.addEventListener('click', function () { setTab('tools'); });
  ui.tabAi.addEventListener('click', function () { setTab('ai'); });
  ui.settingsBtn.addEventListener('click', openSettingsModal);

  ui.fileMenuBtn.addEventListener('click', function () { openFileModal(false); });
  ui.newFileBtn.addEventListener('click', function () { openFileModal(true); });
  ui.importFileInput.addEventListener('change', function () {
    const file = this.files && this.files[0];
    if (file) importFile(file);
  });
  ui.modalImportBtn.addEventListener('click', function () { ui.importFileInput.click(); });
  ui.modalExportBtn.addEventListener('click', exportCurrentFile);
  ui.modalExportAllBtn.addEventListener('click', exportAllFiles);
  ui.createFileBtn.addEventListener('click', function () { createFile(ui.newFileName.value); });
  ui.newFileName.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') { event.preventDefault(); createFile(ui.newFileName.value); }
  });
  ui.fileList.addEventListener('click', function (event) {
    const open = event.target.closest('[data-file-open]');
    if (open) { switchFile(open.dataset.fileOpen); return; }
    const rename = event.target.closest('[data-file-rename]');
    if (rename) { renameFile(rename.dataset.fileRename); return; }
    const del = event.target.closest('[data-file-delete]');
    if (del) { deleteFile(del.dataset.fileDelete); return; }
  });

  ui.codeEditor.addEventListener('input', function () {
    state.editorTouched = true;
    rememberSelection();
    scheduleSave();
    renderHighlight();
    updateCursorStatus();
  });
  ui.codeEditor.addEventListener('select', rememberSelection);
  ui.codeEditor.addEventListener('keyup', rememberSelection);
  ui.codeEditor.addEventListener('click', rememberSelection);
  ui.codeEditor.addEventListener('focus', function () { state.editorTouched = true; });
  ui.codeEditor.addEventListener('scroll', syncEditorScroll);
  ui.codeEditor.addEventListener('keydown', handleEditorKeydown);
  ui.codeEditor.addEventListener('beforeinput', handleEditorBeforeInput);
  ui.codeEditor.addEventListener('compositionstart', function () { state.composing = true; });
  ui.codeEditor.addEventListener('compositionend', function () {
    state.composing = false;
    renderHighlight();
    updateCursorStatus();
    rememberSelection();
  });

  ui.runBtn.addEventListener('click', runPython);
  ui.checkBtn.addEventListener('click', checkSyntax);
  ui.clearCodeBtn.addEventListener('click', clearEditor);
  ui.clearOutputBtn.addEventListener('click', clearOutput);
  ui.toolResetBtn.addEventListener('click', resetRuntime);
  ui.toolClearDataBtn.addEventListener('click', clearLocalData);
  ui.toolExportAllBtn.addEventListener('click', exportAllFiles);

  ui.stdinSendBtn.addEventListener('click', sendStdinLine);
  ui.stdinEofBtn.addEventListener('click', sendStdinEof);
  ui.stdinInput.addEventListener('keydown', function (event) {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      sendStdinLine();
    }
  });

  ui.aiActions.addEventListener('click', function (event) {
    const chip = event.target.closest('[data-ai-action]');
    if (!chip || state.aiRunning) return;
    state.aiAction = chip.dataset.aiAction;
    updateAiActionChips();
  });
  ui.aiInput.addEventListener('input', autoResizeAiInput);
  ui.aiExecBtn.addEventListener('click', function () { startAi(true); });
  ui.aiSendBtn.addEventListener('click', function () { startAi(false); });
  ui.aiStopBtn.addEventListener('click', stopAi);
  ui.aiMoreBtn.addEventListener('click', function (event) {
    event.stopPropagation();
    toggleAiMoreMenu();
  });
  ui.aiNewChatBtn.addEventListener('click', newConversation);
  ui.aiImportBtn.addEventListener('click', function () { ui.aiHistoryInput.click(); });
  ui.aiClearHistoryBtn.addEventListener('click', clearAiHistory);
  ui.aiHistoryInput.addEventListener('change', function () {
    const file = this.files && this.files[0];
    if (file) importAiHistory(file);
    this.value = '';
  });
  document.querySelectorAll('[data-close-ai-more]').forEach(function (node) {
    node.addEventListener('click', closeAiMoreMenu);
  });
  ui.aiMessages.addEventListener('click', function (event) {
    const button = event.target.closest('[data-code-copy], [data-code-insert], [data-code-overwrite]');
    if (!button || button.disabled) return;
    handleChatCodeAction(button);
  });

  Array.prototype.forEach.call(ui.themeOptions, function (button) {
    button.addEventListener('click', function () { saveThemePref(button.dataset.themeChoice); });
  });
  ui.fontSizeRange.addEventListener('input', function () { applyFontScale(this.value); });
  ui.fontSizeRange.addEventListener('change', function () { saveFontScale(this.value); });
  ui.saveSettingsBtn.addEventListener('click', saveSettings);

  document.querySelectorAll('[data-close-file]').forEach(function (node) {
    node.addEventListener('click', function () { closeModal('fileModal'); });
  });
  document.querySelectorAll('[data-close-settings]').forEach(function (node) {
    node.addEventListener('click', function () { closeModal('settingsModal'); });
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      closeModal('fileModal');
      closeModal('settingsModal');
      closeAiMoreMenu();
    }
  });

  if (window.matchMedia) {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = function () { if (state.themePref === 'system') applyTheme(); };
    if (media.addEventListener) media.addEventListener('change', onChange);
    else if (media.addListener) media.addListener(onChange);
  }

  if (window.ResizeObserver && ui.editorShell) {
    const observer = new ResizeObserver(function () { scheduleEditorRelayout(); });
    observer.observe(ui.editorShell);
  }
  window.addEventListener('resize', scheduleEditorRelayout);
}

/* ============================== 初始化 ============================== */

function syncVisualViewport() {
  if (!window.visualViewport) return;
  try {
    document.documentElement.style.setProperty('--app-height', window.visualViewport.height + 'px');
  } catch (err) {}
  scheduleEditorRelayout();
}

function init() {
  loadFilesFromStorage();
  loadAiConfig();
  loadTheme();
  loadFontScale();
  loadAiHistory();
  bindEvents();
  loadFileIntoEditor(state.current, true);
  renderFileList();
  updateFileLabels();
  updateAiActionChips();
  updateAiSource();
  updateAiConfigBadge();
  setAiControls();
  setAiState('');
  renderChat();
  autoResizeAiInput();
  setRuntimeStatus('未加载');
  // 顶栏胶囊表示 Python 版本可用；真实 Pyodide 首次运行才加载，工具页单独显示加载状态。
  if (ui.topRuntimeStatus) {
    ui.topRuntimeStatus.classList.remove('is-busy', 'is-error');
    ui.topRuntimeStatus.classList.add('is-ready');
  }
  setTaskState('');
  setStdinRun(false);
  setTab('code');
  setSaveStatus('已保存', false);
  updateTools();
  // iOS Safari 键盘弹出时按 visualViewport 收缩，避免输入框被键盘盖住。
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncVisualViewport);
    window.visualViewport.addEventListener('scroll', syncVisualViewport);
    syncVisualViewport();
  }
  window.addEventListener('beforeunload', function () { saveCurrentFile(true); });
  // 等布局稳定后重排一次，确保行号与折行对齐。
  setTimeout(function () { scheduleEditorRelayout(); }, 60);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
