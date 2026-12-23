// The phone page: a CommCare app running in a phone frame, from the app's own definition.
// Taken from the Kangaroo Care Deliver mock (labs workflow 28231) and extended for apps with repeats, menus
// inside menus and Yes / No grids. rutf-phone-apps.ts fills in __PHONE_DATA__ and __PHONE_FORMS__.
function WorkflowUI(props) {
  // ---- Mini XForms engine: XPath subset + model + case processing ----
// Kept framework-free so it can be unit-tested in node and embedded in the labs page.
var CCX = (function () {
  // ---------- tree helpers ----------
  function link(n, p) { n.p = p || null; if (n.c) for (var i = 0; i < n.c.length; i++) link(n.c[i], n); return n; }
  function clone(n) { var o = { n: n.n }; if (n.a) { o.a = {}; for (var k in n.a) o.a[k] = n.a[k]; } if (n.v != null) o.v = n.v; if (n.c) o.c = n.c.map(clone); return o; }
  function doc(root) { return link({ n: '#doc', c: [root] }, null); }
  function attrNode(el, name) { return { attr: true, n: name, p: el }; }
  function strval(node) {
    if (node.attr) return (node.p.a && node.p.a[node.n] != null) ? String(node.p.a[node.n]) : '';
    if (node.c && node.c.length) return node.c.map(strval).join('');
    return node.v != null ? String(node.v) : '';
  }
  function setval(node, v) {
    v = v == null ? '' : String(v);
    if (node.attr) { node.p.a = node.p.a || {}; node.p.a[node.n] = v; } else node.v = v;
  }

  // ---------- tokenizer ----------
  function tokenize(s) {
    var toks = [], i = 0, prev = null;
    function opAllowed() { return prev && (prev.t === 'num' || prev.t === 'str' || prev.t === 'name' || prev.t === 'var' || (prev.t === 'op' && (prev.v === ')' || prev.v === ']' || prev.v === '.' || prev.v === '..' || prev.v === '*'))); }
    while (i < s.length) {
      var ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      var t;
      if (ch === '"' || ch === "'") { var j = s.indexOf(ch, i + 1); if (j < 0) j = s.length; t = { t: 'str', v: s.slice(i + 1, j) }; i = j + 1; }
      else if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(s[i + 1] || ''))) { var m = s.slice(i).match(/^[0-9]*\.?[0-9]+|^[0-9]+/); t = { t: 'num', v: parseFloat(m[0]) }; i += m[0].length; }
      else if (s.substr(i, 2) === '..') { t = { t: 'op', v: '..' }; i += 2; }
      else if (s.substr(i, 2) === '//' ) { t = { t: 'op', v: '//' }; i += 2; }
      else if (s.substr(i, 2) === '!=' || s.substr(i, 2) === '<=' || s.substr(i, 2) === '>=') { t = { t: 'op', v: s.substr(i, 2) }; i += 2; }
      else if ('()[]/@,|=<>+-.$'.indexOf(ch) >= 0) {
        if (ch === '$') { var mv = s.slice(i + 1).match(/^[A-Za-z_][\w\-.]*/); t = { t: 'var', v: mv ? mv[0] : '' }; i += 1 + (mv ? mv[0].length : 0); }
        else { t = { t: 'op', v: ch }; i++; }
      }
      else if (ch === '*') { t = { t: 'op', v: opAllowed() ? 'mul' : '*' }; i++; }
      else if (/[A-Za-z_]/.test(ch)) {
        var mn = s.slice(i).match(/^[A-Za-z_][\w.\-]*(:[A-Za-z_][\w.\-]*)?/); var name = mn[0];
        // a trailing '-' belongs to an operator, not the name
        while (name.length > 1 && name[name.length - 1] === '-') name = name.slice(0, -1);
        i += name.length;
        if (opAllowed() && (name === 'and' || name === 'or' || name === 'div' || name === 'mod')) t = { t: 'op', v: name };
        else t = { t: 'name', v: name };
      }
      else { i++; continue; }
      toks.push(t); prev = t;
    }
    return toks;
  }

  // ---------- parser ----------
  function parse(src) {
    var toks = tokenize(src), pos = 0;
    function peek(o) { var t = toks[pos + (o || 0)]; return t; }
    function isOp(v, o) { var t = peek(o); return t && t.t === 'op' && t.v === v; }
    function eat(v) { if (!isOp(v)) throw new Error('expected ' + v + ' in ' + src); pos++; }
    function bin(next, ops) {
      return function () {
        var l = next();
        while (peek() && peek().t === 'op' && ops.indexOf(peek().v) >= 0) { var op = toks[pos++].v; l = { k: 'bin', op: op, l: l, r: next() }; }
        return l;
      };
    }
    var unary = function () { if (isOp('-')) { pos++; return { k: 'neg', e: unary() }; } return union(); };
    var mul = bin(unary, ['mul', 'div', 'mod']);
    var add = bin(mul, ['+', '-']);
    var rel = bin(add, ['<', '>', '<=', '>=']);
    var eq = bin(rel, ['=', '!=']);
    var and = bin(eq, ['and']);
    var or = bin(and, ['or']);
    function union() { var l = pathExpr(); while (isOp('|')) { pos++; l = { k: 'union', l: l, r: pathExpr() }; } return l; }
    function preds() { var ps = []; while (isOp('[')) { pos++; ps.push(or()); eat(']'); } return ps; }
    function step() {
      if (isOp('.')) { pos++; return { axis: 'self' }; }
      if (isOp('..')) { pos++; return { axis: 'parent' }; }
      var attr = false;
      if (isOp('@')) { pos++; attr = true; }
      var t = toks[pos++]; var name = t && t.t === 'op' && t.v === '*' ? '*' : (t ? t.v : '');
      return { axis: attr ? 'attr' : 'child', name: name, preds: preds() };
    }
    function relPath(steps) { steps.push(step()); while (isOp('/') || isOp('//')) { var d = toks[pos++].v; if (d === '//') steps.push({ axis: 'desc' }); steps.push(step()); } return steps; }
    function startsStep() { var t = peek(); if (!t) return false; if (t.t === 'name') return !isOp('(', 1); return t.t === 'op' && (t.v === '.' || t.v === '..' || t.v === '@' || t.v === '*'); }
    function pathExpr() {
      if (isOp('/')) { pos++; var steps = startsStep() ? relPath([]) : []; return { k: 'path', abs: true, steps: steps }; }
      if (isOp('//')) { pos++; return { k: 'path', abs: true, steps: relPath([{ axis: 'desc' }]) }; }
      if (startsStep()) return { k: 'path', abs: false, steps: relPath([]) };
      var prim = primary(); var ps = preds();
      if (ps.length) prim = { k: 'filter', e: prim, preds: ps };
      if (isOp('/') || isOp('//')) { var d = toks[pos++].v; var st = d === '//' ? [{ axis: 'desc' }] : []; return { k: 'path', base: prim, steps: relPath(st) }; }
      return prim;
    }
    function primary() {
      var t = toks[pos++];
      if (!t) return { k: 'lit', v: '' };
      if (t.t === 'str') return { k: 'lit', v: t.v };
      if (t.t === 'num') return { k: 'lit', v: t.v };
      if (t.t === 'var') return { k: 'var', v: t.v };
      if (t.t === 'op' && t.v === '(') { var e = or(); eat(')'); return e; }
      if (t.t === 'name') { eat('('); var args = []; if (!isOp(')')) { args.push(or()); while (isOp(',')) { pos++; args.push(or()); } } eat(')'); return { k: 'fn', name: t.v, args: args }; }
      return { k: 'lit', v: '' };
    }
    var ast = or();
    return ast;
  }
  var cache = {};
  function compile(src) { if (!(src in cache)) { try { cache[src] = parse(src); } catch (e) { cache[src] = { k: 'err', msg: String(e) }; } } return cache[src]; }

  // ---------- values ----------
  function isNodes(v) { return Array.isArray(v); }
  function unpack(v) { if (isNodes(v)) return v.length ? strval(v[0]) : ''; return v; }
  function pad(n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; }
  function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function toStr(v) {
    v = unpack(v);
    if (v instanceof Date) return v.__dt ? dateStr(v) + 'T' + pad(v.getHours()) + ':' + pad(v.getMinutes()) + ':' + pad(v.getSeconds()) : dateStr(v);
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') { if (isNaN(v)) return 'NaN'; if (Math.round(v) === v) return String(v); return String(Math.round(v * 1e10) / 1e10); }
    return v == null ? '' : String(v);
  }
  var DAY = 86400000;
  function toDays(d) { return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / DAY); }
  function toNum(v) {
    v = unpack(v);
    if (v instanceof Date) return toDays(v);
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'number') return v;
    var s = String(v == null ? '' : v).trim();
    if (s === '') return NaN;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) { var d = toDate(s); return d ? toDays(d) : NaN; }
    var n = Number(s); return n;
  }
  function toBool(v) {
    v = unpack(v);
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0 && !isNaN(v);
    if (v instanceof Date) return true;
    return String(v == null ? '' : v).length > 0;
  }
  function toDate(v) {
    v = unpack(v);
    if (v instanceof Date) return v;
    if (typeof v === 'number') { if (isNaN(v)) return null; var d0 = new Date(v * DAY); return new Date(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate()); }
    var s = String(v || '').trim(); var m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    if (m[4]) d.__dt = true;
    return d;
  }
  function selectedList(v) { var s = toStr(v).trim(); return s ? s.split(/\s+/) : []; }

  function compare(op, a, b) {
    // node-sets are unpacked to a single value (JavaRosa semantics)
    a = unpack(a); b = unpack(b);
    if (op === '=' || op === '!=') {
      var r;
      if (typeof a === 'boolean' || typeof b === 'boolean') r = toBool(a) === toBool(b);
      else if (typeof a === 'number' || typeof b === 'number' || a instanceof Date || b instanceof Date) {
        var x = toNum(a), y = toNum(b);
        if (isNaN(x) || isNaN(y)) r = toStr(a) === toStr(b); else r = Math.abs(x - y) < 1e-9;
      } else r = toStr(a) === toStr(b);
      return op === '=' ? r : !r;
    }
    var na = toNum(a), nb = toNum(b);
    if (isNaN(na) || isNaN(nb)) {
      // JavaRosa compares strings that are both dates by date; otherwise false
      return false;
    }
    if (op === '<') return na < nb; if (op === '>') return na > nb; if (op === '<=') return na <= nb; return na >= nb;
  }

  function fmtDate(d, f) {
    if (!d) return '';
    var mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var monL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return String(f).replace(/%([a-zA-Z])/g, function (_, c) {
      switch (c) {
        case 'Y': return d.getFullYear(); case 'y': return pad(d.getFullYear() % 100);
        case 'm': return pad(d.getMonth() + 1); case 'n': return d.getMonth() + 1;
        case 'd': return pad(d.getDate()); case 'e': return d.getDate();
        case 'b': return mon[d.getMonth()]; case 'B': return monL[d.getMonth()];
        case 'a': return days[d.getDay()]; case 'H': return pad(d.getHours()); case 'M': return pad(d.getMinutes()); case 'S': return pad(d.getSeconds());
        default: return '';
      }
    });
  }
  function uuid() { return 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }); }

  // ---------- evaluator ----------
  // env: {root: docNode, instances: {id: docNode}, vars: {}, current: node}
  function evalPath(ast, ctxNode, env) {
    var nodes;
    if (ast.base) { var b = ev(ast.base, ctxNode, env); nodes = isNodes(b) ? b : []; }
    else if (ast.abs) nodes = [env.root];
    else nodes = ctxNode ? [ctxNode] : [];
    // Inside a repeat, /data/repeat/x means this repeat's own x: follow the context node's ancestors.
    var own = ast.abs ? (ancestorsIn(ctxNode, env.root) || ancestorsIn(env.current, env.root) || []) : [];
    for (var i = 0; i < ast.steps.length; i++) {
      var st = ast.steps[i];
      nodes = applyStep(nodes, st, env);
      if (own.length && nodes.length > 1 && i < ast.steps.length - 1 && st.axis === 'child' && !(st.preds && st.preds.length)) {
        var mine = nodes.filter(function (n) { return own.indexOf(n) >= 0; });
        if (mine.length) nodes = mine;
      }
    }
    return nodes;
  }
  function ancestorsIn(node, root) {
    var out = [], n = node && node.attr ? node.p : node;
    for (; n; n = n.p) { out.push(n); if (n === root) return out; }
    return null;
  }
  function distance(a, b) {
    var p = toStr(a).trim().split(/\s+/).map(Number), q = toStr(b).trim().split(/\s+/).map(Number);
    if (p.length < 2 || q.length < 2 || isNaN(p[0]) || isNaN(q[0])) return -1;
    var r = Math.PI / 180, dy = (q[0] - p[0]) * r, dx = (q[1] - p[1]) * r;
    var h = Math.pow(Math.sin(dy / 2), 2) + Math.cos(p[0] * r) * Math.cos(q[0] * r) * Math.pow(Math.sin(dx / 2), 2);
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  function applyStep(nodes, st, env) {
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (st.axis === 'self') out.push(n);
      else if (st.axis === 'parent') { if (n.p) out.push(n.p); }
      else if (st.axis === 'attr') { if (!n.attr && n.a && (st.name === '*' ? true : n.a[st.name] != null)) { if (st.name === '*') { for (var k in n.a) out.push(attrNode(n, k)); } else out.push(attrNode(n, st.name)); } else if (!n.attr && st.name !== '*' && env.attrAlways) out.push(attrNode(n, st.name)); }
      else if (st.axis === 'desc') { (function rec(x) { out.push(x); (x.c || []).forEach(rec); })(n); }
      else if (n.c) {
        var matched = [];
        for (var j = 0; j < n.c.length; j++) if (st.name === '*' ? n.c[j].n[0] !== '#' : n.c[j].n === st.name) matched.push(n.c[j]);
        out.push.apply(out, filterPreds(matched, st.preds, env));
      }
    }
    if (st.axis === 'attr' && st.preds && st.preds.length) out = filterPreds(out, st.preds, env);
    return out;
  }
  function filterPreds(nodes, preds, env) {
    if (!preds || !preds.length) return nodes;
    for (var p = 0; p < preds.length; p++) {
      var keep = [];
      for (var i = 0; i < nodes.length; i++) {
        var r = ev(preds[p], nodes[i], env, { pos: i + 1, size: nodes.length });
        if (typeof r === 'number' ? r === i + 1 : toBool(r)) keep.push(nodes[i]);
      }
      nodes = keep;
    }
    return nodes;
  }
  function ev(ast, ctx, env, posInfo) {
    switch (ast.k) {
      case 'lit': return ast.v;
      case 'err': return '';
      case 'var': { var vv = env.vars && env.vars[ast.v]; return vv == null ? '' : vv; }
      case 'neg': return -toNum(ev(ast.e, ctx, env));
      case 'path': return evalPath(ast, ctx, env);
      case 'filter': { var b = ev(ast.e, ctx, env); return isNodes(b) ? filterPreds(b, ast.preds, env) : b; }
      case 'union': { var l = ev(ast.l, ctx, env), r = ev(ast.r, ctx, env); return (isNodes(l) ? l : []).concat(isNodes(r) ? r : []); }
      case 'bin': {
        var op = ast.op;
        if (op === 'or') return toBool(ev(ast.l, ctx, env)) || toBool(ev(ast.r, ctx, env));
        if (op === 'and') return toBool(ev(ast.l, ctx, env)) && toBool(ev(ast.r, ctx, env));
        var a = ev(ast.l, ctx, env), c = ev(ast.r, ctx, env);
        if (op === '=' || op === '!=' || op === '<' || op === '>' || op === '<=' || op === '>=') return compare(op, a, c);
        var x = toNum(a), y = toNum(c);
        if (op === '+') return x + y; if (op === '-') return x - y; if (op === 'mul') return x * y; if (op === 'div') return x / y; if (op === 'mod') return x % y;
        return '';
      }
      case 'fn': return callFn(ast, ctx, env, posInfo);
    }
    return '';
  }
  function callFn(ast, ctx, env, posInfo) {
    var name = ast.name, A = ast.args;
    function a(i) { return ev(A[i], ctx, env); }
    function s(i) { return toStr(a(i)); }
    function n(i) { return toNum(a(i)); }
    switch (name) {
      case 'instance': { var id = s(0); var d = env.instances[id]; return d ? [d] : []; }
      case 'current': return env.current ? [env.current] : (ctx ? [ctx] : []);
      case 'position': {
        if (!A.length) return posInfo ? posInfo.pos : 1;
        // position(..) counts a repeat from 0, as CommCare does
        var pn = a(0)[0]; if (!pn || !pn.p) return 0;
        return pn.p.c.filter(function (x) { return x.n === pn.n; }).indexOf(pn);
      }
      case 'distance': return distance(a(0), a(1));
      case 'here': return env.here || '';
      case 'last': return posInfo ? posInfo.size : 1;
      case 'true': return true; case 'false': return false;
      case 'not': return !toBool(a(0));
      case 'boolean': return toBool(a(0));
      case 'boolean-from-string': { var bs = s(0); return bs === 'true' || bs === '1'; }
      case 'if': return toBool(a(0)) ? a(1) : a(2);
      case 'cond': { for (var ci = 0; ci + 1 < A.length; ci += 2) if (toBool(a(ci))) return a(ci + 1); return A.length % 2 ? a(A.length - 1) : ''; }
      case 'coalesce': { for (var k = 0; k < A.length; k++) { var cv = a(k); if (toStr(cv) !== '') return cv; } return ''; }
      case 'count': { var cn = a(0); return isNodes(cn) ? cn.length : 0; }
      case 'sum': { var sn = a(0); if (!isNodes(sn)) return toNum(sn); return sn.reduce(function (t, x) { var v = toNum(strval(x)); return t + (isNaN(v) ? 0 : v); }, 0); }
      case 'concat': { var out = ''; for (var q = 0; q < A.length; q++) { var qv = a(q); out += isNodes(qv) ? qv.map(strval).join('') : toStr(qv); } return out; }
      case 'join': { var sep = s(0), parts = []; for (var w = 1; w < A.length; w++) { var jv = a(w); if (isNodes(jv)) jv.forEach(function (x) { parts.push(strval(x)); }); else parts.push(toStr(jv)); } return parts.join(sep); }
      case 'distinct-values': { var dv = a(0); var list = isNodes(dv) ? dv.map(strval) : selectedList(dv); var seen = {}, res = []; list.forEach(function (x) { if (!seen[x]) { seen[x] = 1; res.push(x); } }); return res.join(' '); }
      case 'selected': return selectedList(a(0)).indexOf(s(1).trim()) >= 0;
      case 'count-selected': return selectedList(a(0)).length;
      case 'selected-at': { var sl = selectedList(a(0)); var ix = n(1); return sl[ix] != null ? sl[ix] : ''; }
      case 'string': return A.length ? s(0) : toStr(ctx ? [ctx] : '');
      case 'string-length': return s(0).length;
      case 'substr': { var str = s(0), st = n(1), en = A.length > 2 ? n(2) : str.length; return str.substring(st, en); }
      case 'substring': { var str2 = s(0), st2 = Math.round(n(1)) - 1, ln = A.length > 2 ? Math.round(n(2)) : str2.length; return str2.substr(Math.max(0, st2), ln); }
      case 'substring-before': { var sb = s(0), sp = s(1), sbi = sb.indexOf(sp); return sbi < 0 ? '' : sb.slice(0, sbi); }
      case 'substring-after': { var sa = s(0), sap = s(1), sai = sa.indexOf(sap); return sai < 0 ? '' : sa.slice(sai + sap.length); }
      case 'contains': return s(0).indexOf(s(1)) >= 0;
      case 'starts-with': return s(0).indexOf(s(1)) === 0;
      case 'ends-with': { var e1 = s(0), e2 = s(1); return e1.slice(e1.length - e2.length) === e2; }
      case 'upper-case': return s(0).toUpperCase();
      case 'lower-case': return s(0).toLowerCase();
      case 'normalize-space': return s(0).replace(/\s+/g, ' ').trim();
      case 'translate': { var ts = s(0), from = s(1), to = s(2), o2 = ''; for (var ti = 0; ti < ts.length; ti++) { var fi = from.indexOf(ts[ti]); o2 += fi < 0 ? ts[ti] : (to[fi] || ''); } return o2; }
      case 'replace': { try { return s(0).replace(new RegExp(s(1), 'g'), s(2)); } catch (e) { return s(0); } }
      case 'regex': { try { return new RegExp(s(1)).test(s(0)); } catch (e) { return false; } }
      case 'number': return n(0);
      case 'int': { var iv = n(0); return isNaN(iv) ? NaN : (iv < 0 ? Math.ceil(iv) : Math.floor(iv)); }
      case 'double': return n(0);
      case 'floor': return Math.floor(n(0));
      case 'ceiling': return Math.ceil(n(0));
      case 'round': { var rv = n(0), dg = A.length > 1 ? n(1) : 0, f = Math.pow(10, dg); return Math.round(rv * f) / f; }
      case 'abs': return Math.abs(n(0));
      case 'pow': return Math.pow(n(0), n(1));
      case 'min': { var mn = []; for (var mi = 0; mi < A.length; mi++) { var mvv = a(mi); if (isNodes(mvv)) mvv.forEach(function (x) { mn.push(toNum(strval(x))); }); else mn.push(toNum(mvv)); } return mn.length ? Math.min.apply(null, mn) : NaN; }
      case 'max': { var mx = []; for (var xi = 0; xi < A.length; xi++) { var xvv = a(xi); if (isNodes(xvv)) xvv.forEach(function (x) { mx.push(toNum(strval(x))); }); else mx.push(toNum(xvv)); } return mx.length ? Math.max.apply(null, mx) : NaN; }
      case 'today': { var t = env.now ? new Date(env.now) : new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); }
      case 'now': { var nw = env.now ? new Date(env.now) : new Date(); nw.__dt = true; return nw; }
      case 'date': { var dd = toDate(a(0)); return dd || ''; }
      case 'date-time': { var dt = toDate(a(0)); if (dt) dt.__dt = true; return dt || ''; }
      case 'decimal-date-time': case 'decimal-date': { var ddt = toDate(a(0)); return ddt ? toDays(ddt) : NaN; }
      case 'format-date': case 'format-date-time': return fmtDate(toDate(a(0)), s(1));
      case 'uuid': return uuid();
      case 'random': return Math.random();
      case 'checklist': return true;
      case 'jr:itext': case 'itext': return env.itext ? (env.itext(s(0)) || '') : '';
      default: return '';
    }
  }

  function evaluate(src, ctx, env) { return ev(compile(src), ctx, env); }
  function evalStr(src, ctx, env) { return toStr(evaluate(src, ctx, env)); }
  function evalBool(src, ctx, env) { return toBool(evaluate(src, ctx, env)); }

  // resolve an absolute model path to one node (creating attr nodes as needed)
  function resolve(env, path) {
    var r = evaluate(path, env.root, Object.assign({}, env, { attrAlways: true }));
    return isNodes(r) && r.length ? r[0] : null;
  }

  // ---------- instances ----------
  function fixtureDoc(tag, rows) {
    return doc({ n: tag + '_list', c: rows.map(function (r) { return { n: tag, c: Object.keys(r).map(function (k) { return { n: k, v: r[k] }; }) }; }) });
  }
  function caseNode(cs) {
    var kids = [];
    Object.keys(cs.props || {}).forEach(function (k) { kids.push({ n: k, v: cs.props[k] }); });
    if (cs.parent) kids.push({ n: 'index', c: [{ n: 'parent', a: { case_type: cs.parentType || '' }, v: cs.parent }] });
    return { n: 'case', a: { case_id: cs.id, case_type: cs.type, status: cs.status || 'open', owner_id: cs.owner || '' }, c: kids };
  }
  function casedbDoc(cases) { return doc({ n: 'casedb', c: cases.map(caseNode) }); }
  function sessionDoc(data, ctx) {
    function kv(o) { return Object.keys(o).map(function (k) { return { n: k, v: o[k] }; }); }
    return doc({ n: 'session', c: [{ n: 'data', c: kv(data) }, { n: 'context', c: kv(ctx) }, { n: 'user', c: [{ n: 'data', c: [{ n: 'commcare_project', v: 'connect-demo' }] }] }] });
  }

  // ---------- form runtime ----------
  // A ref names one place on the form; inside a repeat it carries the turn: /data/child[2]/name.
  function plain(ref) { return ref.replace(/\[\d+\]/g, ''); }
  var ONCE = /\b(random|uuid|now)\(/;
  function Form(def, instances, opts) {
    var self = this;
    this.def = def;
    this.root = doc(clone(def.model));
    this.instances = instances;
    this.env = { root: this.root, instances: instances, now: opts && opts.now, here: opts && opts.here };
    this.binds = def.binds;
    this.calcs = Object.keys(def.binds).filter(function (k) { return def.binds[k].calculate; });
    this.stamp = 1;
    this.repeats = (def.repeats || []).map(function (r) {
      var nd = self.nodes(r.ref)[0], at = nd.p.c.indexOf(nd), mark = { n: '#repeat', p: nd.p };
      nd.p.c[at] = mark;
      return { ref: r.ref, count: r.count, template: nd, mark: mark };
    });
    this.setvalues('xforms-ready', null);
    this.recalc();
  }
  Form.prototype.at = function (nd) { return Object.assign({}, this.env, { current: nd }); };
  Form.prototype.setvalues = function (ev, within) {
    var self = this;
    (this.def.setvalues || []).forEach(function (sv) {
      if (sv.ev !== ev) return;
      self.nodes(sv.ref).forEach(function (nd) {
        if (within && (ancestorsIn(nd, self.root) || []).indexOf(within) < 0) return;
        setval(nd, sv.value ? evalStr(sv.value, nd, self.at(nd)) : '');
      });
    });
  };
  /** Every node a ref names (one, unless it is inside a repeat and says no turn). */
  Form.prototype.nodes = function (ref) {
    var parts = ref.split('/'), list = [this.root];
    for (var i = 1; i < parts.length && list.length; i++) {
      var m = parts[i].match(/^(@?)([^\[]+)(?:\[(\d+)\])?$/), next = [];
      list.forEach(function (n) {
        if (m[1]) { next.push(attrNode(n, m[2])); return; }
        var hit = (n.c || []).filter(function (c) { return c.n === m[2]; });
        if (m[3]) hit = hit.slice(+m[3] - 1, +m[3]);
        next.push.apply(next, hit);
      });
      list = next;
    }
    return list;
  };
  Form.prototype.node = function (ref) { return ref ? this.nodes(ref)[0] || null : null; };
  Form.prototype.get = function (ref) { var nd = this.node(ref); return nd ? strval(nd) : ''; };
  Form.prototype.set = function (ref, v) { var nd = this.node(ref); if (nd) { setval(nd, v); this.recalc(); } };
  Form.prototype.recalc = function () {
    for (var pass = 0; pass < 25; pass++) {
      this.stamp++;
      var changed = this.syncRepeats();
      for (var i = 0; i < this.calcs.length; i++) {
        var expr = this.binds[this.calcs[i]].calculate, list = this.nodes(this.calcs[i]);
        for (var j = 0; j < list.length; j++) {
          var nd = list[j], was = strval(nd), rel = this.isRelevant(nd);
          if (rel && was !== '' && ONCE.test(expr)) continue; // drawn once, not again on every answer
          // a calculated node that is not relevant holds no value, as in CommCare
          var v = rel ? evalStr(expr, nd, this.at(nd)) : '';
          if (was !== v) { setval(nd, v); changed = true; this.stamp++; }
        }
      }
      if (!changed) return;
    }
  };
  Form.prototype.syncRepeats = function () {
    var self = this, changed = false;
    this.repeats.forEach(function (r) {
      var parent = r.mark.p, name = r.template.n;
      var have = parent.c.filter(function (c) { return c.n === name; });
      var want = r.count ? Math.max(0, Math.min(200, toNum(evaluate(r.count, parent, self.at(parent))) || 0)) : 1;
      for (var i = have.length; i < want; i++) {
        var nd = link(clone(r.template), parent);
        parent.c.splice(parent.c.indexOf(r.mark), 0, nd);
        self.setvalues('jr-insert', nd);
        changed = true;
      }
      // answers already given stay when a count falls to 0 (a GPS fix is good enough); fewer children drops the last ones
      if (want > 0 && have.length > want) { have.slice(want).forEach(function (x) { parent.c.splice(parent.c.indexOf(x), 1); }); changed = true; }
    });
    return changed;
  };
  /** The bind path of a node. */
  function pathOf(nd) { var p = nd.attr ? '/@' + nd.n : ''; for (var n = nd.attr ? nd.p : nd; n && n.n !== '#doc'; n = n.p) p = '/' + n.n + p; return p; }
  Form.prototype.isRelevant = function (nd) {
    // a node is relevant when it and everything it sits in are relevant
    if (!nd || nd.n === '#doc') return true;
    if (nd.rs === this.stamp) return nd.rv;
    var b = this.binds[pathOf(nd)];
    var v = this.isRelevant(nd.p) && !(b && b.relevant && !evalBool(b.relevant, nd, this.at(nd)));
    nd.rs = this.stamp; nd.rv = v;
    return v;
  };
  Form.prototype.bind = function (ref) { return this.binds[plain(ref)] || {}; };
  Form.prototype.relevant = function (ref) { return this.isRelevant(this.node(ref)); };
  Form.prototype.required = function (ref) { var b = this.bind(ref), nd = this.node(ref); return !!b.required && evalBool(b.required, nd, this.at(nd)); };
  Form.prototype.constraintOk = function (ref, always) {
    var b = this.bind(ref), nd = this.node(ref);
    if (!b.constraint || !nd || (!always && strval(nd) === '')) return true;
    return evalBool(b.constraint, nd, this.at(nd));
  };
  Form.prototype.text = function (tpl, ref) {
    if (!tpl) return '';
    var self = this, nd = ref ? this.node(ref) : this.root;
    return String(tpl).replace(/\u0001([^\u0002]*)\u0002/g, function (_, x) { return evalStr(x, nd, self.at(nd)); });
  };
  Form.prototype.itemset = function (spec, ref) {
    var nd = this.node(ref), env = this.at(nd), rows = evaluate(spec.nodeset, nd, env);
    if (!isNodes(rows)) return [];
    return rows.map(function (r) { return { v: evalStr(spec.value || '.', r, env), text: evalStr(spec.label || '.', r, env) }; });
  };
  // collect case blocks for submission
  Form.prototype.caseBlocks = function () {
    var out = [], self = this;
    (function walk(n) {
      if (n.n === 'case' && n.a && n.a.case_id != null) {
        if (!self.isRelevant(n)) return;
        var blk = { id: n.a.case_id, create: null, update: {}, close: false, index: {} };
        (n.c || []).forEach(function (c) {
          if (!self.isRelevant(c)) return;
          if (c.n === 'create') { blk.create = {}; (c.c || []).forEach(function (x) { blk.create[x.n] = strval(x); }); }
          else if (c.n === 'update') (c.c || []).forEach(function (x) { if (self.isRelevant(x)) blk.update[x.n] = strval(x); });
          else if (c.n === 'close') blk.close = true;
          else if (c.n === 'index') (c.c || []).forEach(function (x) { blk.index[x.n] = { id: strval(x), type: x.a && x.a.case_type }; });
        });
        if (blk.id) out.push(blk); return;
      }
      (n.c || []).forEach(walk);
    })(this.root);
    return out;
  };

  // ---------- screens ----------
  // One screen per top-level control, or per field-list group; other groups only add a header.
  // Worked out again after every answer, because an answer can add a turn of a repeat.
  Form.prototype.screens = function () {
    var self = this, out = [];
    function sub(ref, turns) {
      if (!ref) return ref;
      for (var i = turns.length - 1; i >= 0; i--) if (ref === turns[i].ref || ref.indexOf(turns[i].ref + '/') === 0) return turns[i].at + ref.slice(turns[i].ref.length);
      return ref;
    }
    function eachTurn(n, turns, fn) {
      if (n.k !== 'repeat') { fn(turns); return; }
      var at = sub(n.ref, turns), count = self.nodes(at).length;
      for (var i = 1; i <= count; i++) fn(turns.concat([{ ref: n.ref, at: at + '[' + i + ']' }]));
    }
    function has(l) { return l && (l.text || l.image); }
    function flat(ns, turns, ctrls) {
      ns.forEach(function (x) {
        if (x.k === 'group' || x.k === 'repeat') eachTurn(x, turns, function (t) {
          if (has(x.label)) ctrls.push({ k: 'heading', ref: sub(x.ref, t), label: x.label });
          flat(x.c || [], t, ctrls);
        });
        else ctrls.push(Object.assign({}, x, { ref: sub(x.ref, turns) }));
      });
      return ctrls;
    }
    (function walk(ns, hdrs, turns) {
      ns.forEach(function (n) {
        if (n.k !== 'group' && n.k !== 'repeat') { var r = sub(n.ref, turns); out.push({ key: r, ref: r, hdrs: hdrs, ctrls: [Object.assign({}, n, { ref: r })] }); return; }
        eachTurn(n, turns, function (t) {
          var ref = sub(n.ref, t), h = has(n.label) ? hdrs.concat([{ text: n.label.text, ref: ref }]) : hdrs;
          if (n.app === 'field-list') out.push({ key: ref, ref: ref, hdrs: h, ctrls: flat(n.c || [], t, []) });
          else walk(n.c || [], h, t);
        });
      });
    })(this.def.body, [], []);
    return out;
  };
  Form.prototype.shown = function (ctrl) {
    if (!ctrl.ref || !this.relevant(ctrl.ref)) return false;
    var said = ctrl.label && (ctrl.label.text || ctrl.label.image);
    if (ctrl.k === 'trigger' && !said) return false;
    if (ctrl.k === 'input' && !said && !this.bind(ctrl.ref).type) return false;
    return true;
  };
  Form.prototype.visible = function (screen) {
    if (screen.ref && !this.relevant(screen.ref)) return [];
    var self = this, vis = screen.ctrls.filter(function (c) { return self.shown(c); });
    return vis.some(function (c) { return c.k !== 'heading'; }) ? vis : [];
  };

  return {
    compile: compile, evaluate: evaluate, evalStr: evalStr, evalBool: evalBool, toStr: toStr,
    doc: doc, link: link, strval: strval, fixtureDoc: fixtureDoc, casedbDoc: casedbDoc, sessionDoc: sessionDoc,
    Form: Form, uuid: uuid, dateStr: dateStr
  };
})();


  // Filled in by rutf-phone-apps.ts from the app's own .ccz: {title, subtitle, suite, seed, fixtures, images, photos, job, here}.
  var DATA = __PHONE_DATA__;
  var FORMS_GZ = '__PHONE_FORMS__';
  var SUITE = DATA.suite, SEED = DATA.seed, IMG = DATA.images, CARD = { title: DATA.title, subtitle: DATA.subtitle };

  var C = {
    status: '#022A5C', bar: '#6072D1', band: '#3B45C8', track: '#252C80',
    bg: '#F2F2F1', ink: '#1F1F1F', muted: '#6B6B6B', line: '#E4E4E4',
    green: '#6AB84C', orange: '#FB9606', blue: '#6072D1', blueDark: '#3E4DB3',
    dark: '#363636', darker: '#1E1E1E', bad: '#C62828', caution: '#E65100'
  };

  // ---------- state ----------
  var _f = React.useState(null); var ALL_FORMS = _f[0], setForms = _f[1];
  var FORMS = ALL_FORMS;
  var _w = React.useState({}); var done = _w[0], setDone = _w[1];
  var _c = React.useState(function () { return seedCases(); }); var cases = _c[0], setCases = _c[1];
  var _s = React.useState({ view: 'home' }); var st = _s[0], setSt = _s[1];
  var _t = React.useState(null); var toast = _t[0], setToast = _t[1];
  var _r = React.useState(0); var tick = _r[0], setTick = _r[1];
  var _q = React.useState(''); var query = _q[0], setQuery = _q[1];
  var _e = React.useState({}); var errs = _e[0], setErrs = _e[1];
  var formRef = React.useRef(null);

  React.useEffect(function () {
    var bin = Uint8Array.from(atob(FORMS_GZ), function (ch) { return ch.charCodeAt(0); });
    var reader = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    var chunks = [];
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) { setForms(JSON.parse(new TextDecoder().decode(concat(chunks)))); return; }
        chunks.push(r.value); return pump();
      });
    }
    function concat(list) { var n = 0; list.forEach(function (c) { n += c.length; }); var out = new Uint8Array(n), o = 0; list.forEach(function (c) { out.set(c, o); o += c.length; }); return out; }
    pump();
  }, []);

  function seedCases() {
    function day(off) { var d = new Date(); d.setDate(d.getDate() + off); return CCX.dateStr(d); }
    return SEED.cases.map(function (c) {
      var p = {}; Object.keys(c.props).forEach(function (k) { var v = c.props[k]; p[k] = /^@-?\d+$/.test(v) ? day(+v.slice(1)) : v; });
      return { id: c.id, type: c.type, status: 'open', parent: c.parent, parentType: c.parentType, owner: SEED.user.id, props: p };
    });
  }
  function flash(msg) { setToast(msg); setTimeout(function () { setToast(null); }, 2200); }
  function go(next) { setErrs({}); setQuery(''); setSt(next); }
  function casedb() { return CCX.casedbDoc(cases); }
  function sessionCtx() { return { userid: SEED.user.id, username: SEED.user.username, deviceid: 'demo-device', appversion: 'CommCare 2.55', applanguage: 'en' }; }
  function suiteEnv(data) {
    return { here: DATA.here, root: CCX.doc({ n: 'data' }), instances: { casedb: casedb(), commcaresession: CCX.sessionDoc(data || {}, sessionCtx()) } };
  }
  function img(path) { if (!path) return null; var b = String(path).split('/').pop(); return IMG[b] || null; }

  // ---------- markdown ----------
  function inline(text, key) {
    // bold with italics inside it (**in *7* days**) is one bold run
    text = String(text).replace(/\*\*([^*\s][^*\n]*)\*([^*\n]+)\*([^*\n]*)\*\*/g, '**$1$2$3**');
    var parts = String(text).split(/(\*\*\*[^*]+\*\*\*|\*\*[^*]*\*\*|\*[^*\s][^*]*\*)/g);
    return parts.map(function (p, i) {
      if (/^\*\*\*[^*]+\*\*\*$/.test(p)) return <strong key={key + '-' + i}><em>{p.slice(3, -3)}</em></strong>;
      if (/^\*\*[^*]*\*\*$/.test(p)) return <strong key={key + '-' + i}>{p.slice(2, -2)}</strong>;
      if (/^\*[^*]+\*$/.test(p)) return <em key={key + '-' + i}>{p.slice(1, -1)}</em>;
      return <span key={key + '-' + i}>{p}</span>;
    });
  }
  function md(text, size, prefix) {
    if (!text) return null;
    var lines = String(text).split('\n'), out = [], list = null, k = 0;
    function pre() { var x = prefix; prefix = null; return x || null; }
    function flush() { if (list) { out.push(list.ordered ? <ol key={'l' + k++} start={list.start} style={{ margin: '2px 0 8px', paddingLeft: 24, listStyleType: 'decimal' }}>{list.items}</ol> : <ul key={'l' + k++} style={{ margin: '2px 0 8px', paddingLeft: 22, listStyleType: 'disc', fontSize: Math.min(size || 17, 15) }}>{list.items}</ul>); list = null; } }
    var table = null, quote = null;
    function cells(line) { return line.replace(/^\||\|$/g, '').split('|').map(function (x) { return x.trim(); }); }
    function flushTable() {
      if (!table) return;
      var rows = table; table = null;
      out.push(<table key={'t' + k++} style={{ width: '100%', borderCollapse: 'collapse', margin: '4px 0 10px', fontSize: 15 }}><tbody>{rows.map(function (r, i) {
        return <tr key={i}>{r.map(function (c, j) { return <td key={j} style={{ border: '1px solid #D9DCE6', padding: '7px 9px', background: i ? '#fff' : '#EEF0FB', fontWeight: i ? 400 : 700, verticalAlign: 'top' }}>{inline(c, 't' + k + '-' + i + '-' + j)}</td>; })}</tr>;
      })}</tbody></table>);
    }
    function flushQuote() {
      if (!quote) return;
      var q = quote; quote = null;
      if (!q.some(Boolean)) return;
      out.push(<div key={'q' + k++} style={{ borderLeft: '4px solid #C9CEEA', background: '#F6F7FC', padding: '8px 12px', margin: '2px 0 10px', borderRadius: '0 4px 4px 0' }}>{q.map(function (l, i) { return <div key={i} style={{ minHeight: l ? 0 : 8 }}>{inline(l.replace(/^#{1,6}\s+/, ''), 'q' + k + '-' + i)}</div>; })}</div>);
    }
    lines.concat(['']).forEach(function (raw) {
      var line = raw.trim(), m;
      if (line[0] !== '|') flushTable();
      if (line[0] !== '>') flushQuote();
      if (line[0] === '|') { flush(); if (!/^[|\s:-]+$/.test(line)) (table = table || []).push(cells(line)); return; }
      if (line[0] === '>') { flush(); (quote = quote || []).push(line.replace(/^>\s?/, '')); return; }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) { flush(); out.push(<div key={'r' + k++} style={{ borderTop: '1px solid ' + C.line, margin: '8px 0 10px' }} />); return; }
      if (!line) { flush(); return; }
      if ((m = line.match(/^(#{1,6})\s+(?:#+\s+)?(.*)$/))) { flush(); out.push(<div key={'h' + k++} style={{ fontSize: m[1].length <= 3 ? 20 : 18, fontWeight: 600, margin: '2px 0 8px', lineHeight: 1.25 }}>{pre()}{inline(m[2], 'h' + k)}</div>); return; }
      if ((m = line.match(/^[-*]\s+(.*)$/))) { if (!list || list.ordered) { flush(); list = { ordered: false, items: [] }; } list.items.push(<li key={'i' + k++} style={{ marginBottom: 3 }}>{pre()}{inline(m[1], 'i' + k)}</li>); return; }
      if ((m = line.match(/^(\d+)\.\s+(.*)$/))) { if (!list || !list.ordered) { flush(); list = { ordered: true, start: parseInt(m[1], 10), items: [] }; } list.items.push(<li key={'i' + k++} style={{ marginBottom: 3 }}>{inline(m[2], 'i' + k)}</li>); return; }
      flush(); out.push(<p key={'p' + k++} style={{ margin: '0 0 8px' }}>{pre()}{inline(line, 'p' + k)}</p>);
    });
    flush();
    return <div style={{ fontSize: size || 17, lineHeight: 1.4, color: C.ink }}>{out}</div>;
  }

  // ---------- icons ----------
  function Ico(name, size) {
    var s = size || 22, p = { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
    if (name === 'menu') return <svg {...p}><path d="M3 6h18M3 12h18M3 18h18" /></svg>;
    if (name === 'back') return <svg {...p}><path d="M19 12H5M11 18l-6-6 6-6" /></svg>;
    if (name === 'dots') return <svg {...p}><circle cx="12" cy="5" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="12" cy="19" r="1" /></svg>;
    if (name === 'left') return <svg {...p}><path d="M15 18l-6-6 6-6" /></svg>;
    if (name === 'right') return <svg {...p}><path d="M9 18l6-6-6-6" /></svg>;
    if (name === 'check') return <svg {...p} strokeWidth={3}><path d="M5 12l5 5L20 7" /></svg>;
    if (name === 'search') return <svg {...p}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>;
    if (name === 'pen') return <svg {...p} strokeWidth={2.4}><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" /><path d="M17.5 2.5a2.1 2.1 0 0 1 3 3L12 14l-4 1 1-4z" /></svg>;
    if (name === 'job') return <svg {...p} strokeWidth={2.4}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4" /><path d="M14 3l5 5h-5z" /><circle cx="17" cy="17" r="4" /><path d="M17 16v3" /></svg>;
    if (name === 'sync') return <svg {...p} strokeWidth={2.4}><path d="M5 5a9 9 0 0 0 0 12M19 5a9 9 0 0 1 0 12M8.5 8a4.5 4.5 0 0 0 0 6M15.5 8a4.5 4.5 0 0 1 0 6" /><path d="M12 11l-4 10M12 11l4 10M9.5 17h5" /></svg>;
    if (name === 'out') return <svg {...p} strokeWidth={2.4}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>;
    if (name === 'camera') return <svg {...p}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>;
    if (name === 'image') return <svg {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 17l-5-5-9 8" /></svg>;
    if (name === 'pin') return <svg {...p}><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>;
    return null;
  }
  function btnReset(extra) {
    var b = { background: 'none', border: 'none', padding: 0, margin: 0, cursor: 'pointer', outline: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', font: 'inherit' };
    for (var k in extra) b[k] = extra[k];
    return b;
  }

  // ---------- chrome ----------
  function StatusBar() {
    return (
      <div style={{ background: C.status, color: '#fff', height: 28, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px', fontSize: 13, flex: '0 0 auto' }}>
        <span>9:41</span>
        <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <svg width="14" height="12" viewBox="0 0 14 12"><path d="M7 11L0 3a10 10 0 0 1 14 0z" fill="#fff" /></svg>
          <svg width="12" height="12" viewBox="0 0 12 12"><path d="M12 0v12H0z" fill="#fff" /></svg>
          <svg width="8" height="13" viewBox="0 0 8 13"><rect x="0" y="1" width="8" height="12" rx="1.5" fill="#fff" /><rect x="2.5" y="0" width="3" height="2" fill="#fff" /></svg>
        </span>
      </div>
    );
  }
  function AppBar(title, onBack) {
    return (
      <div style={{ background: C.bar, color: '#fff', height: 56, display: 'flex', alignItems: 'center', padding: '0 6px', boxShadow: '0 2px 4px rgba(0,0,0,.18)', position: 'relative', zIndex: 2, flex: '0 0 auto' }}>
        <button onClick={onBack} style={btnReset({ width: 44, height: 44, color: '#fff' })}>{Ico(onBack ? 'back' : 'menu')}</button>
        <div style={{ flex: 1, fontSize: 20, marginLeft: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
        <span style={{ width: 36, display: 'flex', justifyContent: 'center' }}>{Ico('dots')}</span>
      </div>
    );
  }

  // ---------- home ----------
  function Home() {
    function Tile(color, foot, icon, label, sub, onClick) {
      return (
        <button onClick={onClick} style={btnReset({ background: color, color: '#fff', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start', boxShadow: '0 1px 3px rgba(0,0,0,.25)', minHeight: 150 })}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '12px 6px 8px' }}>
            {Ico(icon, 50)}
            <div style={{ fontSize: 17, marginTop: 8 }}>{label}</div>
          </div>
          {sub ? <div style={{ background: foot, fontSize: 13, padding: '8px 10px', textAlign: 'left', lineHeight: 1.3 }}>{sub}</div> : null}
        </button>
      );
    }
    return (
      <div style={{ flex: 1, background: C.bg, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        {AppBar(SUITE.app, null)}
        <div style={{ background: '#fff', borderRadius: 14, margin: '12px 12px 4px', padding: '12px 14px', boxShadow: '0 1px 4px rgba(0,0,0,.12)' }}>
          <div style={{ fontWeight: 700, fontSize: 15, color: '#111' }}>{CARD.title}</div>
          <div style={{ fontSize: 12.5, color: C.muted, fontWeight: 600, marginTop: 4 }}>{CARD.subtitle}</div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', padding: '14px 0 12px' }}>
          {IMG['hq_logo_android_home.png'] ? <img src={IMG['hq_logo_android_home.png']} alt="" style={{ height: 50 }} /> : null}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: '0 10px 14px' }}>
          {Tile(C.green, null, 'pen', 'Start', null, function () { openMenu('root', {}, { view: 'home' }); })}
          {Tile(C.orange, null, 'job', 'View Job Status', null, function () { go({ view: 'job' }); })}
          {Tile(C.blue, C.blueDark, 'sync', 'Sync with Server', 'You last synced with the server: 9:40 AM', function () { flash('Sync complete'); })}
          {Tile(C.dark, C.darker, 'out', 'Log out of CommCare', 'Logged in: ' + SEED.user.username, function () {})}
        </div>
      </div>
    );
  }

  // ---------- menus ----------
  function Grid(title, items, onBack) {
    return (
      <div style={{ flex: 1, background: C.bg, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {AppBar(title, onBack)}
        <div style={{ overflowY: 'auto', display: 'grid', gridTemplateColumns: '1fr 1fr', rowGap: 18, padding: '22px 8px', alignContent: 'start' }}>
          {items.map(function (it, i) {
            return (
              <button key={i} onClick={it.onClick} style={btnReset({ flexDirection: 'column', justifyContent: 'flex-start' })}>
                <div style={{ position: 'relative', width: 104, height: 104, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {it.done ? <span style={{ position: 'absolute', right: 0, top: 0, width: 26, height: 26, borderRadius: 13, background: C.green, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{Ico('check', 16)}</span> : null}
                  {img(it.icon) ? <img src={img(it.icon)} alt="" style={{ width: 96, height: 96, objectFit: 'contain' }} /> : null}
                </div>
                <div style={{ fontSize: 15.5, color: C.ink, marginTop: 10, padding: '0 6px', textAlign: 'center', lineHeight: 1.25 }}>{it.label}</div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  // Menus, the way CommCare walks them: a menu's own forms, then the menus inside it. When everything in a
  // menu needs the same record first, its list comes before the menu.
  function menusById(id) { return SUITE.menus.filter(function (m) { return m.id === id; }); }
  function menuName(id) { var m = menusById(id)[0]; return id === 'root' ? SUITE.app : (m && m.name) || SUITE.app; }
  function may(rel, env) { return !rel || CCX.evalBool(rel, null, env); }
  function needed(entryId, data) { var e = SUITE.entries[entryId]; return e.datums.filter(function (d) { return d.nodeset && !data[d.id]; })[0] || null; }
  function menuItems(id, data) {
    var env = suiteEnv(data), items = [], seen = {};
    SUITE.menus.forEach(function (m) {
      if (m.id === id) {
        if (may(m.relevant, env)) m.cmds.forEach(function (c) { if (may(c.relevant, env)) items.push({ entry: c.id }); });
        return;
      }
      if (m.id === 'root' || seen[m.id] || (m.root || 'root') !== id || !may(m.relevant, env)) return;
      // a menu whose every form is switched off is not drawn
      var all = menusById(m.id), kids = SUITE.menus.some(function (x) { return x.root === m.id; });
      if (!kids && !all.some(function (x) { return x.cmds.some(function (c) { return !/^1\s*=\s*2$/.test(c.relevant || ''); }); })) return;
      seen[m.id] = 1; items.push({ menu: m.id });
    });
    return items;
  }
  function openMenu(id, data, back) {
    if (id !== 'root') {
      var cmds = menusById(id).reduce(function (l, m) { return l.concat(m.cmds); }, []).map(function (c) { return c.id; });
      var d = cmds.length ? needed(cmds[0], data) : null;
      if (d && cmds.every(function (c) { var x = needed(c, data); return x && x.id === d.id && x.nodeset === d.nodeset; })) { go({ view: 'cases', cmd: cmds[0], menu: id, data: data, back: back }); return; }
    }
    go({ view: 'menu', menu: id, data: data, back: back });
  }
  function openEntry(id, data, back, menu) {
    if (needed(id, data)) go({ view: 'cases', cmd: id, menu: menu, entry: id, data: data, back: back });
    else startForm(id, data, back);
  }
  function MenuScreen() {
    var data = st.data || {}, here = st;
    var items = menuItems(st.menu, data).map(function (it) {
      if (it.menu) { var m = menusById(it.menu).filter(function (x) { return x.icon; })[0] || menusById(it.menu)[0]; return { label: m.name, icon: m.icon, onClick: function () { openMenu(it.menu, data, here); } }; }
      var e = SUITE.entries[it.entry];
      return { label: e.name, icon: e.icon, done: DATA.job && DATA.job.learn && done[it.entry], onClick: function () { openEntry(it.entry, data, here, st.menu); } };
    });
    return Grid(menuName(st.menu), items, function () { go(here.back || { view: 'home' }); });
  }

  // ---------- case list ----------
  function CaseList() {
    var d = needed(st.cmd, st.data), det = SUITE.details[d.detail], here = st;
    var env = suiteEnv(st.data), cols = det.cols.filter(function (c) { return !c.hidden; });
    var rows = CCX.evaluate(d.nodeset, null, env);
    rows = Array.isArray(rows) ? rows : [];
    var sorts = det.cols.filter(function (c) { return c.sort && c.sort.order; }).sort(function (a, b) { return a.sort.order - b.sort.order; });
    if (!sorts.length) sorts = det.cols.filter(function (c) { return c.sort; }).slice(0, 1);
    var data = rows.map(function (node) {
      var at = Object.assign({}, env, { current: node });
      return {
        id: CCX.strval({ attr: true, n: 'case_id', p: node }),
        vals: cols.map(function (col) { return CCX.evalStr(col.expr, node, at); }),
        keys: sorts.map(function (c) { return CCX.evalStr(c.sort.expr, node, at); })
      };
    });
    data.sort(function (a, b) {
      for (var i = 0; i < sorts.length; i++) {
        var s = sorts[i].sort, x = a.keys[i], y = b.keys[i]; if (x === y) continue;
        if (x === '' || y === '') return (x === '') === (s.blanks === 'last') ? 1 : -1;
        var n = s.type === 'double' || s.type === 'int' ? Number(x) - Number(y) : (x < y ? -1 : 1);
        return s.dir === 'descending' ? -n : n;
      }
      return 0;
    });
    var q = query.trim().toLowerCase();
    if (q) data = data.filter(function (r) { return r.vals.join(' ').toLowerCase().indexOf(q) >= 0; });
    var title = st.entry ? SUITE.entries[st.entry].name : menuName(st.menu);
    function pick(id) {
      var conf = d.confirm && SUITE.details[d.confirm];
      if (conf && (conf.tabs.length || conf.cols.length)) go({ view: 'detail', confirm: d.confirm, datum: d.id, caseId: id, tab: 0, title: title, list: here });
      else chose(here, d.id, id, here);
    }
    return (
      <div style={{ flex: 1, background: '#fff', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {AppBar(title, function () { go(st.back || { view: 'home' }); })}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderBottom: '1px solid ' + C.line, color: C.muted, flex: '0 0 auto' }}>
          {Ico('search', 20)}
          <input value={query} onChange={function (e) { setQuery(e.target.value); }} placeholder="Search" style={{ flex: 1, border: 'none', outline: 'none', fontSize: 16, padding: '6px 0', background: 'transparent', color: C.ink }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(' + cols.length + ', 1fr)', gap: 6, padding: '9px 12px', background: C.band, fontSize: 13, fontWeight: 700, color: '#fff', flex: '0 0 auto' }}>
          {cols.map(function (c, i) { return <div key={i}>{c.header}</div>; })}
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {data.map(function (r) {
            return (
              <button key={r.id} onClick={function () { pick(r.id); }} style={btnReset({ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(' + cols.length + ', 1fr)', gap: 6, padding: '14px 12px', borderBottom: '1px solid ' + C.line, textAlign: 'left', alignItems: 'start', fontSize: 15, color: C.ink })}>
                {r.vals.map(function (v, i) { return <div key={i} style={{ wordBreak: 'break-word', lineHeight: 1.3 }}>{v}</div>; })}
              </button>
            );
          })}
          {!data.length ? <div style={{ padding: 20, color: C.muted, fontSize: 15, textAlign: 'center' }}>List is empty.</div> : null}
        </div>
        {det.action && may(det.action.relevant, env) ? (
          <button onClick={function () { follow(det.action.steps, env, here); }} style={btnReset({ background: C.band, color: '#fff', height: 52, fontSize: 16, flex: '0 0 auto', width: '100%' })}>{det.action.label}</button>
        ) : null}
      </div>
    );
  }

  // A record was chosen: go on to whatever the menu or form still needs.
  function chose(list, datum, id, back) {
    var nd = Object.assign({}, list.data); nd[datum] = id;
    if (list.entry) openEntry(list.entry, nd, back, list.menu); else openMenu(list.menu, nd, back);
  }
  // Follow the app's own navigation steps: commands to open, records to carry.
  function follow(steps, env, back, newCases) {
    var data = {}, last = null;
    steps.forEach(function (s) { if (s.command) last = CCX.evalStr(s.command, null, env); else data[s.datum] = CCX.evalStr(s.value, null, env); });
    if (SUITE.entries[last]) { if (needed(last, data)) openEntry(last, data, back); else startFormWith(last, data, back, newCases); }
    else openMenu(last || 'root', data, back);
  }

  // ---------- case detail ----------
  function CaseDetail() {
    var det = SUITE.details[st.confirm];
    var tabs = det.tabs.length ? det.tabs : [{ title: '', cols: det.cols }];
    var env = suiteEnv(st.list.data);
    var nodes = CCX.evaluate("instance('casedb')/casedb/case[@case_id = '" + st.caseId + "']", null, env);
    var node = Array.isArray(nodes) && nodes[0];
    var tab = tabs[st.tab || 0];
    var rows = tab.cols.filter(function (c) { return !c.hidden; }).map(function (c) { return { h: c.header, v: node ? CCX.evalStr(c.expr, node, Object.assign({}, env, { current: node })).trim() : '', form: c.form }; }).filter(function (r) { return r.v !== ''; });
    var title = st.title, list = st.list;
    function cont() { chose(list, st.datum, st.caseId, st); }
    return (
      <div style={{ flex: 1, background: '#fff', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {AppBar(title, function () { go(list); })}
        {tabs.length > 1 ? (
          <div style={{ display: 'flex', background: '#fff', borderBottom: '1px solid ' + C.line, flex: '0 0 auto', overflowX: 'auto' }}>
            {tabs.map(function (tb, i) {
              var on = i === (st.tab || 0);
              return <button key={i} onClick={function () { setSt(Object.assign({}, st, { tab: i })); }} style={btnReset({ flex: '1 0 auto', padding: '12px 10px', fontSize: 13.5, fontWeight: 700, color: on ? C.band : C.muted, borderBottom: '3px solid ' + (on ? C.band : 'transparent'), textTransform: 'uppercase', letterSpacing: 0.3, lineHeight: 1.2 })}>{tb.title}</button>;
            })}
          </div>
        ) : null}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {rows.map(function (r, i) {
            return (
              <div key={i} style={{ padding: '10px 16px', borderBottom: '1px solid ' + C.line, background: i % 2 ? '#FAFAFA' : '#fff' }}>
                <div style={{ fontSize: 13, color: C.muted, marginBottom: 3 }}>{r.h}</div>
                <div style={{ fontSize: 16.5, color: C.ink, display: 'flex', alignItems: 'center', gap: 8 }}>{r.v}{r.form === 'phone' ? <span style={{ color: C.bar }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" /></svg></span> : null}</div>
              </div>
            );
          })}
        </div>
        <button onClick={cont} style={btnReset({ background: C.band, color: '#fff', height: 52, fontSize: 16, flex: '0 0 auto', width: '100%' })}>Continue</button>
      </div>
    );
  }

  // ---------- forms ----------
  function startForm(entryId, data, back) { startFormWith(entryId, data, back, null); }
  function startFormWith(entryId, data, back, caseOverride) {
    var e = SUITE.entries[entryId];
    var useCases = caseOverride || cases;
    var key = Object.keys(FORMS).filter(function (k) { return FORMS[k].xmlns === e.form; })[0];
    var def = FORMS[key];
    var sess = {}; for (var k in data) sess[k] = data[k];
    e.datums.forEach(function (d) {
      if (sess[d.id]) return;
      if (d.id === 'usercase_id') { var u = useCases.filter(function (c) { return c.type === 'commcare-user'; })[0]; sess[d.id] = u ? u.id : ''; }
      else if (!d.nodeset) sess[d.id] = CCX.uuid();
    });
    var inst = {};
    Object.keys(def.others).forEach(function (id) {
      var src = def.others[id];
      if (src.indexOf('casedb') >= 0) inst[id] = CCX.casedbDoc(useCases);
      else if (src.indexOf('session') >= 0) inst[id] = CCX.sessionDoc(sess, sessionCtx());
      else { var tag = src.split(':').pop(); inst[id] = CCX.fixtureDoc(tag, DATA.fixtures[tag] || []); }
    });
    var fm = new CCX.Form(def, inst, { here: DATA.here });
    formRef.current = { fm: fm, key: key, screens: fm.screens(), name: e.name, back: back || { view: 'home' }, entry: entryId, sess: sess };
    var first = nextScreen(-1);
    go({ view: 'form', idx: first < 0 ? 0 : first });
  }
  function nextScreen(from) {
    var f = formRef.current;
    for (var i = from + 1; i < f.screens.length; i++) if (f.fm.visible(f.screens[i]).length) return i;
    return -1;
  }
  function prevScreen(from) {
    var f = formRef.current;
    for (var i = from - 1; i >= 0; i--) if (f.fm.visible(f.screens[i]).length) return i;
    return -1;
  }
  function submit() {
    var f = formRef.current, blocks = f.fm.caseBlocks();
    var mark = {}; mark[f.entry] = true;
    var score = f.fm.get('/data/score'); if (score !== '') mark.score = Math.round(Number(score));
    if (score === '' || mark.score >= ((DATA.job || {}).pass || 0)) setDone(Object.assign({}, done, mark)); else setDone(Object.assign({}, done, { score: mark.score }));
    var next = cases.map(function (c) { return { id: c.id, type: c.type, status: c.status, parent: c.parent, parentType: c.parentType, owner: c.owner, props: Object.assign({}, c.props) }; });
    blocks.forEach(function (b) {
      var c = next.filter(function (x) { return x.id === b.id; })[0];
      if (!c && b.create) { c = { id: b.id, type: b.create.case_type, status: 'open', owner: b.create.owner_id, props: { case_name: b.create.case_name } }; next.push(c); }
      if (!c) return;
      if (b.create && b.create.case_name) c.props.case_name = b.create.case_name;
      Object.keys(b.update).forEach(function (k) { c.props[k] = b.update[k]; });
      if (b.index.parent) { c.parent = b.index.parent.id; c.parentType = b.index.parent.type; }
      if (b.close) c.status = 'closed';
    });
    setCases(next);
    formRef.current = null;
    flash('Form successfully saved!');
    afterForm(f, next);
  }

  // End-of-form navigation: the app's own form links (suite <stack>), evaluated against the updated cases.
  function afterForm(f, newCases) {
    var e = SUITE.entries[f.entry], root = { view: 'menu', menu: 'root', data: {}, back: { view: 'home' } };
    var env = { here: DATA.here, root: CCX.doc({ n: 'data' }), instances: { casedb: CCX.casedbDoc(newCases), commcaresession: CCX.sessionDoc(f.sess, sessionCtx()) } };
    var crt = null;
    (e.stack || []).some(function (c) { if (!c['if'] || CCX.evalBool(c['if'], null, env)) { crt = c; return true; } return false; });
    if (!crt || !crt.steps.length) { go(DATA.job && DATA.job.learn ? root : { view: 'home' }); return; }
    // the new records must be there for the next screen, so move on once state has updated
    setTimeout(function () { follow(crt.steps, env, root, newCases); }, 0);
  }

  function FormScreen() {
    var f = formRef.current, fm = f.fm, idx = st.idx, screen = f.screens[idx];
    var vis = fm.visible(screen);
    var last = nextScreen(idx) < 0;
    function setv(ref, v, quick) {
      fm.set(ref, v); f.screens = fm.screens();
      var e2 = Object.assign({}, errs); delete e2[ref]; setErrs(e2); setTick(tick + 1);
      // a "quick" question moves on by itself once answered
      if (quick && vis.filter(function (c) { return c.k !== 'trigger' && c.k !== 'heading'; }).length === 1 && fm.constraintOk(ref)) { var n = nextScreen(idx); if (n >= 0) setTimeout(function () { setSt({ view: 'form', idx: n }); }, 180); }
    }
    function validate() {
      var e = {};
      vis.forEach(function (c) {
        if (c.k === 'heading') return;
        var why = fm.text(fm.bind(c.ref).cmsg || '', c.ref) || 'Sorry, this response is invalid!';
        // a message with a rule on it stops the worker until the rule is met
        if (c.k === 'trigger') { if (!fm.constraintOk(c.ref, true)) e[c.ref] = why; return; }
        if (fm.required(c.ref) && fm.get(c.ref) === '') e[c.ref] = 'Sorry, this response is required!';
        else if (!fm.constraintOk(c.ref)) e[c.ref] = why;
      });
      setErrs(e);
      return !Object.keys(e).length;
    }
    function next() {
      if (!validate()) return;
      var n = nextScreen(idx);
      if (n < 0) { submit(); return; }
      setErrs({}); setSt({ view: 'form', idx: n });
    }
    function prev() {
      var p = prevScreen(idx);
      if (p < 0) { var b = f.back; formRef.current = null; go(b); return; }
      setErrs({}); setSt({ view: 'form', idx: p });
    }
    var total = f.screens.length;
    var pct = Math.max(4, Math.round(((idx + 1) / total) * 100));
    var h0 = screen.hdrs[screen.hdrs.length - 1], hdr = h0 ? fm.text(h0.text, h0.ref) : null;
    return (
      <div style={{ flex: 1, background: '#fff', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {AppBar(f.name, function () { var b = f.back; formRef.current = null; go(b); })}
        <div style={{ background: C.band, height: 56, display: 'flex', alignItems: 'center', color: '#fff', boxShadow: '0 2px 4px rgba(0,0,0,.2)', position: 'relative', zIndex: 1, flex: '0 0 auto' }}>
          <button onClick={prev} style={btnReset({ width: 48, height: 48, color: '#fff' })}>{Ico('left', 26)}</button>
          <div style={{ flex: 1, height: 12, background: C.track, borderRadius: 4, overflow: 'hidden' }}>
            <div style={{ width: pct + '%', height: '100%', background: '#fff', borderRadius: 4, transition: 'width .25s' }} />
          </div>
          <button onClick={next} style={btnReset({ width: 48, height: 48, color: '#fff' })}>
            {last ? <span style={{ width: 32, height: 32, borderRadius: 16, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{Ico('check', 18)}</span> : Ico('right', 26)}
          </button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 18px 24px' }}>
          {hdr ? <div style={{ fontSize: 14, fontWeight: 700, color: C.blueDark, background: '#EEF0FB', borderRadius: 6, padding: '8px 10px', marginBottom: 12, lineHeight: 1.3 }}>{inline(hdr.replace(/^#+\s*/, ''), 'hdr')}</div> : null}
          {vis.map(function (c) { return <div key={c.k + c.ref} style={{ marginBottom: /nolabel|^label$/.test(c.app || '') ? 0 : 18 }}>{Control(c, fm, setv, errs[c.ref])}</div>; })}
        </div>
      </div>
    );
  }

  function Control(c, fm, setv, err) {
    var label = c.label || {};
    var text = fm.text(label.text || '', c.ref);
    var image = img(label.image);
    var val = fm.get(c.ref);
    var bind = fm.bind(c.ref);
    var type = (bind.type || '').replace('xsd:', '');
    var caution = c.app === 'floating-caution';
    var star = c.k !== 'trigger' && fm.required(c.ref) ? <span style={{ color: '#D32F2F', fontWeight: 700, marginRight: 4 }}>*</span> : null;
    var head = (
      <div>
        {text ? <div style={caution ? { background: '#FFF3E0', border: '1px solid #FFCC80', borderRadius: 6, padding: '8px 10px', color: C.caution } : null}>{md(text, caution ? 15 : 17, star)}</div> : (star ? <div style={{ fontSize: 17 }}>{star}</div> : null)}
        {image ? <img src={image} alt="" style={{ width: '100%', display: 'block', margin: '4px 0 8px', borderRadius: 4 }} /> : null}
        {c.hint && c.hint.text ? <div style={{ fontSize: 14, color: C.muted, marginBottom: 6 }}>{fm.text(c.hint.text, c.ref)}</div> : null}
      </div>
    );
    if (c.k === 'heading') return <div style={{ fontSize: 16, fontWeight: 700, color: C.blueDark, borderBottom: '2px solid #D8DCF3', paddingBottom: 4 }}>{md(text, 16)}</div>;
    if (/^(label|list-nolabel)$/.test(c.app || '')) return Row(c, fm, setv, err, text, star, val);
    var body = null;
    var inputStyle = { width: '100%', boxSizing: 'border-box', border: 'none', borderBottom: '2px solid ' + C.bar, fontSize: 17, padding: '8px 2px', outline: 'none', background: 'transparent', color: C.ink };
    if (c.k === 'trigger') body = null;
    else if (/^intent:/.test(c.app || '')) body = <button onClick={function () { flash('Calling the family…'); setv(c.ref, 'called'); }} style={btnReset({ background: C.bar, color: '#fff', borderRadius: 4, padding: '10px 18px', fontSize: 15 })}>Call</button>;
    else if (c.k === 'input' && type === 'geopoint') {
      var parts = val ? val.split(' ') : null;
      body = (
        <div>
          <button onClick={function () { setv(c.ref, DATA.here); }} style={btnReset({ background: C.bar, color: '#fff', borderRadius: 4, padding: '10px 16px', gap: 8, fontSize: 15 })}>{Ico('pin', 18)}<span>{val ? 'Replace Location' : 'Record Location'}</span></button>
          {parts ? <div style={{ fontSize: 15, marginTop: 10, lineHeight: 1.6, color: C.ink }}>Latitude: {parts[0]}<br />Longitude: {parts[1]}<br />Altitude: {parts[2]}m<br />Accuracy: {parts[3]}m</div> : null}
        </div>
      );
    }
    else if (c.k === 'input' && (type === 'date' || type === 'dateTime')) {
      var dt = type === 'dateTime';
      body = <input type={dt ? 'datetime-local' : 'date'} value={val ? val.slice(0, dt ? 16 : 10) : ''} onChange={function (e) { setv(c.ref, e.target.value); }} style={inputStyle} />;
    }
    else if (c.k === 'input' || c.k === 'secret') {
      var numeric = type === 'int' || type === 'double' || type === 'decimal' || c.app === 'numeric';
      body = <input type={c.k === 'secret' ? 'password' : 'text'} inputMode={numeric ? (type === 'int' || c.app === 'numeric' ? 'numeric' : 'decimal') : 'text'} value={val} onChange={function (e) { var v = e.target.value; if (type === 'int') v = v.replace(/[^0-9-]/g, ''); if (type === 'double' || type === 'decimal') v = v.replace(/[^0-9.\-]/g, ''); setv(c.ref, v); }} style={inputStyle} />;
    }
    else if (c.k === 'upload') {
      body = (
        <div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={function () { takePhoto(c, fm, setv, text); }} style={btnReset({ background: C.bar, color: '#fff', borderRadius: 4, padding: '10px 14px', gap: 8, fontSize: 15 })}>{Ico('camera', 18)}<span>Take Picture</span></button>
            <button onClick={function () { takePhoto(c, fm, setv, text); }} style={btnReset({ background: '#fff', color: C.bar, border: '1px solid ' + C.bar, borderRadius: 4, padding: '10px 14px', gap: 8, fontSize: 15 })}>{Ico('image', 18)}<span>Choose Image</span></button>
          </div>
          {val ? (
            DATA.photos[val] ? <img src={DATA.photos[val]} alt="" style={{ display: 'block', marginTop: 12, width: '100%', borderRadius: 4 }} />
              : <div style={{ marginTop: 10, width: 150, height: 112, borderRadius: 4, background: 'linear-gradient(135deg,#8D9AA5,#5E6B75)' }} />
          ) : null}
        </div>
      );
    }
    else if (c.k === 'select1' || c.k === 'select') {
      var opts = c.itemset ? fm.itemset(c.itemset, c.ref) : (c.choices || []).map(function (o) { return { v: o.v, text: fm.text((o.label || {}).text || o.v, c.ref), image: (o.label || {}).image }; });
      var multi = c.k === 'select';
      var sel = multi ? (val ? val.split(' ') : []) : [val];
      if (!multi && c.app === 'minimal') {
        body = (
          <select value={val} onChange={function (e) { setv(c.ref, e.target.value); }} style={Object.assign({}, inputStyle, { appearance: 'auto' })}>
            <option value=""></option>
            {opts.map(function (o) { return <option key={o.v} value={o.v}>{o.text}</option>; })}
          </select>
        );
      } else {
        body = (
          <div>
            {opts.map(function (o, i) {
              var on = sel.indexOf(o.v) >= 0;
              function toggle() {
                if (!multi) { setv(c.ref, o.v, /quick/.test(c.app || '')); return; }
                var nx = on ? sel.filter(function (x) { return x !== o.v; }) : sel.concat([o.v]);
                setv(c.ref, nx.filter(Boolean).join(' '));
              }
              return (
                <button key={o.v + i} onClick={toggle} style={btnReset({ width: '100%', justifyContent: 'flex-start', alignItems: 'center', textAlign: 'left', padding: '11px 2px', borderBottom: i < opts.length - 1 ? '1px solid ' + C.line : 'none' })}>
                  <span style={{ flex: '0 0 auto', width: 22, height: 22, borderRadius: multi ? 3 : 11, border: '2px solid ' + (on ? C.bar : '#555'), background: on && multi ? C.bar : 'transparent', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                    {on && !multi ? <span style={{ width: 12, height: 12, borderRadius: 6, background: C.bar }} /> : null}
                    {on && multi ? Ico('check', 14) : null}
                  </span>
                  {o.image && img(o.image) ? <img src={img(o.image)} alt="" style={{ width: 44, height: 44, objectFit: 'contain', marginRight: 10 }} /> : null}
                  <span style={{ fontSize: 16.5, color: C.ink, lineHeight: 1.3 }}>{md(o.text, 16.5)}</span>
                </button>
              );
            })}
          </div>
        );
      }
    }
    return (
      <div>
        {head}
        {body}
        {err ? <div style={{ marginTop: 10, background: '#FDECEA', border: '1px solid #F5C2BD', color: C.bad, borderRadius: 4, padding: '9px 12px', fontSize: 15, lineHeight: 1.35 }}>{err}</div> : null}
      </div>
    );
  }

  // Yes / No grids: one header row, then a row of buttons per question.
  function Row(c, fm, setv, err, text, star, val) {
    var opts = c.itemset ? fm.itemset(c.itemset, c.ref) : (c.choices || []).map(function (o) { return { v: o.v, text: fm.text((o.label || {}).text || o.v, c.ref) }; });
    var head = c.app === 'label';
    return (
      <div style={{ borderBottom: '1px solid ' + C.line, background: head ? '#EEF0FB' : 'transparent', padding: head ? '8px 6px' : '10px 6px' }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 0 }}>{md(text, head ? 14 : 15.5, star)}</div>
          {opts.map(function (o) {
            var on = val === o.v;
            return head ? <div key={o.v} style={{ width: 54, textAlign: 'center', fontSize: 13, fontWeight: 700, color: C.blueDark, lineHeight: 1.2 }}>{o.text}</div>
              : <button key={o.v} aria-label={o.text} onClick={function () { setv(c.ref, o.v); }} style={btnReset({ width: 54, height: 36 })}><span style={{ width: 22, height: 22, boxSizing: 'border-box', borderRadius: 11, border: '2px solid ' + (on ? C.bar : '#555'), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{on ? <span style={{ width: 12, height: 12, borderRadius: 6, background: C.bar }} /> : null}</span></button>;
          })}
        </div>
        {err ? <div style={{ color: C.bad, fontSize: 14, marginTop: 4 }}>{err}</div> : null}
      </div>
    );
  }

  // The picture a photo question gets: the real one nearest the number typed on this form.
  function takePhoto(c, fm, setv, text) {
    var said = (c.ref + ' ' + text).toLowerCase();
    var kind = /muac/.test(said) ? 'muac' : /empty|empties/.test(said) ? 'empty' : /weigh|scale/.test(said) ? 'scale' : /sachet|rutf|dispens/.test(said) ? 'full' : null;
    var typed = { muac: /muac_cm$/, empty: /empty_sachets$/, scale: /weight_kg$/, full: /sachets_dispensed$/ }[kind];
    var num = NaN;
    if (typed) Object.keys(fm.binds).forEach(function (b) { if (typed.test(b) && b.indexOf('/case/') < 0) { var v = parseFloat(fm.get(b)); if (!isNaN(v)) num = v; } });
    if (isNaN(num) && kind) num = (DATA.typical || {})[kind];
    var best = Object.keys(DATA.photos).filter(function (p) { return p.indexOf(kind + '-') === 0; }).sort(function (a, b) { return Math.abs(parseFloat(a.split('-')[1]) - num) - Math.abs(parseFloat(b.split('-')[1]) - num); })[0];
    setv(c.ref, best || 'IMG_' + Date.now() + '.jpg');
  }

  // ---------- the Connect app's job page ----------
  function JobStatus() {
    var FLOWER = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAACXBIWXMAAAsTAAALEwEAmpwYAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAP6SURBVHgBtVe/b9NeEL+XuN8vP4pwBQUxIFzExoD5C3CkpIIt3ZGSDkgNICWdEAstf0ELEi2CocnK0nYC0UoJCxJTg1jY4k5AgnBAAdKm8eOuPlducGK7wEkXx8/3eXf33t3n2QARRUpZQC2jWtIRi++zqBr8K8HJddQaO0ujqjyuohqoRX6ehr8tHufpADuN7QrwF527k+oR7K2w9mEmXEKdjYiheijDnwrvrzxIcYVdhVjAc5qgIoQwIbqUUI0go6AANFQTDiYm4weK4jdYv5nSBbbWz/VnV5TzF7VGLlmQQlROLaxVIYQQfvvdm0vyZ8uo3xqXwrY3++H3BWDdSOkdRc6hc70rRKljfdkcUv4zbBAYEOTruaQ5JJXJkccvTD/HXjx02hA7fHSFnIfCY9R5zNTCa9Yd4yKsuaRTn0pl67lU7SOuSBDer3X98IJ+PuXG0wLkXFfGE2d6oiOGw4uJhThL9x+mrmpx0S1LENOnF1+u+OGpDXE4g5hEb6C9eGHhQAcH/JxzABpeNlAncMIKjTWmkoYUsDz0//AYtNuqF8/2xAGJft3jxcc60DVwHSpn+uwrT0KZLHFmMPp4vYIZrG5vtwpePJ0J7PzBoNb14mMgZEbYsgQDBCerchAz6GSZzoT42QsrWFhXYseOZw5fu75JjInPl1Gn0X4eAiSGW0t46gJdOTQc2F6c0RivQv7E3QUqMFX+aIE4Mkwmr+g52jUhhCiHdqqdLUUnIlJH5ldCgVhMVAp4F8POqUvO8TWUjMxXCK9SAE2rkA4EckvOgbPMXzvV1xONm6kmaft9dRqcFSiTjdu2g8QqGGTTpACq3a0fRpBzcIprBJxlnv325J4GzkpUvz+8o+JYEf9fBqe1y0FBdLfiBmFjNsCqDXYeBssM6it0knX3GKk1g4VR8uLpGSqRzFvG9E+K8bs3xE5EJuCfveZlw117ZrS9+x48b5fFbfmbePHOabgDE7goc3SIgH/2993MG7eT1PczRDx7Fj14tn2A+ltSvXixFxUeJHg0LQshi4qtlNwDA7MgFpxsTk+YO9utPEgoyB2ROPV0/8nWi1cXn9NwGYMZoz9U6H544Z2EeDomurPI6xm8rSBJmaOP1rNY6RU01Yjxunb8fj/W7MWPLqwZjVvJIm641g8v/CaqYbTD7ZaOdKmNLr5c+pxLJVpIVmMh+cLFn1xcKzdy45MYkBkFv0+4ADWIKPwqvxFkF/RKRrKKmoXoQgUZ6g1qoPBXjxWG3TwY9aAr12/CeT7twtoTHQeeiFECoIw2gnie7ZbYNtSKhakBl1iIOKhrNvjLR/c4JrYkwiJ2+wrO21D0ig8j7KzIWbpS420yIKL8AtYhB+l++jPpAAAAAElFTkSuQmCC';
    var RIBBON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIYAAAAiCAYAAACa9KFpAAAACXBIWXMAAAsTAAALEwEAmpwYAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAWiSURBVHgB7ZvNThtXFMfPuWO+mjQdVLVV2pQM6gPE3VSKuohJV12FrKMK8wQoq4YVdAVZtTxBQG3UJfa+hcmiYlnzArUJSDTKgmnaKHbw3NNzxsaAsWfGnrENYX5KBJg7X/f+53/OPfeC4MPyxvNNIlgD5drzU5MlSLjwLG4WzTFIzRGQ9WhqYrZdu5TvWYi2EeEJkBKR2IlILiaeGLTKEuI9HtMMgQZAXPU7xlcYpHQOSc3Vf8qwSDIikse/P8/xqfPz30ysQsK5RMQwAqk0Ei3w/zQhmDyGjd8TuGt+xyME8Hhj54BPZ7Y52GEV5ghwbX7qcxsSBs7S5m4GQd9DgqzfuH1/9+a433n8QwkjzsAnmmn1O+/CRFkEyi5v7JTYnuxEJP3nlBhIe2Ign/byMgedM1AYSrMjKJqBYKzTIgF2Er2S5CO9YWlz31JQnWEhZIG0JZ9RyGP5Rc+HaOPPjxyr3pIqtrOlEBSIcCVJWqNzKonknA+6pIx6fHFq0vFrEygMQaatUW7kxOWSmU2HxCWGY9B+dHdiKqhVYCjxTkWUJ5mRROZ4ZrPwWylXOaSHy98mAmlFdr1ofvE+rg8TnplRRIHPtRamnQrTaFjpVYgBzc92UCXYq2jYLet0Ior2rN6fdIrcR7sVbb7iPjuMRxeMa4dpFUoYDzkeccwpQJcYfPBHIwom3lNwY1TBh0MIn44Zq5Dgy2ejRu6TYQXXuc8mue/Gh9Hry+7B0CHc9zK18qmR4bxgLkp8G2chXEm1uhSWEKnAs5k8GKrw4KsbXYvvXeDJ1r41RO40j8otIppGPJvwV9h2X1ai2EctzwsqTrYURpgiSVjYKDy3CEdNKKTxGfHX726/u/WQ9T+L5n9lqUxiGhXd0RoyrYTQipccivlfVOp1J/eHVi7SEEb82W8NscFI9odQ4M7jKS9si1iujlYL97/0n2qdN8QJRtRhWrvKEjfgbD7NuWQauiS6azRz1kUwTndo5gorQuJi3PBDOCiCQXC4j7YVUEmz21QhVZq9fb0EfUbefqc8aqagykUnsvheLAS8KQIgDVZYJ+iEmFyjmYaL8HS1Kh3NdXMV+81fG4pfFEK9oyX3Ecub5jK8Z31D/Cy/bO3WhKP4IWsCcrjA5vAy8453LH+PqBuOw+0cV+MpB5LBPfkzkTLZrUwD6QNNR/1EMviWJjJfl8GUa3uf1u/Fm16Sd689weQX7kU5Ttfw4Oo1iKtZjdte2izKh4sI6o7XICK9couEYw7eErx2o4tDFtU06ZWKgp+OKqJtks9ilpfbFyCCQCLnFgmBiCb+5nhCXWsDbU72829ArzaXyH2HjgXCVUrghTEVZhGtgYSQa6lEFf3gFVe+pADWGZxHoDcbsdu2gBB0EmbEJT4eSdyiX0g1eT+Ea7QKFwHtOyMozLQvZiX0Cn/XaB8u/Oh6BFuFGXEJyS0S+ou4xgt2jdN5aHC48CPyq30yzLBbWIlbDIZ/2THYOToKF37EOopPt/aK1FQDSOgP7BrOX5XqZFRBHBGr77MoSpAwEBRXguMShXc+iBEDqrOyEAYJ/YVFYUBqFmKkJwnB0z/20mC4WSJDFuQsSIgdLrzz+hDJbiy7F6vQPc8URSTetkAkFkkc2wMvNTYQ5g/RyPV6sbCvUwhvD8IbQ/YdTPMD8vJz90vPlwFxBUA3rzXaV8dcu5/bDQY6t/x1q2hVyUgrRbxSqm7BJXaU460EensQQmjm3BUdft7azdR2NbmWiIU7LN2L/QyDxBMBQAmVfkbaKCGB/eDr87Wt8UJUoyRP0YrMk4KRvRDnvWbihQKiAiE6IDvQQJeqOFQYxGaiTrnwZUrZNic7p3gATK6+WrKhxts9VReNCEi+xiUirE/HpWbDb7r8UTeHAPcf781H7QxyJ1mcXMr6tYipk/YXfZC74X+XDMzeBOEq1wAAAABJRU5ErkJggg==';
    var LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAD4AAAAKCAYAAADsKu3/AAAACXBIWXMAAAsTAAALEwEAmpwYAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAILSURBVHgB5VUtUwMxEE35A5dfwCFRPYshFtVKFGcxYFFUoqikGJBgqAQMthgqAVNJa7BUIY/3hhdmG64YCgJ25s1uNpvd7EfunDNUVdU+8AyMKLv/QEi0BPqAB3JgCIQv7L3OBPdLtMiYS3JYgrHDT0DWaDTG4D3gRHvpBXa5p2UT6xsWy/0gwX8H7ELL8O2YONyVk5bkkap6ovVQiUZ7Jnqa+MhjgdSVYC+l/YIw62D2i3gu8eG1LtOnNy+mieEjTIyPmA0sXsFX2WUlmAtN6FahyyAPKcdCgZ1jfV9TRJ7jJJwD68AD7Hr8bkiXyfcEGCvGJgsPeUp7nSPdSt4GGHMbti81MZtgnIYBwEJUsFtTXox5ABwCjwDPB8Z06nB81yN1+sJUk/o7E+h03oil40c/4n1rY+Su/Ke62HlO4a49XxfTyFm8K3MxPg41EUG5tfjGj917l1iVnirNcWkq+b5sIl0CWzUXaION9X2I5MWnRmf3p+4zTROZPgbyb+P5KvnIITbtJ0kcnl8BgsDOT5ZgfAThSsny4mfgGwBHiKO/J110TluvX18Rq6jtW1W30JscuAUQnwvYjt56fKuMydG9Nnfp6t6W2KhMdyGWZ56pnA41el5j35p3GY1QR6Nox7uQvm108+SgWGWiyyXn1exHsDQxfY2+Hf0nPvO6czaZjhIeVeZL/hfpDbiYZrs8M7c7AAAAAElFTkSuQmCC';
    var BLUE = '#3942C7', INK = '#080B3F';
    var today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    var J = DATA.job, TITLE = J.title;
    var all = J.learn ? Object.keys(SUITE.entries) : [], n = all.filter(function (k) { return done[k]; }).length;
    var pct = J.learn ? Math.round(n / all.length * 100) : 100, whole = pct === 100, score = J.learn ? done.score : 100;
    return (
      <div style={{ flex: 1, background: '#F7F9FA', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div style={{ background: BLUE, color: '#fff', height: 56, display: 'flex', alignItems: 'center', padding: '0 6px', flex: '0 0 auto' }}>
          <button aria-label="Back" onClick={function () { go({ view: 'home' }); }} style={btnReset({ width: 44, height: 44, color: '#fff' })}>{Ico('back')}</button>
          <div style={{ flex: 1, fontSize: 20, marginLeft: 10 }}>Learning Progress</div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 16, minHeight: 0 }}>
          <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 1px 5px rgba(0,0,0,.14)', overflow: 'hidden' }}>
            <div style={{ padding: '12px 16px', fontSize: 16, fontWeight: 700, color: INK, borderBottom: '1px solid #E5E7EB' }}>{TITLE}</div>
            <div style={{ background: BLUE, color: '#fff', margin: 12, borderRadius: 12, padding: 14, display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ flex: 1, fontSize: 13, lineHeight: 1.35 }}>
                <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>{whole ? 'Training Complete!' : 'Keep learning'}</div>
                <div>{whole ? 'You have earned a certificate for this job and are eligible to claim the job and begin delivering care.' : n + ' of ' + all.length + ' modules done. Finish every module and pass the final assessment to earn your certificate.'}</div>
                {score != null ? <div style={{ marginTop: 6 }}>{'Your score: ' + score}</div> : null}
                <div>{'Passing score: ' + J.pass}</div>
              </div>
              <div style={{ position: 'relative', width: 96, height: 96, flex: '0 0 auto' }}>
                <svg width="96" height="96" viewBox="0 0 96 96"><circle cx="48" cy="48" r="42" fill="none" stroke="#6E76E0" strokeWidth="7" /><circle cx="48" cy="48" r="42" fill="none" stroke="#fff" strokeWidth="7" strokeDasharray={(264 * pct / 100) + ' 264'} transform="rotate(-90 48 48)" /></svg>
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                  <div style={{ fontSize: 21, fontWeight: 700, lineHeight: 1.1 }}>{pct + '%'}</div>
                  <div style={{ fontSize: 11.5 }}>Complete</div>
                </div>
              </div>
            </div>
          </div>
          {whole ? (
          <div style={{ background: BLUE, color: '#fff', borderRadius: 24, margin: '20px 4px 8px', padding: '20px 16px', boxShadow: '0 2px 8px rgba(0,0,0,.2)' }}>
            <div style={{ textAlign: 'center', fontSize: 19, fontWeight: 700 }}>Certificate</div>
            <div style={{ textAlign: 'center', fontSize: 14, marginTop: 8 }}>{TITLE}</div>
            <div style={{ textAlign: 'center', fontSize: 14, fontWeight: 600, marginTop: 4 }}>{J.worker}</div>
            <div style={{ display: 'flex', marginTop: 12, fontSize: 11.5, color: '#D7DAF5' }}>
              <div style={{ flex: 1, textAlign: 'center' }}>{'Score: ' + score}</div>
              <div style={{ flex: 1, textAlign: 'center' }}>{'Completed on: ' + today}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginTop: 14 }}>
              <img src={FLOWER} alt="" width="32" height="32" />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                <img src={RIBBON} alt="" width="134" height="34" />
                <img src={LOGO} alt="" width="62" height="10" />
              </div>
              <img src={FLOWER} alt="" width="32" height="32" />
            </div>
          </div>
          ) : null}
        </div>
      </div>
    );
  }
  // ---------- route ----------
  var screen;
  if (!FORMS) screen = <div style={{ flex: 1, background: C.bg }} />;
  else if (st.view === 'home') screen = Home();
  else if (st.view === 'menu') screen = MenuScreen();
  else if (st.view === 'job') screen = JobStatus();
  else if (st.view === 'cases') screen = CaseList();
  else if (st.view === 'detail') screen = CaseDetail();
  else if (st.view === 'form' && formRef.current) screen = FormScreen();
  else screen = Home();

  var phone = (
    <div style={{ width: 380, height: 800, borderRadius: 46, background: '#111', padding: 12, boxShadow: '0 20px 50px rgba(0,0,0,.28), inset 0 0 0 2px #333', flex: '0 0 auto' }}>
      <div style={{ width: '100%', height: '100%', borderRadius: 34, overflow: 'hidden', background: '#000', display: 'flex', flexDirection: 'column', position: 'relative', fontFamily: 'Roboto, "Segoe UI", system-ui, -apple-system, sans-serif' }}>
        {StatusBar()}
        <div key={st.view} style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>{screen}</div>
        <div style={{ height: 22, background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 auto' }}>
          <div style={{ width: 110, height: 4, borderRadius: 2, background: '#ddd' }} />
        </div>
        {toast ? <div style={{ position: 'absolute', left: '50%', bottom: 60, transform: 'translateX(-50%)', background: 'rgba(50,50,50,.92)', color: '#fff', padding: '10px 16px', borderRadius: 20, fontSize: 14, maxWidth: 300, textAlign: 'center', lineHeight: 1.3 }}>{toast}</div> : null}
      </div>
    </div>
  );
  return (
    <div style={{ minHeight: '100vh', background: '#F5F6FA', padding: '28px 20px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      {phone}
    </div>
  );
}
