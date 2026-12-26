(() => {
  'use strict';

  const site = 'https://www.douyin.com';
  const hostId = 'dy-quick-block-v1';
  if (window !== top || location.origin !== site || !document.body || document.getElementById(hostId)) return;

  const feed = '[data-e2e="feed-active-video"]';
  const live = '[data-e2e="feed-live"]';
  const preview = '[data-e2e="live-slider"], [data-e2e="live-preview-player"], .LivePlayer_Preview';
  const detail = '[data-e2e="video-detail"]';
  const rails = '#layoutSideCard, #videoSideCard, #videoSideBar, #relatedVideoCard, #detailrelatedVideoCard, #chapterVideoSideCard, #searchSideCard';
  const excluded = rails + ', [data-e2e*="comment" i], [data-e2e="danmaku-container"], ' +
    '[data-e2e="aweme-relate"], [data-danmu-id], [data-danmaku-id], .comment-item, .video-desc, ' +
    '[data-e2e="yellowCart-container"], [data-e2e*="product" i], [data-e2e*="goods" i]';

  function onScreen(node, slide = false) {
    if (!node.checkVisibility({visibilityProperty:true, opacityProperty:true})) return false;
    const rect = node.getBoundingClientRect();
    const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
    const top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom);
    if (right - left < 100 || bottom - top < 100) return false;
    if (slide && bottom - top < Math.min(innerHeight, rect.height) * 0.55) return false;
    // 弹层、其他视频覆盖了播放区时，不选取下方的视频。
    const y = (top + bottom) / 2;
    let hit = document.elementFromPoint((left + right) / 2, y);
    const side = hit?.closest(rails);
    if (side) {
      const edge = side.getBoundingClientRect().left;
      if (edge - left < 160) return false;
      hit = document.elementFromPoint((left + edge) / 2, y);
    }
    return node.contains(hit) && !hit.closest(rails);
  }

  function nameOf(text) {
    return typeof text === 'string' ? text.trim().replace(/^[@＠]/, '').replace(/[\u200B-\u200D\uFEFF\s]/g, '') : '';
  }

  // 仅在按钮操作中同步取当前卡片的作者信息，不保留信息流副本。
  function ownerRecords(root, kind) {
    let records = [];
    function result(event) {
      if (event.target !== root || typeof event.detail !== 'string' || event.detail.length > 32768) return;
      try { records = JSON.parse(event.detail); } catch { records = null; }
    }
    const reply = 'dyqb:' + kind + '-owner';
    root.addEventListener(reply, result);
    try { root.dispatchEvent(new Event('dyqb:read-' + kind)); }
    finally { root.removeEventListener(reply, result); }
    return records;
  }

  function liveTarget(root) {
    const records = ownerRecords(root, 'live');
    if (!Array.isArray(records)) return null;
    const ids = new Set(), names = new Set(), rooms = new Set(), webIds = new Set();
    for (const rec of records) {
      if (!rec || typeof rec.secId !== 'string') return null;
      ids.add(rec.secId);
      if (rec.room) rooms.add(rec.room);
      if (rec.web) webIds.add(rec.web);
      if (rec.name) names.add(nameOf(rec.name));
    }

    // 直播标题的昵称是独立的 @链接。进入直播间的蒙层不是主播主页。
    const visible = node => (!node.closest(live) || node.closest(live) === root) && !node.closest(excluded) &&
      node.checkVisibility({visibilityProperty: true, opacityProperty: true});
    const titles = new Set();
    for (const link of root.querySelectorAll('a[href*="/user/"]')) {
      if (!visible(link) || link.matches('[data-e2e="live-slider"]')) continue;
      const text = link.textContent.trim();
      if (!/^[@＠]/.test(text)) continue;
      if (!link.matches('.LiveLinkA, [data-e2e="feed-live-nickname"]') &&
          !link.closest('.mW1rnCF4, .USi52T4u') &&
          !link.previousElementSibling?.textContent.includes('直播中')) continue;
      let url;
      try { url = new URL(link.href); } catch { return null; }
      const id = url.pathname.match(/^\/user\/([A-Za-z0-9_-]{10,160})\/?$/)?.[1];
      if (url.origin !== site || !id || url.searchParams.has('vid') || url.searchParams.has('from_gid') ||
          url.searchParams.get('enter_method') === 'video_title') return null;
      ids.add(id);
      titles.add(nameOf(text));
    }

    if (!titles.size && records.length) {
      // 部分广告版本把昵称渲染为纯文本。此时账号只能取自房主数据。
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (!/^\s*[@＠]/.test(node.data) || !visible(node.parentElement)) continue;
        const text = nameOf(node.data) || nameOf(node.parentElement.textContent);
        if (text) titles.add(text);
      }
    }
    // 广告浮层可能暂时隐藏标题。只接受当前活动直播的明确账号、房间和昵称。
    if (!titles.size && names.size === 1 && rooms.size === 1 &&
        (root.matches(live) || root.querySelector('[data-e2e="live-slider"]')) &&
        records.some(rec => rec.active && rec.room && rec.name)) {
      titles.add([...names][0]);
    }
    if (ids.size !== 1 || titles.size !== 1 || rooms.size > 1 || webIds.size > 1) return null;
    const [secId] = ids, [name] = titles;
    if (!name || !/^[A-Za-z0-9_-]{10,160}$/.test(secId) || (names.size && (names.size !== 1 || !names.has(name)))) return null;
    const roomId = [...rooms][0] || '';
    return {root, secId, name, roomId, isLive:true, videoId:'live/' + roomId + '/' + [...webIds].join('')};
  }

  let reason = '';
  function unavailable(message) {
    reason = message;
    return null;
  }

  function mainSlide(node) {
    // 详情页的相关推荐外框本身也可能标成 feed-active-video。
    if (node.closest(live + ', ' + excluded + ', [data-e2e="related-video"]') ||
        node.querySelector(':scope > #detailrelatedVideoCard') || node.classList.contains('isMiniWindow')) return false;
    return onScreen(node.querySelector(':scope > .playerContainer') || node, true);
  }

  function mainLive(card) {
    if (card.closest(feed + ',' + detail + ',' + excluded + ', .isMiniWindow, .isSmallWindow, .__pre_create_player__') || !onScreen(card, true)) return false;
    const r = card.getBoundingClientRect();
    if (r.height < innerHeight * 0.5 || r.top > innerHeight / 2 || r.bottom < innerHeight / 2) return false;
    if (r.width >= innerWidth * 0.45 && r.left <= innerWidth / 2 && r.right >= innerWidth / 2) return true;
    // 窄窗口展开右栏后，主直播可能完全在窗口中心线左侧。
    return card.id === 'slider-card' && (card.matches(live) || card.querySelector('[data-e2e="live-slider"]')) &&
      r.left < innerWidth * 0.25 && r.width >= Math.max(180, innerWidth * 0.3) &&
      r.height >= innerHeight * 0.65 && [...document.querySelectorAll(rails)].some(panel => {
        const pane = panel.getBoundingClientRect();
        return pane.width > 100 && pane.height >= innerHeight * 0.5 && pane.left < innerWidth &&
          Math.abs(pane.left - r.right) <= 32;
      });
  }

  function visibleLiveCards() {
    const candidates = new Set(document.querySelectorAll(live));
    // 部分直播广告先挂载播放器，再补 feed-live 属性。只从直播蒙层向上找本条卡片。
    for (const el of document.querySelectorAll(preview)) {
      if (el.closest(live + ', ' + feed + ', ' + excluded)) continue;
      const card = el.closest('#slider-card') || el.closest('[data-e2e="feed-item"]') ||
        el.closest('[data-e2e="live-preview-player"]');
      if (card && !card.querySelector(feed + ', ' + live)) candidates.add(card);
    }
    return [...candidates].filter(mainLive);
  }

  function metadataAuthor(nodes, videoId, nickname) {
    if (!/^[1-9]\d{5,23}$/.test(videoId)) return null;
    const authors = new Set();
    for (const node of new Set(nodes)) {
      const rows = ownerRecords(node, 'video');
      if (!Array.isArray(rows)) return null;
      for (const record of rows) {
        if (record?.videoId !== videoId) continue;
        if (typeof record.secId !== 'string' || !/^[A-Za-z0-9_-]{10,160}$/.test(record.secId)) return null;
        if (nickname && ![record.name, record.remark].some(value => nameOf(value) === nickname)) return null;
        authors.add(record.secId);
      }
    }
    return authors.size === 1 ? [...authors][0] : null;
  }

  function target() {
    reason = '';
    if (document.hidden) return null;
    const cards = visibleLiveCards();
    const active = [...document.querySelectorAll(feed)].filter(mainSlide);
    if (cards.length + active.length > 1) return unavailable('多个播放画面');
    if (cards.length) return liveTarget(cards[0]) || unavailable('主播信息不足或不一致');

    let root = active[0], links, nick, videoId, metadata;
    if (root) {
      const player = root.querySelector(':scope > .playerContainer') || root;
      const own = el => el.closest(feed) === root && !el.closest(excluded + ', ' + live + ', [data-e2e="related-video"]');
      const find = selector => [...player.querySelectorAll(selector)].filter(own);
      const info = find('[data-e2e="video-info"]');
      videoId = root.getAttribute('data-e2e-vid') || '';
      for (const item of info) {
        const id = item.getAttribute('data-e2e-aweme-id');
        if (id && videoId && id !== videoId) return unavailable('作品正在切换');
        videoId ||= id || '';
      }
      if (find('.videoCooperationHideTitleContainer, [data-e2e="video-cooperation"]').length) {
        return unavailable('合拍或共同创作');
      }
      const markers = find('[data-e2e="video-avatar"], [data-e2e="feed-video-nickname"], [data-e2e="feed-author-name"]');
      links = markers.flatMap(el => [el.closest('a[href]'), ...el.querySelectorAll('a[href]')])
        .filter(el => el && player.contains(el) && own(el) && el.getAttribute('href').includes('/user/'));
      const title = markers.find(el => el.dataset.e2e !== 'video-avatar');
      nick = title?.querySelector('.account-name-text') || title || find('.account-name-text')[0];
      metadata = [...find(':scope > .slider-video'), ...info, root];
    } else {
      const id = location.pathname.match(/^\/video\/(\d+)\/?$/)?.[1];
      if (!id) return unavailable('主播放区被遮挡或尚未加载');
      const players = [...document.querySelectorAll(detail + ' [data-e2e="player-container"]')]
        .filter(node => !node.closest(excluded + ', [data-e2e="related-video"]') && onScreen(node));
      if (players.length !== 1) return unavailable('详情页播放区被遮挡或尚未加载');
      root = players[0];
      videoId = id;
      const areas = [...root.closest(detail).querySelectorAll('[data-e2e="related-video"] [data-e2e="user-info"]')]
        .filter(area => !area.closest(excluded));
      if (!root.classList.contains('video_' + id)) return unavailable('作品正在切换');
      links = areas.flatMap(area => [...area.querySelectorAll('a[href*="/user/"]')]).filter(el => !el.closest(excluded));
      nick = areas[0]?.querySelector('[data-click-from="title"]');
      metadata = [root];
    }

    const classId = root.className.match(/\bvideo_(\d+)\b/)?.[1];
    if (classId && videoId && classId !== videoId) return unavailable('作品正在切换');
    videoId ||= classId || '';
    let secId;
    for (const link of new Set(links)) {
      let url;
      try { url = new URL(link.href); } catch { return null; }
      const id = url.pathname.match(/^\/user\/([A-Za-z0-9_-]{10,160})\/?$/)?.[1];
      const vid = url.searchParams.get('vid');
      if (url.origin !== site || !id || (secId && secId !== id) || (videoId && vid && vid !== videoId)) {
        return unavailable('作者链接与当前作品不一致');
      }
      secId = id;
      videoId ||= vid || '';
    }
    const name = nick && !nick.querySelector('img') ? nameOf(nick.textContent) : '';
    secId ||= metadataAuthor(metadata, videoId, name);
    if (!secId) return unavailable('缺少匹配的作品和作者信息');
    return {root, videoId, secId, name};
  }

  function same(a, b) {
    return a && b && a.root === b.root &&
      a.videoId === b.videoId && a.secId === b.secId && a.name === b.name;
  }

  // 浏览器只在用户操作时随请求带上抖音登录态。扩展不读 Cookie、不持久化资料。
  async function request(url, body) {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET', body,
      credentials: 'include', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
  }

  function endpoint(origin, path) {
    const url = new URL('/aweme/v1/web/user/' + path + '/', origin);
    url.search = new URLSearchParams({
      device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
      pc_client_type: '1', pc_libra_divert: 'Windows', update_version_code: '170400',
      support_h265: '1', support_dash: '1', version_code: '170400', version_name: '17.4.0'
    });
    return url;
  }

  const zero = value => value === 0 || value === '0';
  const one = value => value === 1 || value === '1';

  async function profile(item) {
    const url = endpoint(site, 'profile/other');
    for (const [key, value] of Object.entries({
      sec_user_id: item.secId, source: 'channel_pc_web', publish_video_strategy_type: '2',
      personal_center_strategy: '1', profile_other_record_enable: '0', land_to: '1'
    })) url.searchParams.set(key, value);
    const data = await request(url);
    if (String(data?.status_code) === '2483') return {error: '请先登录抖音'};
    if (!zero(data?.status_code)) return {error: '抖音未返回作者资料，未提交'};
    const user = data.user || data.data?.user;
    const uid = user?.uid;
    const validId = (typeof uid === 'string' || Number.isSafeInteger(uid)) && /^[1-9]\d{0,23}$/.test(uid);
    if (!validId || user.sec_uid !== item.secId || !user.nickname ||
        (item.name && ![user.nickname, user.remark_name].some(name => nameOf(name) === item.name))) {
      return {error: '作者信息不一致，未提交'};
    }
    return {uid: String(uid), nickname: user.nickname, blocked: user.is_block === true || one(user.is_block)};
  }

  async function block(item) {
    let user;
    try {
      user = await profile(item);
    } catch {
      return show('未能核实作者，未提交。请检查登录或网络', 'error', item);
    }
    if (user.error) return show(user.error, 'error');
    const who = '@' + user.nickname;
    if (user.blocked) return show(who + ' 已在黑名单中', 'ok');
    if (!same(item, target())) return show('视频已切换，未提交', 'error');

    const url = endpoint('https://www-hj.douyin.com', 'block');
    const form = new URLSearchParams({user_id: user.uid, sec_user_id: item.secId, block_type: '1', source: '0'});
    try {
      const result = await request(url, form);
      if (zero(result?.status_code) && one(result.block_status)) return afterBlock(item, user);
      if (String(result?.status_code) === '2483') return show('请先登录抖音再试', 'error');
      if (result?.status_code != null && !zero(result.status_code)) {
        const reason = typeof result.status_msg === 'string' ? result.status_msg.slice(0, 48) : '';
        return show('拉黑失败' + (reason ? '，' + reason : ''), 'error', item);
      }
    } catch {
      // 超时、跨域失败或非 JSON 响应均不能推断操作结果，不重复提交。
    }
    try {
      const check = await profile(item);
      if (check.uid === user.uid && check.blocked) return afterBlock(item, user);
    } catch { /* 保留未确认提示。 */ }
    show('未能确认 ' + who + ' 的拉黑结果', 'error', item);
  }

  // 反馈在拉黑成功后独立处理，不等待它完成就能继续刷。失败不重复提交。
  function afterBlock(item, user) {
    const message = '已拉黑 @' + user.nickname;
    show(message, 'ok');
    const current = () => item.root.isConnected && same(item, target());
    const original = dismiss;
    void dyQuickFeedback(item, user, current, ownerRecords, excluded)
      .catch(() => '反馈未确认')
      .then(status => {
        if (!status || original !== dismiss || notice.textContent !== message) return;
        notice.textContent = message + ' · ' + status;
      });
  }

  const host = document.createElement('div');
  host.id = hostId;
  const ui = host.attachShadow({mode: 'closed'});
  const style = document.createElement('style');
  style.textContent = `
    :host { color-scheme: dark; }
    * { box-sizing: border-box; font: 500 13px/1.5 "Microsoft YaHei UI", system-ui, sans-serif; }
    button, .notice {
      border: 1px solid #ffffff36; border-radius: 18px; color: #fff;
      background: rgba(24,25,33,.78); box-shadow: 0 2px 8px #0002;
      display: flex; align-items: center; gap: 6px;
    }
    button {
      pointer-events: auto; cursor: pointer; height: 32px; padding: 0 12px;
      margin-left: auto; white-space: nowrap; user-select: none;
    }
    button:hover:enabled { background: #522236; border-color: #ff8ea5; }
    button:active:enabled { background: #ac183a; }
    button:focus-visible, a:focus-visible { outline: 2px solid white; outline-offset: 2px; }
    button:disabled { cursor: wait; }
    .symbol {
      width: 16px; height: 16px;
      background: center/contain no-repeat url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='12 12 104 104'><g transform='rotate(-45 64 64)' fill='none' stroke-width='16' stroke-linecap='round'><path d='M31 43a39 39 0 0 1 66 0' stroke='%2336F0DE'/><path d='M31 85a39 39 0 0 0 66 0' stroke='%23FF3C64'/><path d='M18 64h92' stroke='white'/></g></svg>");
    }
    .notice {
      position: absolute; right: 0; top: 40px; border-radius: 11px;
      padding: 9px 13px; width: max-content; max-width: min(350px, 85vw);
      background: #1c1e28f5; overflow-wrap: anywhere;
    }
    .notice::before { content: ""; width: 7px; height: 7px; background: #53e3c4; border-radius: 50%; flex: none; }
    .notice[data-kind=error]::before { background: #ff7189; }
    .notice:empty { display: none; }
    a { pointer-events: auto; color: #8ce6ff; white-space: nowrap; margin-left: 4px; }
  `;
  const button = document.createElement('button');
  button.type = 'button';
  button.title = '拉黑并自动反馈（Alt + X）\n优先「我不喜欢」，其次「不感兴趣」，直播选「不想看该主播」';
  button.setAttribute('aria-label', '拉黑当前视频作者或直播主播并自动反馈');
  button.setAttribute('aria-keyshortcuts', 'Alt+X');
  const symbol = document.createElement('span');
  symbol.className = 'symbol';
  symbol.setAttribute('aria-hidden', 'true');
  const label = document.createTextNode('拉黑');
  button.append(symbol, label);
  const notice = document.createElement('div');
  notice.className = 'notice';
  notice.setAttribute('role', 'status');
  ui.append(style, button, notice);

  let dismiss, pressed;
  function show(message, kind, item) {
    clearTimeout(dismiss);
    notice.dataset.kind = kind;
    notice.textContent = message;
    if (item) {
      const link = document.createElement('a');
      link.href = site + '/user/' + item.secId;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = '查看主页';
      notice.append(link);
    }
    dismiss = setTimeout(() => notice.replaceChildren(), kind === 'ok' ? 2600 : 6000);
  }

  function rememberTarget() {
    const item = target();
    // 按住后拖出按钮可能不产生 click，避免长期引用上一条视频的播放器。
    pressed = item && {...item, root: new WeakRef(item.root)};
  }
  button.addEventListener('pointerdown', event => {
    if (event.isTrusted && event.button === 0) rememberTarget();
  });
  button.addEventListener('pointercancel', () => { pressed = null; });
  button.addEventListener('blur', () => { pressed = null; });
  button.addEventListener('keydown', event => {
    if (!event.isTrusted || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.stopPropagation();
    if (event.repeat) event.preventDefault();
    else rememberTarget();
  });
  button.addEventListener('click', event => {
    event.stopPropagation();
    if (!event.isTrusted || event.button !== 0 || event.detail > 1 || button.disabled) return;
    const item = target();
    const start = pressed && {...pressed, root: pressed.root.deref()};
    pressed = null;
    if (!item) return show('无法确定唯一作者，未提交' + (reason ? '（' + reason + '）' : ''), 'error');
    if (!same(start, item)) return show('视频已切换，未提交', 'error');
    void submit(item);
  });

  // 只在抖音顶层文档内响应用户按下的 Alt+X。普通按键不读取页面。
  document.addEventListener('keydown', event => {
    if (!event.altKey || event.code !== 'KeyX' || event.ctrlKey || event.shiftKey || event.metaKey ||
        !event.isTrusted || event.repeat || event.isComposing || event.keyCode === 229 ||
        event.defaultPrevented || button.disabled || document.hidden || !document.hasFocus()) return;
    const edit = 'input, textarea, select, [role="textbox"], [role="searchbox"], [role="combobox"]';
    if (document.designMode === 'on' || event.composedPath().some(node => node instanceof HTMLElement &&
        (node.isContentEditable || node.matches(edit)))) return;
    const visible = node => node.checkVisibility({visibilityProperty:true, opacityProperty:true});
    if (!visible(button) || [...document.querySelectorAll('dialog[open], [aria-modal="true"], [role="dialog"], [role="alertdialog"]')]
        .some(visible)) return;
    const {x, y, width, height} = button.getBoundingClientRect();
    if (document.elementFromPoint(x + width / 2, y + height / 2) !== host) return;
    const item = target();
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    pressed = null;
    void submit(item);
  });

  async function submit(item) {
    if (button.disabled) return;
    button.disabled = true;
    host.setAttribute('data-busy', '');
    notice.replaceChildren();
    label.data = '处理中';
    try {
      await block(item);
    } catch {
      show('操作中断，请核实拉黑结果', 'error', item);
    } finally {
      button.disabled = false;
      label.data = '拉黑';
      host.removeAttribute('data-busy');
    }
  }
  document.body.append(host);
})();
