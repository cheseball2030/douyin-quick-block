// 在隔离环境中，只由拉黑成功后的回调调用。每次点击最多提交一种反馈。
const dyQuickFeedback = (() => {
  'use strict';

  const label = '我不喜欢';
  const ok = code => code === 0 || code === '0';
  const numeric = id => (typeof id === 'string' || Number.isSafeInteger(id)) && /^[1-9]\d{0,23}$/.test(id);
  const site = 'https://www.douyin.com';
  const source = () => location.pathname.startsWith('/video/') ? 'video_detail' :
    location.pathname.startsWith('/follow') ? 'homepage_follow' : 'homepage_hot';

  // 固定请求目标，不接受页面传来的网址、表单或可执行代码。
  async function send(path, query, form, json = false) {
    const url = new URL(path, site);
    url.search = new URLSearchParams({aid:'6383', device_platform:'webapp', channel:'channel_pc_web',
      pc_client_type:'1', version_code:'170400', version_name:'17.4.0', ...query});
    const response = await fetch(url, {
      method: form ? 'POST' : 'GET', credentials:'include', cache:'no-store', redirect:'error',
      signal:AbortSignal.timeout(4500),
      headers:json ? {'Content-Type':'application/json; charset=UTF-8'} : undefined,
      body: !form ? undefined : json ? JSON.stringify(form) : new URLSearchParams(form)
    });
    if (!response.ok) throw new Error('feedback');
    return response.json();
  }

  function reasonList(data) {
    if (!data || (data.status_code != null && !ok(data.status_code)) ||
        (data.code != null && !ok(data.code))) return [];
    for (const body of [data, data.data]) {
      if (Array.isArray(body)) return body;
      let records = body?.records;
      if (typeof records === 'string') {
        try { records = JSON.parse(records); } catch { records = null; }
      }
      const list = [records, body?.reason_list, body?.reasons, body?.report_reasons, body?.category_list].find(Array.isArray);
      if (list) return list;
    }
    return [];
  }

  function exactReason(data, ad) {
    const matches = [];
    const counts = new Map();
    for (const row of reasonList(data)) {
      if (!row) continue;
      const text = ad ? row.text : row.label ?? row.text ?? row.reason_str ?? row.serial_str ?? row.name ?? row.category_name;
      const code = ad ? row.reason_type_id : row.value ?? row.reason_type ?? row.reason_code ??
        row.code ?? row.serial_id ?? row.category ?? row.data?.reason_code;
      if (!numeric(code)) continue;
      counts.set(String(code), (counts.get(String(code)) || 0) + 1);
      if (row.piracy || row.required || row.need_evidence || row.need_desc || row.disabled ||
          row.children?.length || (ad && String(code) === '18')) continue;
      if (typeof text === 'string' && text.trim() === label) matches.push(code);
    }
    return matches.length === 1 && counts.get(String(matches[0])) === 1 ? matches[0] : null;
  }

  function videoContext(item, user, read, excluded) {
    const root = item.root;
    const player = root.querySelector(':scope > .playerContainer') || root;
    const nodes = [root, ...player.querySelectorAll(':scope > .slider-video, [data-e2e="video-info"], [data-e2e="video-play-more"]')];
    const rows = [];
    let otherMedia = false;
    for (const node of nodes) {
      if (node.closest(excluded + ', [data-e2e="feed-live"], [data-e2e="related-video"]')) continue;
      for (const row of read(node, 'feedback') || []) {
        if (row?.videoId !== item.videoId) { otherMedia = true; continue; }
        if (row.secId !== item.secId || (row.owner && row.owner !== user.uid)) return null;
        rows.push(row);
      }
    }
    if (!rows.length) return otherMedia ? null : {nativeOnly:true};
    const unique = key => [...new Set(rows.map(r => r[key]).filter(v => v !== '' && v != null))];
    const viewers = unique('viewer'), types = unique('type'), creatives = unique('creative');
    if (viewers.length > 1 || types.length > 1 || creatives.length > 1 || viewers[0] === user.uid) return null;
    if ([101,107].includes(Number(types[0]))) return null;
    const ad = rows.some(row => row.ad);
    const creative = creatives[0];
    const extra = rows.find(row => row.creative === creative && row.extra)?.extra;
    return {ad, viewer:viewers[0], creative, extra, type:Number(types[0]) === 68 ? 126 : 101};
  }

  function nativeDislike(item, excluded) {
    const player = item.root.querySelector(':scope > .playerContainer') || item.root;
    const scope = item.root.matches('[data-e2e="feed-active-video"]') ? '[data-e2e="feed-active-video"]' : '[data-e2e="player-container"]';
    const options = [...player.querySelectorAll('[data-e2e="video-player-no-like"]')].filter(node =>
      node.textContent.trim() === '不感兴趣' &&
      !node.closest(excluded + ', [data-e2e="feed-live"], [data-e2e="related-video"], a, [aria-disabled="true"], :disabled') &&
      node.closest(scope) === item.root);
    if (options.length !== 1) return '';
    options[0].click();
    return '已选择「不感兴趣」';
  }

  function liveDislike(item, read) {
    // 这是抖音直播菜单的「不想看该主播」事件。页面在 document 上分发，
    // 有其他活动直播或悬浮预览时避免同时影响多个直播。
    const entry = item.root.querySelector('[data-e2e="live-slider"]') || item.root;
    if (!entry.isConnected) return '';
    if (entry === item.root && !(read(item.root, 'live') || []).some(row =>
        row.active && row.room && row.room === item.roomId && row.secId === item.secId)) return '';
    for (const other of document.querySelectorAll('[data-e2e="feed-live"], #slider-card, [data-e2e="live-slider"]')) {
      if (other === item.root || item.root.contains(other)) continue;
      if (other.matches('.isSmallWindow, [data-e2e="live-slider"]') ||
          (read(other,'live') || []).some(row => row.active)) return '';
    }
    entry.dispatchEvent(new CustomEvent('liveViewDotliveDislikeAnchor'));
    return '已触发「不想看该主播」';
  }

  return async function feedback(item, user, stillCurrent, read, excluded) {
    if (!stillCurrent()) return '';
    if (item.isLive) return liveDislike(item, read);
    if (!numeric(item.videoId)) return '';
    const ctx = videoContext(item, user, read, excluded);
    if (!ctx) return '';
    if (ctx.nativeOnly) return nativeDislike(item, excluded);
    const {ad, viewer, type, creative, extra} = ctx;
    const object_id = item.videoId;
    const hasCreative = numeric(creative) && typeof extra === 'string' && extra.length > 0;
    if (ad && !hasCreative) return nativeDislike(item, excluded);
    let code = null;
    if (numeric(viewer)) {
      try {
        const data = ad
          ? await send('/aweme/v1/web/ad/report/', {origin:'aweme_pc_web', report_ad_type:0,
              content_type:'ad', report_from:'creative', platform:'webapp'})
          : await send('/aweme/v1/report/reason/', {report_type:type, scene:1, object_id});
        code = exactReason(data, ad);
      } catch { /* 未能获取可用理由，只使用推荐反馈。 */ }
    }
    if (!stillCurrent()) return '';
    const current = videoContext(item, user, read, excluded);
    if (!current || current.creative !== creative || current.viewer !== viewer ||
        current.type !== type || current.ad !== ad) return '';
    // 只使用当前作品实际提供的完整选项；任何提交都不重试，也不追加第二种反馈。
    if (code != null) {
      const result = ad
        ? await send('/aweme/v1/web/ad/report/feedback/', {}, {origin:'aweme_pc_web', data:{
            user_id:viewer, content_type:'ad', report_from:'creative', platform:'webapp', version:'17.4.0',
            aid:6383, report_type_id:code, report_type_name:label, report_pictures:'',
            extra:{cid:creative,log_extra:extra}}}, true)
        : await send('/aweme/v1/report/submit/', {}, {app_id:6383, object_id, owner_id:user.uid,
            user_id:viewer, reported_id:viewer, report_type:type, reason:code, reason_text:label,
            report_data:JSON.stringify({source:source()})});
      return ok(ad ? result?.code : result?.status_code) ? '已提交「我不喜欢」' : '举报未确认';
    }
    const result = ad
      ? await send('/aweme/v1/web/ad/dislike/', {}, {creative_id:creative,dislike_id:'4:3',
          log_extra:extra,is_positive:0}, true)
      : await send('/aweme/v1/web/commit/dislike/item/', {aweme_id:object_id}, {aweme_id:object_id});
    return ok(result?.status_code ?? result?.code) ? '已反馈「不感兴趣」' : '推荐反馈未确认';
  };
})();
