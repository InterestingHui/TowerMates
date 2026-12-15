// TowerMates · DOM/Web API shim for 微信小游戏
// 目标：让现有 H5 代码（data/engine/render/main/title/touch 等 22 文件）在
// 小游戏环境零改动跑起来。策略：
//   1. canvas 全屏 = 主画布；所有 DOM 元素都是这个画布上的「虚拟节点」
//   2. game.* 的 querySelector/getElementById 返回带 style/classList/事件 的 stub
//   3. requestAnimationFrame → requestAnimationFrame（小游戏原生有）
//   4. localStorage → wx.setStorageSync / getStorageSync
//   5. AudioContext → 空实现（先无声，后面换 wx.createInnerAudioContext）
//   6. touch 事件 → 合成 mouse 事件（click/mousedown/mousemove/mouseup）
// 版式约束：现有 CSS 布局在 shim 里不解析——UI 元素位置全部来自 index.html 的
// 布局换算（浅实现：主要面板按比例摆，HUD 文本直接画）。所以这个 shim 还提供
// 「布局表」：每个 known id 的屏幕坐标，点击命中按这张表算。
(function () {
  'use strict';

  // ---------- 存储 ----------
  const storage = {
    _k: (k) => 'tm_' + k,
    getItem(k) {
      try { const v = wx.getStorageSync(this._k(k)); return v === '' ? null : v; } catch (e) { return null; }
    },
    setItem(k, v) { try { wx.setStorageSync(this._k(k), String(v)); } catch (e) {} },
    removeItem(k) { try { wx.removeStorageSync(this._k(k)); } catch (e) {} },
    clear() { try { wx.clearStorageSync(); } catch (e) {} },
    key(i) { return null; },
    get length() { return 0; },
  };

  // ---------- 布局表：H5 各元素在竖屏画布上的落位（css px） ----------
  // 设计稿 900 高基准，实际按屏幕缩放。这里只列「可点击 + 要画」的。
  // 命中判定用。布局随 screen.w/h 动态换算，不写死。
  const LAYOUT = {
    // 标题屏
    startOverlay: 'fullscreen',
    btnStart: { r: 0.5, bY: 0.72, w: 200, h: 52, label: '进入塔门' },
    btnContinue: { r: 0.5, bY: 0.72 + 64, w: 200, h: 44, label: '继续爬塔' },
    btnCodex: { r: 0.5, bY: 0.72 + 118, w: 200, h: 44, label: '图鉴' },
    btnCfg: { r: 0.5, bY: 0.72 + 172, w: 200, h: 44, label: '设置' },
    // HUD（游戏内）
    stage: { x: 0, y: 92, w: 1.0, h: 'rest' },   // 棋盘区
    topbar: { x: 0, y: 0, w: 1.0, h: 84 },
    statAtk: { x: 12, y: 8, w: 90, h: 30, label: '攻' },
    statDef: { x: 12, y: 42, w: 90, h: 30, label: '防' },
    statGold: { x: 12, y: 76, w: 90, h: 30, label: '魂' },
    statLv: { x: 0.5, y: 8, w: 120, h: 30 },
    keyY: { x: 0.5, y: 44, w: 100, h: 26, label: '黄钥匙' },
    keyR: { x: 0.5, y: 44 + 30, w: 100, h: 26, label: '红钥匙' },
    floorName: { x: 1.0 - 12 - 140, y: 8, w: 140, h: 30 },
    floorDots: { x: 1.0 - 12 - 140, y: 42, w: 140, h: 40 },
    log: { x: 0, y: 1.0 - 96, w: 1.0, h: 60 },
    relicRow: { x: 1.0 - 12 - 220, y: 84, w: 220, h: 36 },
  };

  // ---------- 虚拟 DOM ----------
  const attrProps = ['hidden', 'disabled', 'className'];

  class ClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    add(...cs) { cs.forEach((c) => this.set.add(c)); this.el._dirty = true; }
    remove(...cs) { cs.forEach((c) => this.set.delete(c)); this.el._dirty = true; }
    // 2026-12-15 20:0x：补第二个参数（force）——DOM 规范里 `toggle(c, force)` 是「按条件置位」。
    // main.js 近 20 处就是这么用的（`toggle('info', tone==='info')` / `toggle('used', used)` /
    // `toggle('muted', m.muted)`…），旧实现只认第一个参数 ⇒ 每调一次翻一次面：
    // 画布读的 `.info`（提示条语气）/ `.used`（🛡 用光）/ `.muted`（回响奖励）全在随机翻。
    toggle(c, force) {
      const on = force === undefined ? !this.set.has(c) : !!force;
      if (on) this.set.add(c); else this.set.delete(c);
      this.el._dirty = true;
      return on;
    }
    contains(c) { return this.set.has(c); }
    toString() { return [...this.set].join(' '); }
  }

  class Elem {
    constructor(id, tag) {
      this.id = id || '';
      this.tagName = (tag || 'div').toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.style = { cssText: '' };
      // style.setProperty：CSS 变量赋值（--chapter 等），shim 无样式引擎只记账
      this.style.setProperty = (k, v) => { this.style[k] = v; };
      this._classList = new ClassList(this);
      this.dataset = {};
      this.attributes = {};
      this._listeners = {};
      this._text = '';
      this._innerHTML = '';
      this._innerHTMLIds = new Set();
      this.value = '';
      this.hidden = false;
      this.disabled = false;
      this._dirty = true;
      this._installInnerHTML();
    }
    get classList() { return this._classList; }
    get parentElement() { return this.parentNode; }
    get parent() { return this.parentNode; }
    // textContent 必须是访问器：赋空串要同时清掉子树，否则「重置再重写」的写法（对白逐句渲染）
    // 会把上一句的 span 留在 children 里，屏幕上就是几句台词叠在一起。
    get textContent() { return this._text || ''; }
    set textContent(v) {
      this._text = String(v == null ? '' : v);
      this._textSet = true;
      if (v === '' || v == null) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; }
      this._dirty = true;
    }
    // 标准节点接口：main.js 里有 `while (children.length > 7) removeChild(firstChild)` 这种清理循环，
    // 缺 firstChild 就等于每次 removeChild(undefined) —— 以前抛 TypeError（日志区清空失败），
    // 容错之后更糟：**变成死循环**，点「买」直接卡死页面（2026-12-11 实测）。
    get firstChild() { return this.children.length ? this.children[0] : null; }
    get lastChild() { return this.children.length ? this.children[this.children.length - 1] : null; }
    get firstElementChild() { return this.children.length ? this.children[0] : null; }
    get childNodes() { return this.children; }
    get parentElement() { return this.parentNode || null; }
    get nextSibling() {
      const p = this.parentNode;
      if (!p || !p.children) return null;
      const i = p.children.indexOf(this);
      return i >= 0 && i + 1 < p.children.length ? p.children[i + 1] : null;
    }
    get previousSibling() {
      const p = this.parentNode;
      if (!p || !p.children) return null;
      const i = p.children.indexOf(this);
      return i > 0 ? p.children[i - 1] : null;
    }
    appendChild(c) { c.parentNode = this; this.children.push(c); this._dirty = true; return c; }
    // c 可能是 undefined（游戏用 `while (firstChild) removeChild(firstChild)` 之外的写法，
    // 或先插后删时节点已不在 children 里）。真浏览器对 null 会抛 TypeError，
    // 但小游戏里这一抛会打断后面的 HUD 刷新（2026-12-11 实测：日志区清空失败带崩整条链）。
    removeChild(c) {
      if (!c || typeof c !== 'object') return c;
      const i = this.children.indexOf(c);
      if (i >= 0) { this.children.splice(i, 1); c.parentNode = null; }
      this._dirty = true;
      return c;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    insertBefore(c, ref) { c.parentNode = this; const i = this.children.indexOf(ref); if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); this._dirty = true; return c; }
    // DOM 规范方法（2026-12-15 补）：main.js 用 insertAdjacentElement（adOfferDouble / 死亡页 / 记忆条）
    // 与 replaceWith（广告看完把按钮换成「已入账」）。shim 缺这两条时，模拟广告默认开启后
    // 结算屏 showEnd() 在 adOfferDouble 里抛 TypeError —— endOverlay 压根拿不到 .show（自测「结算屏可打开」FAIL）。
    insertAdjacentElement(pos, el) {
      if (!el) return null;
      const p = (pos === 'beforebegin' || pos === 'afterend') ? this.parentNode : this;
      if (!p) return null;
      if (pos === 'beforebegin') {
        const i = p.children.indexOf(this);
        if (i < 0) p.appendChild(el); else p.insertBefore(el, this);
      } else if (pos === 'afterend') {
        const i = p.children.indexOf(this);
        if (i < 0) p.appendChild(el); else p.insertBefore(el, p.children[i + 1] || null);
      } else if (pos === 'afterbegin') p.insertBefore(el, p.children[0] || null);
      else p.appendChild(el);
      return el;
    }
    replaceWith() {
      const p = this.parentNode;
      if (!p) return;
      const i = p.children.indexOf(this);
      if (i < 0) return;
      const nodes = [];
      for (let k = 0; k < arguments.length; k++) { const n = arguments[k]; if (n && n !== this) nodes.push(n); }
      for (const n of nodes) n.parentNode = p;
      p.children.splice.apply(p.children, [i, 1].concat(nodes));
      this.parentNode = null;
      p._dirty = true;
    }
    contains(c) { let p = c; while (p) { if (p === this) return true; p = p.parentNode; } return false; }
    setAttribute(k, v) { this.attributes[k] = String(v); if (attrProps.includes(k)) this[k] = v; this._dirty = true; }
    getAttribute(k) { return this.attributes[k] != null ? this.attributes[k] : null; }
    removeAttribute(k) { delete this.attributes[k]; }
    // innerHTML setter：抓出 id 集合供 querySelector('#id') 惰性建树（gate-forth 等动态注入）
    set innerHTMLHtml(v) { this._innerHTML = v; }
    get styleCssText() { return this.style.cssText; }
    // 真正生效的 innerHTML 拦截：在 Elem 上定义为 property
    _installInnerHTML() {
      const self = this;
      Object.defineProperty(this, 'innerHTML', {
        get() { return self._innerHTML; },
        set(v) {
          // 真浏览器里 innerHTML 赋值 = **替换整棵子树**。以前这里只换字符串不清节点，
          // 于是 `list.innerHTML = ''` 清不掉旧货架，每次重绘都往上叠：商店点几次就 100+ 个节点
          // （越点越卡，且 querySelectorAll 会返回早已废弃的旧节点 ⇒ 点了没反应）。
          for (const c of (self.children || [])) { try { c.parentNode = null; } catch (e) {} }
          self.children = [];
          self._dynChildren = new Map();
          self._innerHTMLIds = new Set();
          self._innerHTML = String(v);
          self._dirty = true;
          // 抓 id
          const re = /id="([^"]+)"/g; let m;
          while ((m = re.exec(self._innerHTML))) self._innerHTMLIds.add(m[1]);
        },
        configurable: true,
      });
    }
    addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); }
    removeEventListener(t, fn) { const l = this._listeners[t]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } }
    dispatch(type, ev) {
      const l = this._listeners[type];
      let stopped = false;
      if (l) for (let i = 0; i < l.length; i++) { try { l[i].call(this, ev); } catch (e) { console.error('[shim] handler err', type, e); } }
      // 冒泡
      if (!stopped && this.parentNode && this.parentNode.dispatch) this.parentNode.dispatch(type, ev);
      return !ev.defaultPrevented;
    }
    focus() {}
    blur() {}
    select() {}
    getContext(type) {
      // 标题屏余烬画布等：绑定过真实 canvas 的元素直接给真上下文；没绑定的给空壳
      if (this._bindCanvas && this._bindCanvas.getContext) return this._bindCanvas.getContext(type);
      if (this._ctx) return this._ctx;
      // 链式空壳：任何方法调用返回可继续调用的对象（createRadialGradient().addColorStop() 这类）
      const chain = new Proxy(function () {}, {
        get: (t, p) => { if (typeof p === 'symbol') return undefined; if (p === 'canvas') return {}; return chain; },
        set: () => true,
        apply: () => chain,
      });
      this._ctx = chain;
      return this._ctx;
    }
    get offsetWidth() { const L = LAYOUT[this.id]; return L && L.w || 0; }
    get offsetHeight() { const L = LAYOUT[this.id]; return L && L.h || 0; }
    get clientWidth() { const L = LAYOUT[this.id]; return L && L.w || 0; }
    get clientHeight() { const L = LAYOUT[this.id]; return L && L.h || 0; }
    click() { this.dispatch('click', { target: this, preventDefault() {}, stopPropagation() {} }); }
    getBoundingClientRect() {
      // 主画布的真实落点由 main-entry 每帧写入（_rect）：棋盘不是铺满整屏的，
      // 有 HUD 高度和 8px 边距。这里若不回填，游戏按「整屏」换算格子，
      // 点远处会偏一两格 —— 真机上表现就是「每次只挪一步」。
      if (this._rect) return { left: this._rect.left, top: this._rect.top, width: this._rect.w, height: this._rect.h,
        right: this._rect.left + this._rect.w, bottom: this._rect.top + this._rect.h };
      const g = gameScreen();
      const L = LAYOUT[this.id];
      if (L && L.r != null) return { left: g.w * L.r - L.w / 2, top: g.h * L.bY, width: L.w, height: L.h, right: g.w * L.r + L.w / 2, bottom: g.h * L.bY + L.h };
      if (L && typeof L.x === 'number') return { left: L.x, top: L.y, width: L.w, height: L.h, right: L.x + L.w, bottom: L.y + L.h };
      return { left: 0, top: 0, width: g.w, height: g.h, right: g.w, bottom: g.h };
    }
    querySelector(sel) { return shim.querySelector(sel, this); }
    querySelectorAll(sel) { return shim.querySelectorAll(sel, this); }
    // style.cssText 解析：只支持 a:b;c:d 的形态（H5 代码动态 set style.cssText 的地方不多）
    set styleCssText(v) {
      this.style.cssText = v;
      String(v).split(';').forEach((kv) => {
        const i = kv.indexOf(':');
        if (i > 0) {
          const k = kv.slice(0, i).trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.style[k] = kv.slice(i + 1).trim();
        }
      });
      this._dirty = true;
    }
  }

  // ---------- 文档树 ----------
  const registry = new Map(); // id -> Elem
  const byClass = new Map();  // class -> [Elem]

  function ensureElem(id, tag, cls) {
    if (id && registry.has(id)) return registry.get(id);
    const el = new Elem(id, tag);
    if (id) registry.set(id, el);
    if (cls) {
      el.classList.add(cls);
      if (!byClass.has(cls)) byClass.set(cls, []);
      byClass.get(cls).push(el);
    }
    return el;
  }

  // index.html 里的全部 id（201 div + 70 span + 56 button + canvas）：
  // 从打包好的 idlist 读取（build 脚本扫 index.html 生成）
  const IDS = globalThis.__TM_ELEMENT_IDS__ || [];

  const documentShim = {
    readyState: 'complete',
    documentElement: null,
    body: null,
    head: null,
    title: 'TowerMates',
    hidden: false,
    visibilityState: 'visible',
    addEventListener(t, fn) { docListeners[t] = docListeners[t] || []; docListeners[t].push(fn); },
    removeEventListener(t, fn) { const l = docListeners[t]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } },
    getElementById(id) { return registry.get(id) || null; },
    querySelector(sel) { return shim.querySelector(sel, null); },
    querySelectorAll(sel) { return shim.querySelectorAll(sel, null); },
    createElement(tag) {
      const t = String(tag || '').toLowerCase();
      // 关键：render.js 把「地板/墙/网格」整层画在 document.createElement('canvas') 上，
      // 再整张贴到主画布。shim 早先给的是假元素 ⇒ 那层等于没画，棋盘只剩图标（2026-12-08 用户报障）。
      // 小游戏里对应物就是 wx.createCanvas() 的离屏画布。
      if (t === 'canvas' && typeof wx !== 'undefined' && typeof wx.createCanvas === 'function') {
        try { return wx.createCanvas(); } catch (e) {}
      }
      return new Elem('', tag);
    },
    createTextNode(t) { const e = new Elem('', '#text'); e.textContent = t; return e; },
    createEvent() { return { initEvent() {} }; },
    execCommand() { return false; },
  };

  const docListeners = {};

  // ---------- selector 引擎（浅） ----------
  // 支持：#id  .cls  tag  [data-x="y"]  简单组合「#a .b」「#a > #b」——够覆盖 H5 的用法
  function matches(el, sel) {
    if (!sel) return false;
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
    return el.tagName.toLowerCase() === sel.toLowerCase();
  }
  function queryIn(root, sel) {
    if (!root) return null;
    // 只处理第一个 token（H5 代码里复合选择器主要用于 closest 查找，命中不了就 null，可接受）
    const first = sel.split(/[\s>]+/)[0];
    // innerHTML 赋值的子树没建 Elem——补一个「按 id 找回自身」的兜底（gate-forth 等动态注入的按钮）
    if (first.startsWith('#')) {
      const want = first.slice(1);
      if (root.id === want) return root;
      // 动态 innerHTML 子元素：innerHTML 里出现的 id 惰性生成一个 Elem
      if (root._innerHTMLIds && root._innerHTMLIds.has(want)) {
        const el = ensureElem(want);
        el.parentNode = root;
        root.children.push(el);
        return el;
      }
    }
    // class/tag 形态：先查 queryAllIn 建好的动态子树缓存（tw-card 等无 id 卡片）
    if (root._dynChildren && root._dynChildren.size && (first.startsWith('.') || /^[a-z][a-z0-9-]*$/i.test(first))) {
      for (const [, el] of root._dynChildren) {
        if (matches(el, first)) {
          // 复合选择器（#towerList .tw-card[data-id="x"]）：后续 [data-id] 过滤在这里做
          const rest = sel.slice(sel.indexOf(first) + first.length);
          if (/\[data-id="([^"]+)"\]/.test(rest)) {
            const want = rest.match(/\[data-id="([^"]+)"\]/)[1];
            if (el.dataset.id !== want) continue;
          }
          return el;
        }
      }
    }
    for (const c of root.children || []) {
      if (matches(c, first)) return c;
      const hit = queryIn(c, sel);
      if (hit) return hit;
    }
    // 静态标记里的类选择器：shim 不解析 HTML，子树里根本没有这些节点。
    // 直接给 null 会让调用方抛错（`askConfirm` 里 box.querySelector('.rc-emoji').textContent =
    // 一句就死，表现是「按钮点了没反应」）。所以按选择器缓存一个空壳返回：
    // 赋值不会炸，读出来是空串，画面上由 canvas 版式兜住。
    if (first.startsWith('.')) {
      if (!root._classStubs) root._classStubs = new Map();
      if (!root._classStubs.has(first)) {
        const stub = new Elem('', 'div');
        stub.classList.add(first.slice(1));
        stub.parentNode = root;
        root._classStubs.set(first, stub);
      }
      return root._classStubs.get(first);
    }
    return null;
  }
  function queryAllIn(root, sel, out) {
    if (!root) return out;
    const first = sel.split(/[\s>]+/)[0];
    // innerHTML 动态子树：按 class/tag 惰性建树（tw-card 等无 id 元素）。同一 innerHTML 快照
    // 产生的元素要稳定复用（addEventListener 与 click 必须落在同一实例），以 root._dynId 映射缓存。
    if (root._innerHTMLIds && root._innerHTMLIds.size === 0 && root._innerHTML && /class=/.test(first) === false) {
      // #id 形态已在 queryIn 处理；这里只处理 .cls / tag 的首扫
    }
    if (root._dynChildren === undefined) root._dynChildren = new Map();
    // 从 _innerHTML 文本中抽出 first 匹配的元素开标签，按出现序生成/复用键
    if (root._innerHTML && (first.startsWith('.') || /^[a-z][a-z0-9-]*$/i.test(first))) {
      const tagRe = first.startsWith('.')
        ? new RegExp('<([a-z][a-z0-9-]*)[^>]*class="[^"]*\\b' + first.slice(1) + '\\b[^"]*"[^>]*>', 'gi')
        : new RegExp('<(' + first + ')[^>]*>', 'gi');
      let m, idx = 0;
      const openTags = [];
      while ((m = tagRe.exec(root._innerHTML))) openTags.push(m[0]);
      for (const open of openTags) {
        const key = first + '#' + idx++;
        if (!root._dynChildren.has(key)) {
          const el = new Elem('', (open.match(/^<([a-z][a-z0-9-]*)/i) || [, 'div'])[1]);
          // 抠 data-* 与 class 到 dataset/classList
          const dm = open.match(/data-([a-z-]+)="([^"]*)"/g) || [];
          for (const d of dm) {
            const mm = d.match(/data-([a-z-]+)="([^"]*)"/);
            el.dataset[mm[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = mm[2];
          }
          const clsM = open.match(/class="([^"]*)"/);
          if (clsM) clsM[1].split(/\s+/).forEach((c) => c && el.classList.add(c));
          el.parentNode = root;
          root._dynChildren.set(key, el);
        }
        out.push(root._dynChildren.get(key));
      }
    }
    for (const c of root.children || []) {
      if (matches(c, first)) out.push(c);
      queryAllIn(c, sel, out);
    }
    return out;
  }

  // ---------- 全局虚拟树 ----------
  // 把 registry 里的元素组织成一颗以 body 为根的树（按 registry 插入序）
  function buildTree() {
    const body = new Elem('', 'body');
    documentShim.body = body;
    const html = new Elem('', 'html');
    html.appendChild(body);
    documentShim.documentElement = html;
    documentShim.head = new Elem('', 'head');
    html.children.unshift(documentShim.head);
    for (const [id, el] of registry) { if (!el.parentNode) body.appendChild(el); }
  }

  // ---------- screen ----------
  let _screen = { w: 0, h: 0, dpr: 1 };
  function gameScreen() { return _screen; }

  // ---------- window shim ----------
  const windowShim = {
    document: null, // 后填
    navigator: { userAgent: 'TowerMates-wxgame', clipboard: null },
    location: { href: 'https://towermates.wxgame/', search: '', hash: '', reload() {} },
    history: { replaceState() {}, pushState() {} },
    Math, Date, JSON, Promise, Array, Object, String, Number, Boolean, Map, Set, WeakMap, WeakSet, Symbol,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent,
    setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: (fn) => { try { return globalThis.__realRAF__(fn); } catch (e) { return setTimeout(() => fn(Date.now()), 16); } },
    cancelAnimationFrame: (id) => { try { return globalThis.__realCAF__(id); } catch (e) { return clearTimeout(id); } },
    performance: (typeof performance !== 'undefined' ? performance : { now: () => Date.now() }),
    console,
    devicePixelRatio: 1,
    innerWidth: 0, innerHeight: 0,
    addEventListener(t, fn) { (docListeners['w_' + t] = docListeners['w_' + t] || []).push(fn); },
    removeEventListener(t, fn) { const l = docListeners['w_' + t]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } },
    dispatchEvent(ev) { return true; },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    getComputedStyle(el) {
      return new Proxy({ getPropertyValue(k) { return el.style[k] || ''; } }, {
        get(t, p) { if (p in t) return t[p]; return () => ''; }
      });
    },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    requestIdleCallback: (fn) => setTimeout(() => fn({ timeRemaining: () => 5, didTimeout: false }), 0),
    CustomEvent: class { constructor(t, o) { this.type = t; Object.assign(this, o || {}); } },
    Event: class { constructor(t) { this.type = t; this.defaultPrevented = false; } preventDefault() { this.defaultPrevented = true; } },
    // 音频：小游戏环境先给空壳，AudioContext API 表面齐全但完全静音
    AudioContext: null, // 类声明提升问题，安装阶段再补（见 installAudioClasses）
    webkitAudioContext: null,
    localStorage: storage,
    sessionStorage: storage,
    Image: null, // 安装阶段补（见 installAudioClasses）
    fetch: (url, opt) => Promise.reject(new Error('wxgame: fetch disabled, use wx.request')),
    XMLHttpRequest: class { open() {} send() {} setRequestHeader() {} addEventListener() {} },
    WebSocket: (typeof WebSocket !== 'undefined' ? WebSocket : class {}),
  };

  // ---------- 空音频 ----------
  class NullAudioContext {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = { connect() { return this; } }; }
    resume() {}
    suspend() {}
    close() {}
    createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} }, connect() { return this; }, disconnect() {} }; }
    createOscillator() { return { type: '', frequency: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} }, connect() { return this; }, start() {}, stop() {}, disconnect() {}, onended: null }; }
    createWaveShaper() { return { curve: null, oversample: '', connect() { return this; } }; }
    createBuffer(ch, len, rate) { return { getChannelData() { return new Float32Array(len); } }; }
    createBufferSource() { return { connect() { return this; }, start() {}, stop() {}, disconnect() {}, buffer: null, onended: null }; }
    createBiquadFilter() { return { type: '', frequency: { value: 0 }, Q: { value: 0 }, connect() { return this; } }; }
    createDynamicsCompressor() { return { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 }, connect() { return this; } }; }
    createDelay() { return { delayTime: { value: 0 }, connect() { return this; } }; }
    decodeAudioData() { return Promise.resolve({ getChannelData() { return new Float32Array(0); } }); }
  }

  // ---------- 音效：把 WebAudio 的振荡器「近似」成 InnerAudioContext 播放 ----------
  // H5 的音效全是 createOscillator + 频率 + 增益包络现场合成；小游戏没有 WebAudio。
  // 做法：预渲染 6 个音色文件（sine/square × 220/440/880Hz，见 tools/wxgame-audio.js），
  // 播放时用 playbackRate 把基频乘到目标频率；音量映射 gain；时长超过 0.8s 的直接丢掉
  // （那是 BGM 的长音，一串振荡器逐个播反而变成噪声，音乐先保持静音）。
  const TONES = { sine: [220, 440, 880], square: [220, 440, 880] };
  const audioPool = [];
  let audioPoolI = 0;
  function takeAudio() {
    if (!(typeof wx !== 'undefined' && typeof wx.createInnerAudioContext === 'function')) return null;
    for (let i = 0; i < 6; i++) {
      const a = audioPool[audioPoolI % 6];
      audioPoolI++;
      if (a) return a;
    }
    if (audioPool.length < 6) {
      try {
        const a = wx.createInnerAudioContext();
        a.obeyMuteSwitch = false;
        audioPool.push(a);
        return a;
      } catch (e) { return null; }
    }
    return audioPool[audioPoolI++ % audioPool.length];
  }

  class MiniAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = { connect() { return this; } };
    }
    resume() {}
    suspend() {}
    close() {}
    createGain() {
      const node = {
        gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime(v) {
          if (typeof v === 'number' && v > node.gain.value) node.gain.value = v;
        }, setTargetAtTime() {}, cancelScheduledValues() {} },
        connect() { return node; }, disconnect() {},
      };
      return node;
    }
    createWaveShaper() { return { curve: null, oversample: '', connect() { return this; } }; }
    createBuffer(ch, len) { return { getChannelData() { return new Float32Array(len || 0); } }; }
    createBufferSource() { return { connect() { return this; }, start() {}, stop() {}, buffer: null, onended: null }; }
    createBiquadFilter() { return { type: '', frequency: { value: 0 }, Q: { value: 0 }, connect() { return this; } }; }
    createDynamicsCompressor() { return { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 }, connect() { return this; } }; }
    createDelay() { return { delayTime: { value: 0 }, connect() { return this; } }; }
    decodeAudioData() { return Promise.resolve({ getChannelData() { return new Float32Array(0); } }); }
    createOscillator() {
      const osc = {
        type: 'square', frequency: { value: 440 },
        _freq: 440, _gain: 0.05, _startAt: 0, _stopAt: 0,
        onended: null,
        connect() { return osc; }, disconnect() {},
        start(t) { osc._startAt = t || 0; playTone(osc); },
        stop(t) { osc._stopAt = t || 0; },
      };
      osc.frequency = {
        value: 440,
        setValueAtTime(v) { osc._freq = v; },
        exponentialRampToValueAtTime(v) { osc._freq = osc._freq || v; },  // 滑音只取起点，避免变成怪声
        linearRampToValueAtTime(v) { osc._freq = v; },
        cancelScheduledValues() {},
      };
      return osc;
    }
  }

  function playTone(osc) {
    try {
      const dur = (osc._stopAt || 0) - (osc._startAt || 0);
      if (!(dur > 0) || dur > 0.8) return;          // 长音＝BGM，先不出声
      const kind = osc.type === 'sine' ? 'sine' : 'square';
      const bases = TONES[kind];
      // 选最接近的基频档，用 playbackRate 补差（限制 0.6–1.7 免得变调太狠）
      let best = bases[0], bestD = 1e9;
      for (const f of bases) { const d = Math.abs(Math.log(osc._freq / f)); if (d < bestD) { bestD = d; best = f; } }
      let rate = Math.max(0.6, Math.min(1.7, osc._freq / best));
      const a = takeAudio();
      if (!a) return;
      a.stop();
      a.src = 'assets/audio/' + kind + '-' + best + '.wav';
      a.playbackRate = rate;
      a.volume = Math.max(0.05, Math.min(1, (osc._gain || 0.05) * 6));
      a.play();
    } catch (e) {}
  }

  // ---------- Image ----------
  // 关键：必须返回「能被 ctx.drawImage 画」的对象。早先这里是自造 stub（只报 width/height），
  // 结果所有 drawImage 画出来都是空白——封面、CG、小怪位图全都没了。
  // 小游戏原生 wx.createImage() 返回的就是真正的 Image：赋 src 即按包内相对路径加载。
  // 另一个坑：H5 给所有图片拼了 '?v=build' 做缓存击穿，包内路径带 query 会直接加载失败，
  // 所以本地路径一律把 query 摘掉（http(s) 的保留，交给 CDN）。
  class WxImageStub {                       // 没有 wx.createImage 的环境（Node 冒烟）
    constructor() { this._src = ''; this.width = 0; this.height = 0; this.onload = null; this.onerror = null; }
    set src(v) {
      this._src = v;
      try {
        wx.getImageInfo({
          src: v,
          success: (res) => { this.width = res.width; this.height = res.height; if (this.onload) this.onload(); },
          fail: () => { if (this.onerror) this.onerror(new Error('img load fail: ' + v)); },
        });
      } catch (e) { if (this.onerror) this.onerror(e); }
    }
    get src() { return this._src; }
  }
  // 图片改名表：上传器不收 .webp（2026-12-08 实测），资产已由 tools/wxgame-img-convert.js
  // 转成 png/jpg 并可能挪进分包（立绘 pkg/ui、CG pkg/cg1|cg2）。运行时按表把
  // 'assets/portraits/candle.webp' 换成 'pkg/ui/candle.png' 这种真实包内路径。
  let EXT_MAP = {};
  try { EXT_MAP = require('../assets-ext.js'); } catch (e) {}

  function stripVersion(p) {
    let s = String(p);
    if (/^https?:\/\//i.test(s) || /^(data|wxfile|blob):/i.test(s)) return s;
    const q = s.indexOf('?');
    if (q >= 0) s = s.slice(0, q);
    const base = s.slice(s.lastIndexOf('/') + 1);
    if (EXT_MAP[base]) return EXT_MAP[base];
    return s;
  }
  // new Image() 必须拿到原生对象 → 用工厂 + 包装作用域里的 setter 无法做到，
  // 直接给一个「返回对象」的构造函数（new F() 返回对象时以返回值为准）。
  function makeImage() {
    const native = (typeof wx !== 'undefined' && typeof wx.createImage === 'function') ? wx.createImage() : new WxImageStub();
    try {
      // src 的 setter 可能挂在实例上，也可能挂在原型上，两处都找。
      // 注意：必须 bind 原生 getter/setter，不能在自己的 setter 里读 inner.src ——
      // inner 就是 native 自己，那样会无限递归。
      const ownD = Object.getOwnPropertyDescriptor(native, 'src');
      const d = ownD || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(native) || {}, 'src');
      if (d && typeof d.get === 'function' && typeof d.set === 'function') {
        const g = d.get.bind(native), s = d.set.bind(native);
        Object.defineProperty(native, 'src', { configurable: true, get: g, set: (v) => s(stripVersion(v)) });
      }
    } catch (e) {}
    return native;
  }

  // ---------- 安装 ----------
  // windowShim.document 的「后填」：上面第 390 行写着 `document: null, // 后填`，
  // 但这行从来没真的填过 —— 凡是「先拿 window.document 再干活」的代码在小游戏里都静默短路。
  // 2026-12-13 就是它让广告演示直接发了奖（js/ads.js 的 mockPlay 第一句 `if (!w.document) return`）。
  windowShim.document = documentShim;

  const shim = {
    Elem, registry, ensureElem, buildTree, gameScreen, LAYOUT,
    document: documentShim, window: windowShim,
    // 主画布绑定：#game 与 #titleEmbers 都由 main-entry 把真实 canvas 塞进来
    bindCanvas(id, cv) {
      const el = registry.get(id);
      if (el) { el._bindCanvas = cv; el._isCanvas = true; }
    },
    installAudioClasses() {
      // 首选**原生 WebAudio**（wx.createWebAudioContext）：振荡器/增益/调度全是真的，
      // BGM 那种几十秒的持续音也能出声。之前只用「预渲染 wav + playbackRate」的土办法，
      // 结果是长音被跳过（BGM 永远静音）、音色也只有 6 档。
      let RealCtx = null;
      try {
        if (typeof wx !== 'undefined' && typeof wx.createWebAudioContext === 'function') {
          const c = wx.createWebAudioContext();
          // 有的机型/基础库会返回一个残缺对象（没有 createOscillator）——那还不如退回旧方案，
          // 否则游戏一调音频就抛，异常会顺着调用栈把「选塔 → 立誓」整条流程打断。
          if (c && typeof c.createGain === 'function' && typeof c.createOscillator === 'function') RealCtx = c;
        }
      } catch (e) { RealCtx = null; }
      if (RealCtx) {
        // 用 Proxy 兜住每一次调用：原生 WebAudio 在个别机型/基础库上会抛（比如未解锁时
        // createGain 报错），异常会顺着游戏调用栈往上冒，把「选塔 → 立誓」整条流程打断
        // （2026-12-08 真机报障：点开始游戏、选塔，画面回到封面）。这里让它**永不抛**：
        // 出错的调用返回一个哑对象，音效没了但游戏照常走。
        const SAFE = { connect() { return this; }, disconnect() {}, start() {}, stop() {},
          gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
                  setTargetAtTime() {}, cancelScheduledValues() {} },
          frequency: { value: 440, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} },
          type: '', buffer: null, onended: null };
        const safeCtx = new Proxy(RealCtx, {
          get(target, prop) {
            let v;
            try { v = target[prop]; } catch (e) { return SAFE; }
            if (typeof v !== 'function') return v === undefined ? SAFE : v;
            return function () {
              try { return v.apply(target, arguments) || SAFE; } catch (e) { return SAFE; }
            };
          },
        });
        const Ctor = function AudioContextShim() { return safeCtx; };
        Ctor.prototype = Object.create(null);
        windowShim.AudioContext = Ctor;
        windowShim.webkitAudioContext = Ctor;
      } else {
        windowShim.AudioContext = MiniAudioContext;
        windowShim.webkitAudioContext = MiniAudioContext;
      }
      windowShim.Image = makeImage;
    },
    // 音频诊断：真机上看一眼就能判断走的是哪条路（设置面板/探针用）
    audioBackend() {
      try {
        if (typeof wx !== 'undefined' && typeof wx.createWebAudioContext === 'function') return 'webaudio';
      } catch (e) {}
      return 'tones';
    },
    // 主入口自己 new Image() 画图时（立绘/封面）也要走改名表，不能只靠 window.Image 包装
    resolveAsset: (p) => stripVersion(p),
    querySelector(sel, root) { return queryIn(root || documentShim.body, sel); },
    querySelectorAll(sel, root) { const out = []; queryAllIn(root || documentShim.body, sel, out); return out; },
    // 把全部 id 预生成（index.html 的 329 个元素一次性建好）
    preload(ids) { ids.forEach((id) => ensureElem(id)); },
    // 触摸 → 鼠标事件合成
    dispatchPointer(type, x, y) {
      const g = gameScreen();
      const ev = {
        type, clientX: x, clientY: y, pageX: x, pageY: y, button: 0, which: 1,
        target: hitTest(x, y), currentTarget: null,
        preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {},
      };
      // 从最深处命中元素向上冒泡 click/mousedown/mouseup
      const t = ev.target;
      if (t) { t.dispatch(type === 'click' ? 'click' : type, ev); }
      const wl = docListeners['w_' + type]; if (wl) wl.forEach((fn) => { try { fn(ev); } catch (e) {} });
    },
  };

  // 命中检测：按 LAYOUT 表从上往下（后画的说了算），没命中给 body
  function hitTest(x, y) {
    const g = gameScreen();
    // 1) shim 自绘标题帧的按钮区（paintTitle 画的「进入塔门」，落在 #btnNew 上）
    const cx = g.w / 2;
    const bw = 200, bh = 52, by = g.h * 0.72;
    if (Math.abs(x - cx) <= bw / 2 && y >= by && y <= by + bh) {
      return registry.get('btnNew') || documentShim.body;
    }
    // 继续爬塔 / 图鉴 / 设置（纯文字行，热区加宽到 44 高）
    const rows = [['btnContinue', 64], ['btnCodex', 118], ['btnCfg', 172]];
    for (const [id, dy] of rows) {
      const ry = g.h * 0.72 + dy;
      if (Math.abs(x - cx) <= 120 && y >= ry && y <= ry + 44) return registry.get(id) || documentShim.body;
    }
    // 2) LAYOUT 表里的其余已知元素
    for (const id of ['btnDaily', 'btnNewRun']) {
      const L = LAYOUT[id];
      if (!L) continue;
      const el0 = registry.get(id);
      if (!el0) continue;
      const r = el0.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el0;
    }
    return documentShim.body;
  }

  // 挂到全局供 CommonJS 导出使用
  if (typeof globalThis !== 'undefined') globalThis.__TM_SHIM__ = shim;

  return shim;
})();

// CommonJS 导出（小游戏 require 用）
if (typeof module === 'object' && module.exports) {
  // IIFE 没把 shim 挂出来，这里通过 windowShim 引用重建导出面
  module.exports = (function () {
    // 重新执行一次代价高；改为在 IIFE 里挂 globalThis.__TM_SHIM__，这里直接读
    return globalThis.__TM_SHIM__ || null;
  })();
}
