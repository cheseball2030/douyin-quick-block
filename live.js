// 只有页面自身的 JS 环境才能看到播放器上的 React 属性。
// 这里只响应同步查询，不执行账号操作，不读 Cookie 或令牌，不监听网络。
(() => {
  'use strict';
  if (window !== top || location.origin !== 'https://www.douyin.com') return;

  function digits(value) {
    return (typeof value === 'string' || Number.isSafeInteger(value)) &&
      /^[1-9]\d{0,23}$/.test(value) ? String(value) : '';
  }

  function propsOf(node, visit, boundary = node) {
    for (const key of Object.keys(node)) {
      if (key.startsWith('__reactProps$')) visit(node[key]);
      if (!key.startsWith('__reactFiber$')) continue;
      let fiber = node[key];
      const props = node[key.replace('__reactFiber$', '__reactProps$')];
      if (props && fiber?.alternate?.memoizedProps === props) fiber = fiber.alternate;
      for (let i = 0; fiber && i < 10; i++, fiber = fiber.return) {
        if (i && fiber.stateNode instanceof Element && !boundary.contains(fiber.stateNode)) break;
        visit(fiber.memoizedProps);
      }
    }
  }

  // 头像没有主页链接时，读取主播放器绑定的当前作品。绝不遍历推荐列表或上下条。
  function readVideo(node, feedback = false) {
    const records = [];
    function read(props) {
      const media = props?.awemeInfo;
      const videoId = digits(media?.awemeId);
      const author = media?.authorInfo;
      if (!videoId || typeof author?.secUid !== 'string' || !author.secUid) return;
      const row = {videoId, secId: author.secUid, name: author.nickname, remark: author.remarkName};
      if (feedback) {
        row.viewer = digits(props.loginUserInfo?.info?.uid) || digits(props.userInfo?.info?.uid);
        row.owner = digits(author.uid);
        row.type = media.awemeType;
        let ad = media.rawAdData;
        if (typeof ad === 'string' && ad.length < 1048576) {
          try {
            ad = JSON.parse(ad, (key, value, context) =>
              key === 'creative_id' && typeof value === 'number' ? context?.source ?? value : value);
          } catch { ad = null; }
        }
        row.ad = [true, 1, '1'].includes(media.isAds) || !!(ad?.creative_id || ad?.log_extra);
        if (row.ad) {
          row.creative = digits(ad?.creative_id);
          if (typeof ad?.log_extra === 'string' && ad.log_extra.length < 8192) row.extra = ad.log_extra;
        }
      }
      records.push(row);
    }
    propsOf(node, props => {
      read(props);
      if (!node.matches('.slider-video')) return;
      const children = props?.children;
      for (const child of (Array.isArray(children) ? children.slice(0, 16) : [children])) {
        read(child?.props);
        read(child?.props?.children?.props);
      }
    }, node.closest('[data-e2e="feed-active-video"], [data-e2e="video-detail"]') || node);
    return records;
  }

  function readCard(card) {
    const records = [];
    let inactive = false;
    const seen = new Set();
    function room(value) {
      if (!value || seen.has(value)) return;
      seen.add(value);
      if (typeof value === 'string') {
        if (value.length > 1024 * 1024) return;
        try { value = JSON.parse(value); } catch { return; }
      }
      const owner = value?.owner;
      if (!owner || typeof owner !== 'object') return;
      const secId = owner.sec_uid || owner.secUid || owner.sec_user_id || owner.secUserId || owner.user_sec_id;
      if (typeof secId !== 'string' || !secId) return;
      records.push({
        secId,
        name: typeof owner.nickname === 'string' ? owner.nickname : '',
        room: digits(value.id_str) || digits(value.roomId) || digits(value.room_id),
        web: digits(owner.web_rid) || digits(value.webRid) || digits(value.web_rid)
      });
    }

    function readProps(props) {
      if (!props || typeof props !== 'object') return;
      if (props.secUid && (props.roomId || props.webRid || props.anchorId)) {
        if (props.isActive === false || props.isSmallWindow === true) inactive = true;
        records.push({
          secId: String(props.secUid), active: props.isActive === true,
          name: typeof props.userName === 'string' ? props.userName : '',
          room: digits(props.roomId), web: digits(props.webRid)
        });
      }
      for (const item of [props, props.awemeInfo, props.originData, props.item, props.data,
        props.aweme, props.aweme_info, props.originData?.aweme]) {
        if (!item || typeof item !== 'object') continue;
        const cell = item.cellRoom || item.cell_room;
        room(cell?.rawdata ?? cell?.rawData ?? cell?.raw_data);
        room(cell);
        room(item.rawdata);
        room(item.__rawdata);
        room(item.roomData);
        room(item.room);
        room(item.roomInfo);
        room(item.liveData);
        room(item.liveData?.room);
      }
    }

    // 只沿当前卡片的组件父链取房主，不遍历相邻推荐、商品列表或评论。
    propsOf(card, readProps);
    return inactive ? null : records;
  }

  document.addEventListener('dyqb:read-live', event => {
    const card = event.target;
    if (!(card instanceof HTMLElement) ||
        !card.matches('[data-e2e="feed-live"], #slider-card, [data-e2e="feed-item"], [data-e2e="live-preview-player"]')) return;
    let records;
    try { records = readCard(card); } catch { return; }
    card.dispatchEvent(new CustomEvent('dyqb:live-owner', {detail: JSON.stringify(records)}));
  }, true);

  function sendVideo(event) {
    const node = event.target;
    if (!(node instanceof HTMLElement) ||
        !node.matches('[data-e2e="feed-active-video"], .slider-video, [data-e2e="video-info"], [data-e2e="player-container"], [data-e2e="video-play-more"]')) return;
    const feedback = event.type === 'dyqb:read-feedback';
    try {
      const result = feedback ? 'dyqb:feedback-owner' : 'dyqb:video-owner';
      node.dispatchEvent(new CustomEvent(result, {detail: JSON.stringify(readVideo(node, feedback))}));
    } catch { /* 页面改版时交由隔离脚本停止本次操作。 */ }
  }
  document.addEventListener('dyqb:read-video', sendVideo, true);
  document.addEventListener('dyqb:read-feedback', sendVideo, true);
})();
