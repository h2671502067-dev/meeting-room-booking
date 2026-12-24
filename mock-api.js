/* 纯前端演示版：用浏览器 localStorage 模拟原 Java 后端的 /api/* 接口 */
(function () {
  'use strict';

  const GROUPS = ['综合组', '数字人组', '信息化组', '无人机组', '测试组', '人力行政组'];
  const MIN_LEAD_MINUTES = 10;
  const STORE_KEY = 'rooms_demo_store_v1';
  const SESSION_KEY = 'rooms_demo_uid';
  const DEMO_ADMIN = '2451600310';
  const origFetch = window.fetch ? window.fetch.bind(window) : null;

  const clone = v => JSON.parse(JSON.stringify(v));
  const sv = (o, k) => {
    const v = o == null ? undefined : o[k];
    return v === undefined || v === null ? '' : String(v).trim();
  };
  const iv = (o, k) => {
    const n = parseInt(sv(o, k), 10);
    return Number.isFinite(n) ? n : 0;
  };
  const bv = (o, k) => {
    const v = o == null ? undefined : o[k];
    return v === true || v === 'true';
  };
  const has = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
  const check = (cond, msg) => { if (!cond) throw new Error(msg); };
  const parts = v => String(v == null ? '' : v).split(/[,，]\s*/);

  const nowStr = () => new Date(Date.now() + 28800000).toISOString().slice(0, 19);
  const nowAt = ms => new Date(Date.now() + 28800000 + ms).toISOString().slice(0, 19);
  const norm = t => {
    t = String(t == null ? '' : t);
    return t.length <= 16 ? t + ':00' : t.slice(0, 19);
  };
  const msOfLocal = t => Date.parse(norm(t) + 'Z');
  const uuid13 = () => {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID().slice(0, 13);
    let s = '';
    for (let i = 0; i < 13; i++) s += Math.floor(Math.random() * 16).toString(16);
    return s;
  };
  const hashPass = p => {
    let h = 2166136261;
    const t = 'rooms-demo:' + p;
    for (let i = 0; i < t.length; i++) {
      h ^= t.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'demo$' + (h >>> 0).toString(16);
  };

  function required(o, keys) {
    for (const k of keys) check(sv(o, k) !== '', '请填写完整信息');
  }
  function fields(input, keys) {
    const n = {};
    for (const k of keys) n[k] = sv(input, k);
    return n;
  }

  /* ---------- 本地存储 ---------- */
  function seed(s) {
    const put = (type, n) => { s.records[sv(n, 'id')] = { category: type, payload: n }; };
    put('config', { id: 'config', step: '15', alert: '30', checkin: '10', types: '项目例会,培训,研讨,接待,其他', days: '', off: '', states: '可用,停用,维护中' });
    for (const [id, cap] of [['601', '128'], ['607', '22'], ['608', '11'], ['609', '10']]) {
      const type = id === '601' ? '培训室' : '会议室';
      put('room', { id, name: type + id, kind: type, capacity: cap, location: id, tags: type + '使用', equipment: id === '608' ? '无' : '投影仪', state: '可用' });
    }
    put('user', { id: DEMO_ADMIN, no: DEMO_ADMIN, name: '总负责人', group: GROUPS[0], phone: '13800000000', role: 'super', created: nowStr(), book: true, hash: hashPass(DEMO_ADMIN) });
    s.version = 1;
  }
  function persist(s) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(s));
    } catch (e) {
      throw new Error('浏览器本地存储空间不足，请删除部分图片或清理数据后重试');
    }
  }
  function loadStore() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { s = null; }
    if (!s || typeof s !== 'object' || !s.records) {
      s = { records: {}, history: [], seq: 0, version: 0 };
      seed(s);
      persist(s);
    }
    if (!Array.isArray(s.history)) s.history = [];
    if (s.migrate !== 2) {
      const rec = Object.values(s.records).find(r => r.category === 'user' && (sv(r.payload, 'id') === DEMO_ADMIN || sv(r.payload, 'no') === DEMO_ADMIN));
      const u = rec ? clone(rec.payload) : { id: DEMO_ADMIN, no: DEMO_ADMIN, name: '总负责人', group: GROUPS[0], phone: '13800000000', created: nowStr() };
      u.no = DEMO_ADMIN; u.role = 'super'; u.book = true; u.hash = hashPass(DEMO_ADMIN);
      s.records[sv(u, 'id')] = { category: 'user', payload: u };
      s.migrate = 2;
      bump(s);
      persist(s);
    }
    return s;
  }

  /* ---------- 记录读写 ---------- */
  function bump(s) { s.version = (s.version || 0) + 1; }
  function all(s, type) {
    return Object.keys(s.records).filter(k => s.records[k].category === type).sort().map(k => clone(s.records[k].payload));
  }
  function get(s, id) {
    const r = s.records[id];
    check(r, '记录不存在');
    return clone(r.payload);
  }
  function add(s, type, node) {
    s.records[sv(node, 'id')] = { category: type, payload: clone(node) };
    bump(s);
  }
  function masked(n) {
    const c = clone(n);
    if (sv(c, 'approvalImage')) { delete c.approvalImage; c.approval = '已上传审批单'; }
    if (sv(c, 'checkinImage')) { delete c.checkinImage; c.checkin = '已上传照片'; }
    delete c.hash;
    return c;
  }
  function historyList(s) {
    return s.history.slice().sort((a, b) => b.seq - a.seq).map(h => ({
      stamp: h.stamp, actor: h.actor, verb: h.verb, target_id: h.target_id, reason: h.reason,
      previous_data: h.previous_data, new_data: h.new_data
    }));
  }
  function save(s, category, old, n, who, action, reason) {
    const id = sv(n, 'id');
    if (!old) add(s, category, n);
    else { s.records[id].payload = clone(n); bump(s); }
    s.seq = (s.seq || 0) + 1;
    s.history.push({
      seq: s.seq, stamp: nowStr(), actor: who, verb: action, target_id: id, reason: reason || '',
      previous_data: old ? JSON.stringify(masked(old)) : '', new_data: JSON.stringify(masked(n))
    });
    bump(s);
  }

  /* ---------- 身份与权限 ---------- */
  function me(s) {
    const id = sessionStorage.getItem(SESSION_KEY);
    check(id != null, '请先登录');
    const u = get(s, id);
    delete u.hash;
    return u;
  }
  const role = u => sv(u, 'role');
  const superUser = u => role(u) === 'super';
  const leader = u => role(u) === 'leader';
  const canManage = u => superUser(u) || leader(u);
  const canBook = u => superUser(u) || leader(u) || bv(u, 'book');
  const cleanUser = u => { const c = clone(u); delete c.hash; return c; };
  function findUser(s, id) {
    if (!id) return null;
    for (const u of all(s, 'user')) if (sv(u, 'id') === id || sv(u, 'no') === id) return u;
    return null;
  }
  function superId(s) {
    for (const u of all(s, 'user')) if (sv(u, 'role') === 'super') return sv(u, 'id');
    return '';
  }
  function leaderIdOther(s, group, self) {
    for (const u of all(s, 'user')) if (sv(u, 'role') === 'leader' && sv(u, 'group') === group && sv(u, 'id') !== self) return sv(u, 'id');
    return '';
  }
  function leaderCount(s, group) {
    let n = 0;
    for (const u of all(s, 'user')) if (sv(u, 'role') === 'leader' && sv(u, 'group') === group) n++;
    return n;
  }
  function leaderApproves(s, u, b) {
    if (!leader(u) || sv(u, 'group') !== sv(b, 'team')) return false;
    const flow = parts(sv(b, 'flow'));
    const i = iv(b, 'stage');
    if (i >= flow.length) return false;
    const ap = flow[i];
    for (const x of all(s, 'user')) if (sv(x, 'id') === ap && sv(x, 'role') === 'leader' && sv(x, 'group') === sv(u, 'group')) return true;
    return false;
  }
  function canApprove(s, u, b) {
    if (sv(b, 'status') !== '待审核') return false;
    return superUser(u) || leaderApproves(s, u, b);
  }
  function bookCount(s, group) {
    let n = 0;
    for (const u of all(s, 'user')) if (sv(u, 'role') !== 'super' && sv(u, 'group') === group && (sv(u, 'role') === 'leader' || bv(u, 'book'))) n++;
    return n;
  }

  /* ---------- 审批流程 ---------- */
  function flowFor(s, u) {
    const f = [];
    if (superUser(u)) return f;
    const lid = leaderIdOther(s, sv(u, 'group'), sv(u, 'id'));
    if (lid) f.push(lid);
    const sid = superId(s);
    if (sid && !f.includes(sid)) f.push(sid);
    return f;
  }
  function roomName(s, id) {
    try { return sv(get(s, id), 'name'); } catch (e) { return id; }
  }
  function notifySupers(s, text, target) {
    for (const u of all(s, 'user')) if (sv(u, 'role') === 'super') {
      add(s, 'notice', { id: 'N' + uuid13(), to: sv(u, 'id'), text, target, created: nowStr(), read: 'false' });
    }
  }
  function closeTransfers(s, group, actor, reason) {
    for (const r of all(s, 'transfer')) if (sv(r, 'group') === group && sv(r, 'status') === '待审核') {
      const nr = clone(r); nr.status = '已关闭'; nr.reviewer = actor; nr.note = '负责人调整后自动关闭';
      save(s, 'transfer', r, nr, actor, '关闭转移申请', reason);
    }
  }
  function promoteLeader(s, actor, target, group, reason) {
    check(!(sv(target, 'role') === 'leader' && sv(target, 'group') === group), '该账号已是本组负责人');
    const next = bookCount(s, group) + (bv(target, 'book') ? 0 : 1);
    check(next <= 2, '该组可预约账号已满，无法任命负责人');
    const old = get(s, sv(target, 'id'));
    const n = clone(old); n.role = 'leader'; n.book = true; n.group = group;
    save(s, 'user', old, n, actor, '任命组内负责人', reason);
  }
  function appointLeader(s, actor, target, group, reason) {
    check(leaderCount(s, group) < 2, '该组已有 2 名负责人，请先取消一名负责人');
    promoteLeader(s, actor, target, group, reason);
    closeTransfers(s, group, actor, reason);
  }
  function replaceLeader(s, actor, fromId, target, group, reason) {
    if (!(sv(target, 'role') === 'leader' && sv(target, 'group') === group)) {
      const old = findUser(s, fromId);
      if (old && sv(old, 'role') === 'leader') {
        const n = clone(old); n.role = 'member'; n.book = false;
        save(s, 'user', old, n, actor, '卸任组内负责人', reason);
      }
      promoteLeader(s, actor, target, group, reason);
    }
    closeTransfers(s, group, actor, reason);
  }

  /* ---------- 预约状态与查询 ---------- */
  const active = b => ['已通过', '待审核', '固定排期', '已使用'].includes(sv(b, 'status'));
  const visible = b => active(b);
  function lock(s) {
    const now = nowStr();
    for (const b of all(s, 'booking')) {
      const st = sv(b, 'status');
      if ((st === '待审核' || st === '已通过') && norm(b.end) < now) {
        const next = sv(b, 'arrival') ? '已使用' : '已过期';
        const n = clone(b); n.status = next;
        save(s, 'booking', b, n, 'system', next, '时段结束');
      }
    }
  }
  function validate(s, n, cfg, temp, longTerm, fixed) {
    required(n, ['room', 'start', 'end', 'title']);
    const room = get(s, sv(n, 'room'));
    check(sv(room, 'state') === '可用', '该会议室不可预约');
    const a = norm(n.start), z = norm(n.end);
    check(z > a, '结束时间须晚于开始时间');
    if (temp) {
      const mins = (msOfLocal(n.end) - msOfLocal(n.start)) / 60000;
      check(mins >= 10 && mins <= 30, '临时借用时长须为 10–30 分钟');
      check(a.slice(17, 19) === '00' && z.slice(17, 19) === '00', '时间须精确到分钟');
      check(a >= nowStr(), '临时借用不可选择已过去的时间');
      required(n, ['person', 'phone']);
    } else {
      if (fixed) check(a >= nowStr(), '固定排期须选择未来时段');
      else check(a >= nowAt(MIN_LEAD_MINUTES * 60000), '预约须至少提前 ' + MIN_LEAD_MINUTES + ' 分钟');
      check(a.slice(17, 19) === '00' && z.slice(17, 19) === '00', '时间须精确到分钟');
      if (!longTerm) check(a.slice(0, 10) === z.slice(0, 10), '请选择同一天内有效的起止时间');
      else check((msOfLocal(n.end) - msOfLocal(n.start)) / 86400000 <= 90, '长期占用时长不能超过 90 天');
      if (!fixed) {
        required(n, ['person', 'phone', 'purpose']);
        if (!longTerm) {
          required(n, ['type', 'count']);
          check(parts(cfg.types).includes(sv(n, 'type')), '请选择有效用途');
          const c = iv(n, 'count');
          check(c > 0 && c <= iv(room, 'capacity'), '参会人数超出范围');
        } else if (iv(n, 'count') > iv(room, 'capacity')) {
          throw new Error('参会人数超出范围');
        }
      }
    }
    for (const b of all(s, 'booking')) {
      if (active(b) && sv(b, 'room') === sv(n, 'room') && sv(b, 'id') !== sv(n, 'id') && a < norm(b.end) && z > norm(b.start)) {
        throw new Error('时段冲突：' + sv(b, 'team') + ' · ' + sv(b, 'start') + ' 至 ' + sv(b, 'end') + '，请调整时间或联系总审核');
      }
    }
  }

  /* ---------- 接口处理 ---------- */
  function initInfo(s) {
    return { needed: superId(s) === '', groups: GROUPS };
  }
  function doInit(s, b) {
    check(superId(s) === '', '系统已完成初始化，请直接登录');
    required(b, ['name', 'group', 'phone', 'no', 'password']);
    check(GROUPS.includes(sv(b, 'group')), '请选择有效组别');
    check(/^[A-Za-z0-9]{4,20}$/.test(sv(b, 'no')), '工号或学号须为 4–20 位数字或字母');
    check(/^[0-9\-]{6,20}$/.test(sv(b, 'phone')), '请填写有效联系电话');
    check(sv(b, 'password').length >= 6, '密码至少 6 位');
    check(findUser(s, sv(b, 'no')) == null, '该工号或学号已注册');
    const no = sv(b, 'no');
    const n = {
      id: no, no, name: sv(b, 'name'), group: sv(b, 'group'), phone: sv(b, 'phone'),
      role: 'super', created: nowStr(), book: true, hash: hashPass(sv(b, 'password'))
    };
    save(s, 'user', null, n, no, '初始化总审核', '系统首次初始化');
    return { message: '初始化完成，请手动输入工号或学号和密码登录' };
  }
  function login(s, b) {
    const id = sv(b, 'id'), pass = sv(b, 'password');
    for (const u of all(s, 'user')) {
      if ((sv(u, 'id') === id || sv(u, 'no') === id) && sv(u, 'hash') === hashPass(pass)) {
        sessionStorage.setItem(SESSION_KEY, sv(u, 'id'));
        return cleanUser(u);
      }
    }
    throw new Error('账号或密码错误');
  }
  function register(s, b) {
    required(b, ['name', 'group', 'phone', 'no', 'password']);
    check(GROUPS.includes(sv(b, 'group')), '请选择有效组别');
    check(/^[A-Za-z0-9]{4,20}$/.test(sv(b, 'no')), '工号或学号须为 4–20 位数字或字母');
    check(/^[0-9\-]{6,20}$/.test(sv(b, 'phone')), '请填写有效联系电话');
    check(sv(b, 'password').length >= 6, '密码至少 6 位');
    check(findUser(s, sv(b, 'no')) == null, '该工号或学号已注册');
    const book = bv(b, 'book');
    if (book) check(bookCount(s, sv(b, 'group')) < 2, '该组已有 2 个可预约账号，请联系组内负责人');
    const no = sv(b, 'no');
    const n = {
      id: no, no, name: sv(b, 'name'), group: sv(b, 'group'), phone: sv(b, 'phone'),
      role: 'member', created: nowStr(), book, hash: hashPass(sv(b, 'password'))
    };
    save(s, 'user', null, n, no, '注册', '自助注册');
    return { id: no, message: '注册成功，请使用工号或学号登录' };
  }
  function profile(s, u, b) {
    const old = get(s, sv(u, 'id'));
    const n = clone(old);
    required(b, ['name', 'phone']);
    check(/^[0-9\-]{6,20}$/.test(sv(b, 'phone')), '请填写有效联系电话');
    const group = sv(b, 'group');
    if (group && group !== sv(n, 'group')) {
      check(GROUPS.includes(group), '请选择有效组别');
      check(role(n) !== 'leader', '组内负责人组别不可自行修改，请先转移负责人权限');
      if (bv(n, 'book')) check(bookCount(s, group) < 2, '该组已有 2 个可预约账号');
      n.group = group;
    }
    n.name = sv(b, 'name');
    n.phone = sv(b, 'phone');
    const pass = sv(b, 'password');
    if (pass) {
      check(pass.length >= 6, '密码至少 6 位');
      n.hash = hashPass(pass);
    }
    save(s, 'user', old, n, sv(u, 'id'), '修改资料', '本人修改');
  }
  function state(s, u) {
    lock(s);
    const uid = sv(u, 'id'), group = sv(u, 'group');
    const top = superUser(u), lead = leader(u);
    const bookings = [];
    for (const b of all(s, 'booking')) {
      const c = clone(b);
      if (sv(c, 'approvalImage')) { delete c.approvalImage; c.approval = '有'; }
      if (sv(c, 'checkinImage')) { delete c.checkinImage; c.checkin = '有'; }
      const own = uid === sv(c, 'owner');
      const sameGroup = group === sv(c, 'team');
      if (!top && !lead && !own && !visible(b)) continue;
      let out = c;
      if ((!top && !own) && !(lead && sameGroup)) {
        out = {};
        for (const k of ['room', 'start', 'end', 'team', 'status', 'mode', 'title', 'applicant', 'person', 'arrival']) {
          if (c[k] !== undefined) out[k] = c[k];
        }
      }
      out.canApprove = canApprove(s, u, b);
      bookings.push(out);
    }
    const users = [];
    if (top || lead) for (const x of all(s, 'user')) {
      if (lead && group !== sv(x, 'group') && uid !== sv(x, 'id')) continue;
      users.push(cleanUser(x));
    }
    const transfers = [];
    for (const t of all(s, 'transfer')) if (top || group === sv(t, 'group') || uid === sv(t, 'from') || uid === sv(t, 'to')) transfers.push(t);
    transfers.sort((a, b) => sv(b, 'created').localeCompare(sv(a, 'created')));
    let notices = [];
    if (top) for (const n of all(s, 'notice')) if (sv(n, 'to') === uid) notices.push(n);
    notices.sort((a, b) => sv(b, 'created').localeCompare(sv(a, 'created')));
    if (notices.length > 100) notices = notices.slice(0, 100);
    const tasks = [];
    if (top || lead) for (const t of all(s, 'task')) if (top || group === sv(t, 'group')) tasks.push(t);
    tasks.sort((a, b) => sv(b, 'updated').localeCompare(sv(a, 'updated')));
    const logs = [];
    if (top) {
      logs.push(...historyList(s));
    } else if (lead) {
      const mine = new Set();
      for (const x of all(s, 'user')) if (group === sv(x, 'group')) mine.add(sv(x, 'id'));
      for (const x of all(s, 'booking')) if (group === sv(x, 'team')) mine.add(sv(x, 'id'));
      for (const x of all(s, 'task')) if (group === sv(x, 'group')) mine.add(sv(x, 'id'));
      for (const x of all(s, 'transfer')) if (group === sv(x, 'group')) mine.add(sv(x, 'id'));
      for (const h of historyList(s)) {
        if (mine.has(String(h.actor)) || mine.has(String(h.target_id))) {
          logs.push(h);
          if (logs.length >= 60) break;
        }
      }
    }
    const cfg = get(s, 'config');
    cfg.leadMinutes = MIN_LEAD_MINUTES;
    return {
      me: u, rooms: all(s, 'room'), config: cfg, bookings,
      users, transfers, notices, tasks, groups: GROUPS, version: s.version || 0, logs
    };
  }
  function change(s, u, p) {
    lock(s);
    const who = sv(u, 'id'), action = sv(p, 'action'), reason = sv(p, 'reason');
    let id = sv(p, 'id');
    const cfg = get(s, 'config');

    if (action === '配置') {
      check(superUser(u), '无权限');
      const n = fields(p, ['step', 'alert', 'checkin', 'types', 'days', 'off', 'states']);
      n.id = 'config';
      required(n, ['step', 'alert', 'checkin', 'types', 'states']);
      check(['5', '10', '15', '30', '60'].includes(n.step) && iv(n, 'alert') >= 0, '时间设置无效');
      check(/^\d{1,4}$/.test(n.checkin) && Number(n.checkin) <= 1440, '提前签到分钟数无效');
      const st = parts(n.states);
      check(['可用', '停用', '维护中'].every(x => st.includes(x)), '请保留基础状态');
      for (const k of ['days', 'off']) for (const d of parts(n[k])) {
        if (d) check(/^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)), '日期格式应为 YYYY-MM-DD：' + d);
      }
      save(s, 'config', cfg, n, who, action, reason);
      return;
    }
    if (action === '会议室') {
      check(superUser(u) && /^[0-9]{1,10}$/.test(id), '请使用数字编号');
      const n = fields(p, ['id', 'name', 'kind', 'capacity', 'location', 'tags', 'equipment', 'state']);
      required(n, ['name', 'kind', 'capacity', 'location', 'state']);
      check(iv(n, 'capacity') > 0 && parts(cfg.states).includes(n.state), '容量或状态无效');
      const old = all(s, 'room').find(r => sv(r, 'id') === id) || null;
      save(s, 'room', old, n, who, action, reason);
      return;
    }

    const create = ['申请', '长期占用', '临时借用', '固定排期'].includes(action);
    if (create) id = 'R' + uuid13();
    check(id.indexOf('R') === 0, '编号错误');
    const old = create ? null : get(s, id);
    const n = create
      ? { id, owner: who, applicant: sv(u, 'name'), team: sv(u, 'group'), no: sv(u, 'no'), created: nowStr(), mode: '常规预约' }
      : clone(old);
    const mode = action === '固定排期' ? '固定排期' : action === '临时借用' ? '临时借用' : action === '长期占用' ? '长期占用' : (!sv(n, 'mode') ? '常规预约' : sv(n, 'mode'));
    const status = sv(n, 'status');
    const fixed = mode === '固定排期' || status === '固定排期';
    const temp = !fixed && mode === '临时借用';
    const longTerm = !fixed && !temp && mode === '长期占用';
    const own = who === sv(n, 'owner');
    const open = status === '待审核' || status === '已通过';
    const applyStatus = () => {
      if (fixed) { n.status = '固定排期'; n.flow = ''; n.stage = 0; n.reviewer = who; }
      else if (temp) { n.status = '已通过'; n.flow = ''; n.stage = 0; n.reviewer = who; }
      else if (superUser(u)) { n.status = '已通过'; n.flow = ''; n.stage = 0; n.reviewer = who; }
      else {
        const flow = flowFor(s, u);
        if (!flow.length) { n.status = '已通过'; n.flow = ''; n.stage = 0; n.reviewer = who; }
        else { n.status = '待审核'; n.flow = flow.join(','); n.stage = 0; n.reviewer = ''; }
      }
    };
    const handleApprovalImage = () => {
      const img = sv(p, 'approvalImage');
      if (img) {
        check(img.indexOf('data:image/') === 0 && img.length <= 3000000, '审批单图片格式无效或约超过 2MB');
        n.approvalImage = img;
      }
      check(!!sv(n, 'approvalImage'), '长期占用须上传审批单图片');
    };
    const mergeBooking = () => {
      Object.assign(n, fields(p, ['room', 'start', 'end', 'title', 'type', 'count', 'purpose', 'person', 'phone', 'equipment']));
      n.mode = mode;
    };

    switch (action) {
      case '申请': case '长期占用': case '临时借用': case '固定排期': {
        check(canBook(u), '当前账号无可预约权限');
        check(action !== '临时借用' || canManage(u), '临时借用仅组内负责人或总审核可发起');
        check(action !== '固定排期' || superUser(u), '固定排期仅总审核可操作');
        mergeBooking();
        if (temp) {
          n.type = '临时借用';
          if (!sv(n, 'person')) n.person = sv(u, 'name');
          if (!sv(n, 'phone')) n.phone = sv(u, 'phone');
          if (!sv(n, 'count')) n.count = '1';
        }
        if (longTerm) handleApprovalImage();
        validate(s, n, cfg, temp, longTerm, fixed);
        applyStatus();
        break;
      }
      case '变更': {
        check(superUser(u) || own || (leader(u) && sv(u, 'group') === sv(n, 'team')), '无权限');
        check((open || fixed) && !sv(n, 'arrival') && norm(n.start) > nowStr(), '无法变更');
        mergeBooking();
        if (longTerm) handleApprovalImage();
        validate(s, n, cfg, temp, longTerm, fixed);
        applyStatus();
        break;
      }
      case '取消': {
        check((superUser(u) || own || (leader(u) && sv(u, 'group') === sv(n, 'team'))) && (open || fixed) && !sv(n, 'arrival') && norm(n.end) > nowStr(), '无法取消');
        n.status = '已取消';
        break;
      }
      case '通过': case '驳回': {
        const flow = parts(sv(n, 'flow')), i = iv(n, 'stage');
        const mine = leaderApproves(s, u, n);
        check((superUser(u) || mine) && !own && status === '待审核', '非当前审批人或状态已改变');
        if (action === '通过') check(sv(get(s, sv(n, 'room')), 'state') === '可用', '会议室不可用');
        n.reviewer = who;
        if (action === '驳回') { n.status = '已驳回'; n.stage = i + 1; }
        else if (superUser(u) || i + 1 >= flow.length) { n.status = '已通过'; n.stage = flow.length; }
        else { n.stage = i + 1; n.status = '待审核'; }
        break;
      }
      case '签到': case '离场': {
        const inGroup = leader(u) && sv(u, 'group') === sv(n, 'team');
        const isIn = action === '签到';
        const early = iv(cfg, 'checkin');
        const fromStr = isIn ? new Date(msOfLocal(n.start) - early * 60000).toISOString().slice(0, 19) : norm(n.start);
        const now = nowStr();
        check((superUser(u) || own || inGroup) && status === '已通过' && now >= fromStr && now < norm(n.end),
          isIn ? ('请在可签到时段内操作（可提前 ' + early + ' 分钟签到）') : '请在已通过的使用时段内操作');
        check(isIn === !sv(n, 'arrival'), '签到状态不符');
        if (isIn) {
          const img = sv(p, 'checkinImage');
          if (img) {
            check(img.indexOf('data:image/') === 0 && img.length <= 3000000, '签到照片格式无效或约超过 2MB');
            n.checkinImage = img;
            n.checkinMode = '拍照签到';
          } else {
            n.checkinMode = '按钮签到';
          }
        }
        n[isIn ? 'arrival' : 'departure'] = now;
        if (!isIn) n.status = '已使用';
        break;
      }
      default:
        throw new Error('未知操作');
    }
    n.note = reason;
    save(s, 'booking', old, n, who, action, reason);
    if (create && temp) {
      notifySupers(s, '临时借用预约提醒：' + sv(n, 'applicant') + '（' + sv(n, 'team') + '）' + roomName(s, sv(n, 'room')) + ' ' +
        sv(n, 'start').replace('T', ' ') + ' 至 ' + sv(n, 'end').replace('T', ' ') + '，免审核已生效', sv(n, 'id'));
    }
  }
  function transfer(s, u, b) {
    const kind = sv(b, 'kind'), reason = sv(b, 'reason');
    let target = sv(b, 'target');
    required(b, ['target', 'reason']);
    check(superUser(u) || (leader(u) && kind === 'leader'), '无权限');
    const t = findUser(s, target);
    check(!!t, '目标账号不存在');
    target = sv(t, 'id');
    if (kind === 'super') {
      check(superUser(u), '仅总审核可转移总审核权限');
      check(target !== sv(u, 'id'), '无需转移给本人');
      check(sv(t, 'role') !== 'super', '该账号已是总审核');
      const oldSuper = get(s, sv(u, 'id'));
      const ns = clone(oldSuper); ns.role = 'member'; ns.book = false;
      const nt = clone(t); nt.role = 'super'; nt.book = true;
      save(s, 'user', oldSuper, ns, sv(u, 'id'), '转移总审核', '转给 ' + sv(t, 'name') + '：' + reason);
      save(s, 'user', t, nt, sv(u, 'id'), '接任总审核', reason);
      return { status: '已转移' };
    }
    if (superUser(u)) {
      const group = sv(b, 'group') || sv(u, 'group');
      check(GROUPS.includes(group), '请选择有效组别');
      check(group === sv(t, 'group'), '目标账号须属于该组');
      check(sv(t, 'role') !== 'super', '总审核账号不可兼任组内负责人');
      appointLeader(s, sv(u, 'id'), t, group, reason);
      return { status: '已转移' };
    }
    check(sv(t, 'group') === sv(u, 'group'), '只能选择本组人员');
    check(target !== sv(u, 'id'), '无需转移给本人');
    check(!(sv(t, 'role') === 'leader' && sv(t, 'group') === sv(u, 'group')), '该账号已是本组负责人');
    for (const r of all(s, 'transfer')) check(!(sv(r, 'group') === sv(u, 'group') && sv(r, 'status') === '待审核'), '本组已有待审核的转移申请');
    const n = { id: 'T' + uuid13(), group: sv(u, 'group'), from: sv(u, 'id'), to: target, status: '待审核', created: nowStr(), reviewer: '', note: reason };
    save(s, 'transfer', null, n, sv(u, 'id'), '申请负责人调整', reason);
    notifySupers(s, '负责人调整申请：' + sv(u, 'name') + ' → ' + sv(t, 'name') + '（' + sv(u, 'group') + '）', sv(n, 'id'));
    return { status: '待审核' };
  }
  function decide(s, u, b) {
    check(superUser(u), '仅总审核可审批');
    const r = get(s, sv(b, 'id'));
    check(sv(r, 'status') === '待审核', '该申请已处理');
    required(b, ['reason']);
    const ok = bv(b, 'approve');
    const reason = sv(b, 'reason');
    const t = findUser(s, sv(r, 'to'));
    check(!!t, '目标账号不存在');
    const n = clone(r);
    n.status = ok ? '已通过' : '已驳回';
    n.reviewer = sv(u, 'id');
    n.handled = nowStr();
    n.note = reason;
    if (ok) {
      const from = findUser(s, sv(r, 'from'));
      if (from && sv(from, 'role') === 'leader' && leaderCount(s, sv(r, 'group')) >= 2) replaceLeader(s, sv(u, 'id'), sv(from, 'id'), t, sv(r, 'group'), reason);
      else appointLeader(s, sv(u, 'id'), t, sv(r, 'group'), reason);
    }
    save(s, 'transfer', r, n, sv(u, 'id'), ok ? '通过转移' : '驳回转移', reason);
  }
  function userChange(s, u, b) {
    check(canManage(u), '无权限');
    const t = findUser(s, sv(b, 'id'));
    check(!!t, '账号不存在');
    check(sv(t, 'role') !== 'super', '总审核账号不可调整');
    if (leader(u)) check(sv(t, 'group') === sv(u, 'group'), '只能管理本组账号');
    if (bv(b, 'demote')) {
      check(superUser(u), '仅总审核可取消负责人');
      check(sv(t, 'role') === 'leader', '该账号不是组内负责人');
      const dm = clone(t); dm.role = 'member'; dm.book = false;
      save(s, 'user', t, dm, sv(u, 'id'), '取消组内负责人', sv(b, 'reason'));
      return;
    }
    const old = clone(t);
    const n = clone(old);
    if (has(b, 'book')) {
      check(sv(t, 'role') !== 'leader', '组内负责人默认可预约');
      const v = bv(b, 'book');
      if (v && !bv(t, 'book')) check(bookCount(s, sv(t, 'group')) < 2, '该组已有 2 个可预约账号');
      n.book = v;
    }
    if (has(b, 'name')) {
      const name = sv(b, 'name');
      check(name !== '', '请填写姓名');
      check(name.length <= 20, '姓名不能超过 20 个字');
      n.name = name;
    }
    if (has(b, 'phone')) {
      const phone = sv(b, 'phone');
      check(/^[0-9\-]{6,20}$/.test(phone), '请填写有效联系电话');
      n.phone = phone;
    }
    if (has(b, 'group')) {
      const group = sv(b, 'group');
      if (group !== sv(t, 'group')) {
        check(superUser(u), '仅总审核可调整组别');
        check(GROUPS.includes(group), '请选择有效组别');
        check(sv(n, 'role') !== 'leader', '组内负责人组别不可直接修改，请先转移负责人权限');
        if (bv(n, 'book')) check(bookCount(s, group) < 2, '该组已有 2 个可预约账号');
        n.group = group;
      }
    }
    const pass = sv(b, 'password');
    const pwd = pass !== '';
    if (pwd) {
      check(pass.length >= 6, '密码至少 6 位');
      n.hash = hashPass(pass);
    }
    const info = has(b, 'name') || has(b, 'phone') || has(b, 'group') || has(b, 'book');
    check(info || pwd, '没有需要保存的修改');
    if (!sv(n, 'name')) throw new Error('请填写姓名');
    save(s, 'user', old, n, sv(u, 'id'), pwd && !info ? '初始化密码' : '调整账号', sv(b, 'reason'));
  }
  function task(s, u, b) {
    check(canManage(u), '无权限');
    const group = sv(u, 'group');
    check(group !== '', '请先设置组别');
    const id = sv(b, 'id');
    if (bv(b, 'delete')) {
      check(id !== '', '任务不存在');
      const old = get(s, id);
      check(sv(old, 'group') === group, '无权限');
      delete s.records[id];
      bump(s);
      s.seq = (s.seq || 0) + 1;
      s.history.push({
        seq: s.seq, stamp: nowStr(), actor: sv(u, 'id'), verb: '删除任务', target_id: id,
        reason: sv(b, 'reason'), previous_data: JSON.stringify(masked(old)), new_data: ''
      });
      bump(s);
      return { status: '已删除' };
    }
    required(b, ['title']);
    let status = sv(b, 'status');
    if (status === '') status = '待开始';
    check(['待开始', '进行中', '已完成'].includes(status), '任务状态无效');
    const progress = Math.max(0, Math.min(100, iv(b, 'progress')));
    let assignee = sv(b, 'assignee');
    if (assignee !== '') {
      const a = findUser(s, assignee);
      check(!!a && sv(a, 'group') === group, '执行人须为本组组员');
      assignee = sv(a, 'id');
    }
    const old = id !== '' ? get(s, id) : null;
    if (old) check(sv(old, 'group') === group, '无权限');
    const n = old ? clone(old) : { id: 'K' + uuid13(), group, created: nowStr(), createdBy: sv(u, 'id') };
    n.title = sv(b, 'title');
    n.detail = sv(b, 'detail');
    n.assignee = assignee;
    n.status = status;
    n.progress = progress;
    n.due = sv(b, 'due');
    n.updated = nowStr();
    n.updatedBy = sv(u, 'id');
    save(s, 'task', old, n, sv(u, 'id'), old ? '更新任务' : '新增任务', sv(b, 'reason'));
    return n;
  }
  function notice(s, u, b) {
    check(superUser(u), '无权限');
    if (bv(b, 'all')) {
      for (const n of all(s, 'notice')) if (sv(n, 'to') === sv(u, 'id') && sv(n, 'read') !== 'true') {
        const x = clone(n); x.read = 'true';
        save(s, 'notice', n, x, sv(u, 'id'), '通知已读', '');
      }
      return;
    }
    const n = get(s, sv(b, 'id'));
    check(sv(n, 'to') === sv(u, 'id'), '无权限');
    const x = clone(n); x.read = 'true';
    save(s, 'notice', n, x, sv(u, 'id'), '通知已读', '');
  }

  /* ---------- 导出 Excel（SpreadsheetML）与图片 ---------- */
  function escXml(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function sheetXml(name, rows) {
    return '<Worksheet ss:Name="' + escXml(name) + '"><Table>' + rows.map(r =>
      '<Row>' + r.map(c => '<Cell><Data ss:Type="String">' + escXml(c) + '</Data></Cell>').join('') + '</Row>'
    ).join('') + '</Table></Worksheet>';
  }
  function downloadXls(s, from, to, room) {
    const bookHeaders = '编号 会议室 申请人 组别 工号/学号 使用责任人 联系方式 主题 预约类型 用途类型 人数 用途 设备 开始 结束 状态 审批人 签到 离场 签到方式 签到照片 审批单'.split(' ');
    const bookKeys = 'id room applicant team no person phone title mode type count purpose equipment start end status reviewer arrival departure checkinMode'.split(' ');
    const logHeaders = '编号 时间 操作人 操作 原因 变更前 变更后'.split(' ');
    const rows1 = [bookHeaders];
    const ids = new Set();
    for (const b of all(s, 'booking')) {
      const day = sv(b, 'start').slice(0, 10);
      if (day < from || day > to || (room && room !== sv(b, 'room'))) continue;
      ids.add(sv(b, 'id'));
      const vals = bookKeys.map(k => sv(b, k));
      vals.push(sv(b, 'checkinImage') ? '有' : '无');
      vals.push(sv(b, 'approvalImage') ? '有' : '无');
      rows1.push(vals);
    }
    const rows2 = [logHeaders];
    for (const h of historyList(s)) {
      if (ids.has(sv(h, 'target_id'))) rows2.push(['target_id', 'stamp', 'actor', 'verb', 'reason', 'previous_data', 'new_data'].map(k => h[k]));
    }
    const xml = '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
      sheetXml('预约台账', rows1) + sheetXml('变更记录', rows2) + '</Workbook>';
    const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'rooms.xls';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('a[href*="/api/export"]') : null;
    if (!a) return;
    e.preventDefault();
    try {
      const s = loadStore();
      const u = me(s);
      check(superUser(u), '无权限');
      const url = new URL(a.getAttribute('href'), location.href);
      downloadXls(s, url.searchParams.get('from') || '1900-01-01', url.searchParams.get('to') || '9999-12-31', url.searchParams.get('room') || '');
    } catch (err) {
      alert(err && err.message ? err.message : '导出失败');
    }
  }, true);

  function fixImages(root) {
    if (!root || !root.querySelectorAll) return;
    const imgs = [];
    if (root.tagName && root.tagName.toLowerCase() === 'img' && /\/api\/(approval|checkin)/.test(root.getAttribute('src') || '')) imgs.push(root);
    root.querySelectorAll('img').forEach(img => {
      if (/\/api\/(approval|checkin)/.test(img.getAttribute('src') || '')) imgs.push(img);
    });
    if (!imgs.length) return;
    let s;
    try { s = loadStore(); } catch (e) { return; }
    for (const img of imgs) {
      const raw = img.getAttribute('src');
      if (!raw || raw.indexOf('data:') === 0) continue;
      let url;
      try { url = new URL(raw, location.href); } catch (e) { continue; }
      const key = url.pathname.indexOf('/api/approval') >= 0 ? 'approvalImage' : 'checkinImage';
      const rec = s.records[url.searchParams.get('id') || ''];
      const data = rec ? sv(rec.payload, key) : '';
      if (data) img.setAttribute('src', data);
      else img.removeAttribute('src');
    }
  }
  if (window.MutationObserver) {
    const mo = new MutationObserver(muts => {
      for (const m of muts) {
        if (m.type === 'attributes') fixImages(m.target);
        else if (m.type === 'childList') m.addedNodes.forEach(node => fixImages(node));
      }
    });
    const start = () => {
      fixImages(document);
      mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }

  /* ---------- fetch 拦截 ---------- */
  function route(s, method, path, query, body) {
    switch (path) {
      case 'init': return method === 'GET' ? initInfo(s) : doInit(s, body);
      case 'login': return login(s, body);
      case 'logout': sessionStorage.removeItem(SESSION_KEY); return {};
      case 'register': return register(s, body);
      case 'profile': { const u = me(s); profile(s, u, body); return {}; }
      case 'state': { const u = me(s); return state(s, u); }
      case 'version': { me(s); return { version: s.version || 0 }; }
      case 'change': { const u = me(s); change(s, u, body); return {}; }
      case 'user': { const u = me(s); userChange(s, u, body); return {}; }
      case 'transfer': { const u = me(s); return transfer(s, u, body); }
      case 'transfer/decide': { const u = me(s); decide(s, u, body); return {}; }
      case 'task': { const u = me(s); return task(s, u, body); }
      case 'notice': { const u = me(s); notice(s, u, body); return {}; }
      default: throw new Error('接口不存在');
    }
  }
  window.fetch = async function (input, init) {
    const rawUrl = typeof input === 'string' ? input : (input && input.url ? input.url : String(input));
    let url;
    try { url = new URL(rawUrl, location.href); } catch (e) { return origFetch(input, init); }
    if (url.pathname.indexOf('/api/') !== 0) return origFetch(input, init);
    const path = url.pathname.slice(5);
    const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    let body = {};
    if (init && typeof init.body === 'string' && init.body) {
      try { body = JSON.parse(init.body); } catch (e) { body = {}; }
    }
    const headers = { 'Content-Type': 'application/json;charset=utf-8' };
    try {
      const s = loadStore();
      const v0 = s.version || 0;
      const result = route(s, method, path, url.searchParams, body);
      if ((s.version || 0) !== v0) persist(s);
      return new Response(JSON.stringify(result === undefined ? {} : result), { status: 200, headers });
    } catch (e) {
      return new Response(JSON.stringify({ message: e && e.message ? e.message : '操作失败' }), { status: 400, headers });
    }
  };
})();
