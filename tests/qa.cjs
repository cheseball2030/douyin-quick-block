// All HTTP(S) requests intercepted. No live accounts.
const {chromium}=require('playwright');

const assert=require('node:assert/strict');
const path=require('node:path');
const ext=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const site='https://www.douyin.com';
const author='MS4wLjABAAAA0author0only0a';
const uid='1234567890123456789';
const name='测试作者';
const selector='#dy-quick-block-v1';
const postURL='https://www-hj.douyin.com/aweme/v1/web/user/block/';
const getURL=site+'/aweme/v1/web/user/profile/other/';
const head='<meta charset="utf-8"><style>body{margin:0;background:#15161d;color:#fff;font:16px system-ui}main{position:absolute;inset:56px 12px 12px 72px;background:linear-gradient(#292a2e, #92adba 30%,#537764 65%,#15161d); border-radius:16px} a{color:white} .desc{position:absolute;bottom:94px;left:16px} aside{position:absolute;right:20px;top:43%} [data-e2e="video-avatar"]{display:block; width:42px;height:42px;border-radius:50%;background:#969066} .account-name-text{font-weight:600}</style>';
const feed = head+'<main data-e2e="feed-active-video" data-e2e-vid="1000000000000000001" class="video_1000000000000000001"><div class="desc"><div data-e2e="feed-video-nickname"><span class="account-name-text">@'+name+'</span></div><div class="video-desc"><a href="/user/MS4wLjABAAAABadPerson">提到的账号</a></div></div><aside><a data-e2e="video-avatar" href="//www.douyin.com/user/'+author+'?vid=1000000000000000001"></a></aside><div data-e2e="comment-item"><a href="/user/MS4wLjABAAAABadPerson" data-e2e="video-avatar">评论</a></div></main>';
const respond=async (r,data)=>r.fulfill({status:200,json:data,headers:{'Access-Control-Allow-Origin':site,'Access-Control-Allow-Credentials':'true'}});
const success={status_code:0,block_status:1};
let currentHTML=feed, get, post, calls, all, errors=[], checks=0;
let followUps, reasons, replies;
const paths={
 '/aweme/v1/report/reason/':'reason',
 '/aweme/v1/report/submit/':'report',
 '/aweme/v1/web/commit/dislike/item/':'dislike',
 '/aweme/v1/web/ad/report/':'ad-reason',
 '/aweme/v1/web/ad/report/feedback/':'ad-report',
 '/aweme/v1/web/ad/dislike/':'ad-dislike'
};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const context=await chromium.launchPersistentContext('',{channel:'chrome',headless:true,
 args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:1','--enable-unsafe-extension-debugging','--mute-audio'],
 ignoreDefaultArgs:['--disable-extensions'],serviceWorkers:"block",locale:'zh-CN',viewport:{width:1180,height:936}});
try {
const session=await context.browser().newBrowserCDPSession();
console.log(await session.send('Extensions.loadUnpacked',{path:ext}));
await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(req.isNavigationRequest()) return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:currentHTML});
  if(url.origin===site && Object.hasOwn(paths,url.pathname)){
    const kind=paths[url.pathname];
    assert.equal(req.method(),kind.endsWith('reason')?'GET':'POST');
    assert.deepEqual(calls,['get','post']);
    const body=req.headers()['content-type']?.startsWith('application/json')?req.postDataJSON():Object.fromEntries(new URLSearchParams(req.postData()));
    followUps.push({kind,body,params:Object.fromEntries(url.searchParams)});
    if(kind.endsWith('reason'))return reasons(route);
    return replies(route);
  }
  all.push(url.href);
  if(url.origin+url.pathname===getURL && req.method()==='GET'){
    calls.push('get');
    assert.equal(url.searchParams.get('sec_user_id'),author);
    assert.equal(url.searchParams.get('profile_other_record_enable'),'0');
    return get(route);
  }
  if(url.origin+url.pathname===postURL && req.method()==='POST'){
    calls.push('post');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(req.postData())),{user_id:uid,sec_user_id:author,block_type:"1",source:"0"});
    return post(route);
  }
  errors.push([req.method(),req.url()]);
  return route.abort();
});
const page=await context.newPage();
const cdp=await context.newCDPSession(page);
await cdp.send("Runtime.enable");
cdp.on("Runtime.exceptionThrown",e=>errors.push(e.exceptionDetails.exception?.description||e.exceptionDetails.text));
page.on("pageerror",e=>errors.push(e.message));
const host=page.locator(selector);
const box=async()=>{await host.waitFor({state:'visible',timeout:2000});const b=await host.boundingBox();assert.ok(b.width>45&&b.width<140);return {x:b.x+b.width/2,y:b.y+b.height/2}};
const click=async()=>{const {x,y}=await box();await page.mouse.click(x,y)};
const status=async()=>{
 const {root}=await cdp.send('DOM.getDocument',{depth:-1,pierce:true});
 function texts(n){
  if(n.attributes?.includes('notice'))return n.children?.map(c=>c.nodeValue).join('')||'';
  for(const c of [...(n.children||[]),...(n.shadowRoots||[])]){
   const t=texts(c);
   if(t!==undefined)return t;
  }
 }
 return texts(root);
};
const expect=async (word,list)=>{
 let s;
 for(let i=0;i<60;i++){s=await status();if(s?.includes(word))break;await wait(30);}
 assert.ok(s?.includes(word),'expected '+word+' got '+s+' calls '+calls+' errors '+JSON.stringify(errors));
 assert.deepEqual(calls,list);
 assert.equal(all.length,calls.length);
 console.log('ok',++checks,word,calls.join(','));
};
const info=(extra={})=>({status_code:0,user:{uid,sec_uid:author,nickname:name,is_block:false,...extra}});
const reset=async(html=feed,url=site+'/')=>{
 followUps=[];reasons=r=>respond(r,{status_code:0,reasons:[]});replies=r=>respond(r,{status_code:0,code:0});
 currentHTML=html;calls=[];all=[];get=r=>respond(r,info());post=r=>respond(r,success);
 await page.goto(url);
 await page.waitForTimeout(60);
};
await reset(feed,'https://example.org/');
assert.equal(await host.count(),0);assert.deepEqual(all,[]);
console.log('ok',++checks,'no extension on other domains');
await reset(feed,'https://live.douyin.com/');
assert.equal(await host.count(),0);
console.log('ok',++checks,'no live subdomain');
await cdp.send('Profiler.enable');
await cdp.send('Profiler.startPreciseCoverage',{callCount:true,detailed:false});
const coverage=async()=> (await cdp.send("Profiler.takePreciseCoverage")).result
  .filter(s=>s.url.startsWith('chrome-extension://') && s.url.endsWith('.js'))
  .flatMap(s=>s.functions).reduce((n,f)=>n+f.ranges[0].count,0);
await reset(head+'<main>账号页</main>',site+'/user/someone');
assert.equal(await host.count(),1);
assert.equal(await host.isVisible(),false);
assert.ok((await coverage())>0,'instrumentation did not detect the extension');
await page.evaluate(html=>document.querySelector('main').outerHTML=html.slice(html.indexOf('<main')),feed);
await box();
await page.evaluate(()=>{for(let i=0;i<600;i++)document.querySelector('[data-e2e="comment-item"]').append(document.createElement('i'));});
await page.evaluate(async()=>{
 const video=document.querySelector('main');
 for(let i=0;i<100;i++){
  video.dataset.e2e='feed-video';
  video.dataset.e2e='feed-active-video';
  await new Promise(requestAnimationFrame);
 }
});
await wait(500);
assert.deepEqual(all,[]);
assert.equal(await coverage(),0,'extension JS ran while idle');
await cdp.send('Profiler.stopPreciseCoverage');
await cdp.send('Profiler.disable');
console.log('0 extension function calls / 0 requests during 100 simulated changes + 600 comment inserts');
console.log('ok',++checks,'SPA navigation/idle');
if(process.env.DY_CAPTURE) await page.screenshot({path:path.join(__dirname,'idle.png')});
await click();await expect('已拉黑 @'+name,['get','post']);
if(process.env.DY_CAPTURE) await page.screenshot({path:path.join(__dirname,'success.png')});
await reset();get=r=>respond(r,info({sec_uid:'MS4wLjABAAAAwrongaccount'}));await click();await expect('不一致',['get']);
await reset();get=r=>respond(r,info({uid:Number(uid)}));await click();await expect('不一致',['get']);
await reset();get=r=>respond(r,info({nickname:'其他人'}));await click();await expect('不一致',['get']);
await reset();get=r=>respond(r,info({is_block:true}));await click();await expect('已在黑名单',['get']);
await reset();post=r=>respond(r,{status_code:2483});await click();await expect('登录抖音',['get','post']);
await reset();post=r=>respond(r,{status_code:1,status_msg:'操作失败'});await click();await expect('拉黑失败',['get','post']);
await reset();post=r=>respond(r,{status_code:0,block_status:0});await click();await expect('未能确认',['get','post','get']);
await reset();post=async r=>{get=a=>respond(a,info({is_block:true}));await r.abort()};await click();await expect('已拉黑 @'+name,['get','post','get']);
await reset();get=r=>r.abort();await click();await expect('未能核实',['get']);
await reset();get=async r=>{await wait(170);await respond(r,info())};await click();
await page.evaluate(()=>document.querySelector('main').setAttribute('data-e2e-vid','1234'));await expect('已切换',['get']);
await reset();const {x,y}=await box();await page.mouse.move(x,y);await page.mouse.down();
await page.evaluate(()=>document.querySelector('main').outerHTML=document.querySelector('main').outerHTML);await page.mouse.up();await expect('已切换',[]);
await reset();get=async r=>{await wait(230);await respond(r,info())};await click();await click();await expect('已拉黑',['get','post']);
await reset(feed.replace('<a data-e2e="video-avatar"','<a data-e2e="unknown"'));await click();await expect('无法确定',[]);
await reset(feed.replace('</aside>','<a data-e2e="video-avatar" href="/user/MS4wLjABAAABBBC"></a></aside>'));await click();await expect('无法确定',[]);
await reset(feed.replace('</aside>','<div class="videoCooperationHideTitleContainer"></div></aside>'));await click();await expect('无法确定',[]);
await reset(feed.replace('//www.douyin.com','//www.douyin.com.invalid'));await click();await expect('无法确定',[]);
await reset(feed+'<div style="position:fixed;inset:22% 20%;background:#222">登录弹窗</div>');await click();await expect('无法确定',[]);
await reset(feed.replace('vid=1000000000000000001','vid=123'));await click();await expect('无法确定',[]);
await reset(feed.replace('<aside>','<aside style="display:none">').replace('<a data-e2e="video-avatar"','<a data-e2e="unknown"').replace('<div data-e2e="feed-video-nickname">','<div data-e2e="feed-video-nickname"><a href="/user/'+author+'"></a>'));await click();await expect("已拉黑",['get','post']);
const video=head+'<section data-e2e="video-detail"><main class="video_1000000000000000001" data-e2e="player-container"></main><div data-e2e="related-video"><div data-e2e="user-info"><a href="//www.douyin.com/user/'+author+'"><div data-click-from="title">'+name+'</div></a></div></div></section>';
await reset(video,site+'/video/1000000000000000001');await click();await expect('已拉黑',['get','post']);
const duplicate=(id)=>video.replace('</section>','<div data-e2e="related-video"><div data-e2e="user-info"><a href="/user/'+id+'">作者</a></div></div></section>');
await reset(duplicate(author),site+'/video/1000000000000000001');await click();await expect('已拉黑',['get','post']);
await reset(duplicate('MS4wLjABAAAAwrongauthor'),site+'/video/1000000000000000001');await click();await expect('无法确定',[]);
await reset(video,site+'/video/999999999999999');await click();await expect('无法确定',[]);
await reset();await page.evaluate(()=>document.querySelector('main').style.transform='translateY(-80%)');
await click();await expect('无法确定',[]);
await reset();await page.evaluate(()=>document.querySelectorAll('a').forEach(a=>a.tabIndex=-1));
await page.keyboard.press('Tab');await page.keyboard.down('Space');
await page.evaluate(()=>document.querySelector('main').outerHTML=document.querySelector('main').outerHTML);
await page.keyboard.up('Space');await expect('已切换',[]);
await reset();await page.evaluate(()=>document.querySelectorAll('a').forEach(a=>a.tabIndex=-1));
await page.keyboard.press('Tab');await page.keyboard.press('Enter');await expect('已拉黑',['get','post']);
await reset();await page.evaluate(()=>document.getElementById("dy-quick-block-v1").click());await wait(120);
assert.deepEqual(calls,[]);
console.log("ok",++checks,"untrusted click ignored");

// The public feed preview renders an owner even when it has no profile link.
// Install the test page's React data in MAIN, independently of the extension.
const room='2000000000000000001';
const decoy='MS4wLjABAAAAotherAccount';
const owner={sec_uid:author,nickname:name,id_str:uid,web_rid:'6443322'};
const plainName='<div>@'+name+'</div>';
const markedName='<span class="account-name-text">@'+name+'</span>';
const ownerLink='<div class="mW1rnCF4"><a href="/user/'+author+'"><span class="c9YbeHv6">@'+name+'</span></a></div>';
const liveTitle='<a href="//www.douyin.com/user/'+author+'" target="_blank"><span><span>@'+name+'</span></span></a>';
const bait='<aside data-e2e="yellowCart-container">讲解中<a href="/user/'+decoy+'">商品卖家</a>全部商品</aside>'+
 '<div data-e2e="comment-item"><a href="/user/'+decoy+'">@评论账号</a></div>';
const liveCard=(title=plainName,extra='',style='')=>
 '<div id="slider-card" data-e2e="feed-live" style="position:absolute;inset:56px 12px 12px 72px;'+style+'">'+
 '<div data-e2e="live-slider" style="width:100%;height:100%"><video></video>'+
 '<div class="desc"><div>直播中</div>'+title+'<p>测试商品介绍</p></div>'+
 '<div>点击或按 F 进入直播间</div><span class="views"></span>'+extra+'</div></div>';
const bindLive=async(kind='cell',who=owner,id=room)=>page.evaluate(({kind,who,id,decoy})=>{
 const root=document.querySelector('#slider-card');
 const rawdata={id_str:id,owner:who};
 const propsRoom={roomId:id,owner:{secUid:who.sec_uid,nickname:who.nickname,uid:who.id_str}};
 const fiber=props=>({return:{memoizedProps:props}});
 if(kind==='active'||kind==='inactive') root.__reactFiber$qa=fiber({
  isActive:kind==='active',anchorId:who.id_str,secUid:who.sec_uid,userName:who.nickname,
  roomId:id,webRid:'62233',rawdata:{owner:{...who,web_rid:'62233'}}
 });
 if(kind==='cell'||kind==='conflict') root.__reactFiber$qa=fiber({awemeInfo:{cellRoom:{rawdata}}});
 if(kind==='json') root.__reactFiber$qa={return:fiber({originData:{cell_room:{rawdata:JSON.stringify(rawdata)}}})};
 if(kind==='room') root.__reactFiber$qa=fiber({awemeInfo:{roomData:rawdata}});
 if(kind==='props'||kind==='conflict'){
  if(kind==='conflict') propsRoom.owner={...propsRoom.owner,secUid:decoy,uid:'12345'};
  root.__reactProps$qa={liveData:propsRoom};
 }
 if(kind==='unrelated'){
  root.__reactFiber$qa=fiber({loginUserInfo:{info:who},goods:{shop:{owner:who}},comments:[{user:who}]});
  root.querySelector('aside').__reactProps$qa={liveData:propsRoom};
 }
}, {kind,who,id,decoy});
const liveSuccess=async label=>{
 const tabs=context.pages().length;
 console.log('live case',label);
 await click();await expect('已拉黑 @'+name,['get','post']);
 assert.equal(context.pages().length,tabs);
 assert.equal(page.url(),site+'/');
};
const refused=async(label,expected=[])=>{
 let s;
 for(let i=0;i<60;i++){s=await status();if(s)break;await wait(30);}
 assert.match(s||'',/未提交|无法确定|无法识别|未能识别|已切换|不一致|无法确认|未能确定|未识别/,label+' '+s);
 assert.deepEqual(calls,expected,label);
 assert.equal(all.length,expected.length);
 console.log('ok',++checks,label,s);
};
await cdp.send('Profiler.enable');
await cdp.send('Profiler.startPreciseCoverage',{callCount:true,detailed:false});
await reset(head+'<main>账号页</main>');
assert.ok((await coverage())>0);
assert.equal(await host.isVisible(),false);
await page.evaluate(html=>document.querySelector('main').outerHTML=html,liveCard());
await bindLive();
await box();
await page.evaluate(async()=>{
 const card=document.querySelector('#slider-card');
 for(let i=0;i<30;i++){
  card.dataset.e2e='feed-video';
  card.querySelector('.views').textContent=i+' 人在线';
  card.dataset.e2e='feed-live';
  await new Promise(requestAnimationFrame);
 }
});
await wait(250);
assert.deepEqual(all,[]);
assert.equal(await coverage(),0,'extension JS ran while a live preview was idle');
await cdp.send('Profiler.stopPreciseCoverage');
await cdp.send('Profiler.disable');
console.log('ok',++checks,'SPA live preview visible, 0 extension function calls / 0 requests during 30 idle changes');
await liveSuccess('plain @name, cellRoom.rawdata.owner, no links');
await reset(head+liveCard(liveTitle,bait));
await liveSuccess('live-slider, 直播中 + protocol-relative nested @name link, no React props');
await reset(head+liveCard());await bindLive('active');
await liveSuccess('active anchorId / secUid / userName / roomId with rawdata.owner');
await reset(head+liveCard());await bindLive('inactive');
await click();await refused('inactive live card must not be selected');
await reset(head+liveCard(plainName,bait));await bindLive('json');
await liveSuccess('originData.cell_room.rawdata JSON with product and comment links');
await reset(head+liveCard(markedName,bait));await bindLive('room');
await liveSuccess('awemeInfo.roomData.owner');
await reset(head+liveCard(markedName));await bindLive('props');
await liveSuccess('liveData.owner');
await reset(head+liveCard(ownerLink,bait));
await liveSuccess('profile link in the live title, no React props');
await reset(head+liveCard(plainName,bait));await bindLive('unrelated');
await click();await refused('ignore shop, comment, signed-in user and unrelated metadata');
await reset(head+liveCard());await click();await refused('no matching owner, no lookup by name');
await reset(head+liveCard(markedName));await bindLive('conflict');
await click();await refused('ambiguous owners with same nickname');
await reset(head+liveCard());await bindLive();get=r=>respond(r,info({nickname:'不是这位主播'}));
await click();await refused('profile nickname differs',['get']);
await reset(head+liveCard());await bindLive();
const profileStarted=page.waitForRequest(req=>req.url().startsWith(getURL),{timeout:2000});
const release=Promise.withResolvers();
get=async r=>{await release.promise;await respond(r,info());};
try{
 await click();await profileStarted;
 await bindLive('cell',{...owner,sec_uid:decoy,id_str:'12345'},'2000000000000000002');
}finally{release.resolve();}
await refused('room switched while profile lookup was pending',['get']);
await reset(feed+liveCard(plainName,'','inset:110px 16px auto auto;width:180px;height:220px'));
await bindLive('cell',{...owner,sec_uid:decoy,id_str:'12345'});
await liveSuccess('main video selected, unrelated preview in right rail ignored');
const liveAnchor='<a class="LiveLinkA" href="/user/'+author+'?enter_from=homepage_hot&amp;from_tab_name=main" target="_self"><span class="HxdUj_fM"><span>@'+name+'</span></span></a>';
const actualTitle=liveCard(liveAnchor,bait)
 .replace('<div>直播中</div>','<div><span aria-label="直播中"></span></div>')
 .replace('<div data-e2e="live-slider" style="width:100%;height:100%">','<a class="LiveLinkA" data-e2e="live-slider"></a><div style="width:100%;height:100%">');
await reset(head+actualTitle);
await liveSuccess('LiveLinkA author with active live-slider sibling, no visible tag text');
await reset(head+actualTitle);await bindLive('active');
await liveSuccess('active live card with DOM and React matching');
await reset(head+actualTitle);await bindLive('active',{...owner, sec_uid:decoy});
await click();await refused('conflicting displayed and metadata accounts');
await reset(head+actualTitle.replace('/user/'+author,'https://example.org/user/'+author));
await click();await refused('offsite live profile spoof');
await reset(head+liveCard());await bindLive();
const xy=await box();await page.mouse.move(xy.x,xy.y);await page.mouse.down();
await bindLive('cell',owner,'2000000000000000002');
await page.mouse.up();await refused('same anchor switched room between press and release');
await reset(head+liveCard(plainName,'','inset:110px 16px auto auto;width:180px;height:220px'));
await bindLive();await click();await refused('standalone floating live preview cannot be blocked');

// The related rail may sit inside the active slide, or be a separate overlay.
// Its own preview, authors and collaboration badges are unrelated to the main player.
const railAuthor='<a data-e2e="video-avatar" href="/user/'+decoy+'">@相关推荐作者</a>';
const railPreview='<div data-e2e="feed-active-video" data-e2e-vid="999999999999999" '+
 'style="width:245px;height:180px;background:#555">'+railAuthor+'</div>';
const relatedRail=(body,id='videoSideBar')=>
 '<section id="'+id+'" style="position:fixed;top:56px;right:10px;bottom:12px;width:320px;z-index:5;background:#222">'+
 '<header style="height:64px">相关推荐<button id="qa-side-close" style="position:absolute;top:16px;right:18px;width:32px;height:32px">×</button></header>'+
 (id==='videoSideBar'?'<div id="relatedVideoCard">'+body+'</div>':body)+'</section>';
const splitFeed=rail=>feed
 .replace('<div class="desc">','<div class="playerContainer" data-e2e="player-container" style="position:absolute;inset:0 320px 0 0">'+
 '<video style="width:100%;height:100%"></video><div class="desc">')
 .replace('</main>','</div>'+rail+'</main>');
const checkRailSuccess=async label=>{
 await box();
 const b=await host.boundingBox(),close=await page.locator('#qa-side-close').boundingBox();
 assert.ok(b.x+b.width<=close.x||b.x>=close.x+close.width||b.y+b.height<=close.y||b.y>=close.y+close.height,
  label+' block button overlaps the close control: '+JSON.stringify({b,close}));
 await click();await expect('已拉黑 @'+name,['get','post']);
 console.log('related rail case',label);
};
await reset(splitFeed(relatedRail(railAuthor)));
await checkRailSuccess('1180px feed ignores other authors in #videoSideBar > #relatedVideoCard');
await reset(splitFeed(relatedRail(railPreview)));
await checkRailSuccess('1180px feed ignores extra active player in related rail');
await reset(splitFeed(relatedRail(railAuthor+'<div class="videoCooperationHideTitleContainer"></div>','videoSideCard')));
await checkRailSuccess('sidebar collaboration badge is not a main video collaboration');
await reset(feed+relatedRail(railPreview,'videoSideCard'));
await checkRailSuccess('sibling #videoSideCard preview is not an extra active player');
await reset(video+'<div hidden data-e2e="feed-active-video">'+railAuthor+'</div>',site+'/video/1000000000000000001');
await click();await expect('已拉黑 @'+name,['get','post']);
await reset(head+relatedRail(railPreview));
if(await host.isVisible()){
 await click();await refused('sidebar alone is not a block target');
}else{
 assert.deepEqual(all,[]);
 console.log('ok',++checks,'no button without a main player');
}
await page.setViewportSize({width:640,height:760});
await reset(splitFeed(relatedRail(railAuthor)));
await checkRailSuccess('640px main .playerContainer to the left of viewport center');
await reset(head+liveCard(liveAnchor,bait,'inset:56px 330px 12px 62px;')+relatedRail(railAuthor));
await bindLive('active');
await checkRailSuccess('640px standalone #slider-card with live-slider next to rail');
await page.setViewportSize({width:1180,height:936});

const actualDetailRail='<div class="detailVideo" id="sliderVideo" data-e2e="feed-active-video" '+
 'style="position:fixed;right:0;top:64px;width:308px;height:320px"><div id="detailrelatedVideoCard">'+railAuthor+'</div></div>';
await reset(video+actualDetailRail,site+'/video/1000000000000000001');
await click();await expect('已拉黑',['get','post']);
const vId='1000000000000000001';
const noLink=splitFeed(relatedRail(railPreview))
 .replace('<aside><a data-e2e="video-avatar"','<aside><a data-e2e="hidden-avatar"')
 .replace('<div class="desc">','<div class="slider-video"></div><div class="desc" data-e2e="video-info" data-e2e-aweme-id="'+vId+'">');
const media={awemeId:vId,authorInfo:{secUid:author,nickname:name}};
const bindMedia=(awemeInfo,viaInfo=false)=>page.evaluate(({awemeInfo,decoy,viaInfo})=>{
 const other={...awemeInfo,authorInfo:{...awemeInfo.authorInfo,secUid:decoy}};
 const props={awemeInfo,nextAwemeInfo:other,prevAwemeInfo:other,originData:other};
 if(viaInfo) document.querySelector('[data-e2e="video-info"]').__reactFiber$qa={return:{memoizedProps:props}};
 else document.querySelector('.slider-video').__reactProps$qa={children:[false,null,{props:{children:{props}}}]};
},{awemeInfo,decoy,viaInfo});
await reset(noLink);await bindMedia(media);
await checkRailSuccess('current awemeInfo only with no avatar href');
await reset(noLink);await bindMedia(media,true);
await checkRailSuccess('video-info React owner with matching aweme ID');
await reset(noLink);await bindMedia({...media,awemeId:'1111111111111111111'});
await click();await refused('ignore metadata for different aweme ID');
await reset(noLink);await bindMedia({...media,authorInfo:{secUid:author,nickname:'别的账号'}});
await click();await refused('ignore metadata for mismatched nickname');
await reset(noLink);await bindMedia(media);
await bindMedia({...media,authorInfo:{secUid:decoy,nickname:name}},true);
await click();await refused('conflicting author for the same aweme ID');
await reset(noLink.replace('data-e2e-aweme-id="'+vId+'"','data-e2e-aweme-id="666666666666666"'));
await bindMedia(media);await click();await refused('ignore previous video title');
await reset(noLink);await bindMedia(media);get=async r=>{await wait(200);await respond(r,info())};
await click();await bindMedia({...media,authorInfo:{secUid:decoy,nickname:name}});
await refused('player owner changed while resolving profile',['get']);

// No external traffic. Exercise page-native live selection and isolated feedback requests.
const viewer='999666555222444';
const setFeedback=async (extra={})=>{
 await reset(noLink);
 await page.evaluate(({media,viewer,extra,uid})=>{
  const awemeInfo={...media,awemeType:0,authorInfo:{...media.authorInfo,uid},...extra};
  document.querySelector('.slider-video').__reactProps$qa={children:[{props:{children:{props:{
   awemeInfo,userInfo:{info:{uid:viewer}}
  }}}}]};
 },{media,viewer,extra,uid});
};
const feedbackCheck=async (word,steps,trigger=click)=>{
 const pages=context.pages().length;
 await trigger();
 await expect(word,['get','post']);
 await wait(60);
 assert.deepEqual(followUps.map(x=>x.kind),steps);
 assert.equal(context.pages().length,pages);
};
const exact=r=>respond(r,{status_code:0,reason_list:[
 {reason_code:31,text:'违规营销'},{reason_code:73,text:'我不喜欢'},{reason_code:9,text:'其他'}]});
await setFeedback(); reasons=exact;
await feedbackCheck('已提交「我不喜欢」',['reason','report']);
assert.equal(followUps[0].params.object_id,vId);
assert.equal(followUps[1].body.reason,'73');
assert.equal(followUps[1].body.reason_text,'我不喜欢');
assert.equal(followUps[1].body.object_id,vId);
assert.equal(followUps[1].body.owner_id,uid);
assert.equal(followUps[1].body.user_id,viewer);
assert.equal(followUps[1].body.report_type,'101');
await setFeedback({awemeType:68}); reasons=r=>respond(r,{status_code:0,data:{records:JSON.stringify([{reason_type:120,reason_str:'我不喜欢'}])}});
await feedbackCheck('已提交「我不喜欢」',['reason','report']);
assert.equal(followUps[1].body.report_type,'126');
await setFeedback();
reasons=r=>respond(r,{status_code:0,reason_list:[{text:'我不喜欢这个人',value:1},{text:'其他',value:99}]});
await feedbackCheck('已反馈「不感兴趣」',['reason','dislike']);
assert.equal(followUps[1].body.aweme_id,vId);
assert.equal(followUps[1].params.aweme_id,vId);
await setFeedback();reasons=r=>r.abort();
await feedbackCheck('已反馈「不感兴趣」',['reason','dislike']);
for (const reasonsList of [
 [{label:'我不喜欢',value:3},{label:'其他',value:'3'}],
 [{label:'我不喜欢',value:5},{label:'我不喜欢',value:6}],
 [{label:'我不喜欢',value:7,need_evidence:true}],
 [{label:'我不喜欢',value:8,children:[{label:'其他'}]}]
]){
 await setFeedback({isAds:'0',rawAdData:'{}'});reasons=r=>respond(r,{status_code:0,reasons:reasonsList});
 await feedbackCheck('已反馈「不感兴趣」',['reason','dislike']);
}
await reset(feed.replace('</main>','<button data-e2e="video-player-no-like">不感兴趣</button><div data-e2e="comment-item"><button data-e2e="video-player-no-like">不感兴趣</button></div></main>'));
await page.evaluate(()=>{
 window.nativeClicks=[];
 document.querySelectorAll('[data-e2e="video-player-no-like"]').forEach((el,i)=>el.addEventListener('click',()=>window.nativeClicks.push(i)));
});
await feedbackCheck('已选择「不感兴趣」',[]);
assert.deepEqual(await page.evaluate(()=>window.nativeClicks),[0]);
await setFeedback();reasons=exact;replies=r=>r.abort();
await feedbackCheck('反馈未确认',['reason','report']);
await setFeedback();reasons=exact;replies=r=>respond(r,{status_code:2159});
await feedbackCheck('举报未确认',['reason','report']);
await setFeedback();post=r=>respond(r,{status_code:8});
await click();await expect('拉黑失败',['get','post']);assert.deepEqual(followUps,[]);
await setFeedback();get=r=>respond(r,info({is_block:true}));
await click();await expect('已在黑名单',['get']);assert.deepEqual(followUps,[]);
await setFeedback();reasons=async r=>{
 await page.evaluate(()=>document.querySelector('main').dataset.e2e='feed-video');
 await exact(r);
};
await feedbackCheck('已拉黑',['reason']);
const adFixture={isAds:true,rawAdData:JSON.stringify({creative_id:'3466777777777',log_extra:'test_ad'})};
await setFeedback(adFixture);reasons=r=>respond(r,{code:0,data:[{reason_type_id:22,text:'我不喜欢'}]});
await feedbackCheck('已提交「我不喜欢」',['ad-reason','ad-report']);
assert.equal(followUps[1].body.data.report_type_id,22);
assert.equal(followUps[1].body.data.extra.cid,'3466777777777');
await setFeedback(adFixture);reasons=r=>respond(r,{code:0,data:[{reason_type_id:18,text:'其他'}]});
await feedbackCheck('已反馈「不感兴趣」',['ad-reason','ad-dislike']);
assert.equal(followUps[1].body.creative_id,'3466777777777');
await setFeedback({isAds:1,rawAdData:'{"creative_id":3466777777777123456,"log_extra":"test_ad"}'});
reasons=r=>respond(r,{code:1,data:[{reason_type_id:22,text:'我不喜欢'}]});
await feedbackCheck('已反馈「不感兴趣」',['ad-reason','ad-dislike']);
assert.equal(followUps[1].body.creative_id,'3466777777777123456');
const countLive=()=>page.evaluate(()=>window.feedbackCalls);
const setLive=async html=>{
 await reset(head+html);await bindLive('active');
 await page.evaluate(()=>{
  window.feedbackCalls=[];
  for (const k of ['liveViewDotliveDislikeAnchor','liveViewDotliveDislikeLive','liveViewDotliveTipoff'])
    document.addEventListener(k,e=>window.feedbackCalls.push([k,e.target.dataset.e2e]),true);
 });
};
for(const html of [actualTitle,actualTitle.replace('data-e2e="feed-live"',''),liveCard('',bait),actualTitle.replace('id="slider-card" data-e2e="feed-live"','data-e2e="feed-item" id="slider-card"')]){
 await setLive(html);
 await feedbackCheck('不想看该主播',[]);
 assert.deepEqual(await countLive(),[['liveViewDotliveDislikeAnchor','live-slider']]);
}
await setLive(actualTitle);post=r=>respond(r,{status_code:2});
await click();await expect('拉黑失败',['get','post']);assert.deepEqual(await countLive(),[]);
await setLive(actualTitle);post=async r=>{
 await bindLive('active',{...owner,sec_uid:decoy},'2000000000000000003');
 return respond(r,success);
};
await feedbackCheck('已拉黑',[]);assert.deepEqual(await countLive(),[]);
await setLive(actualTitle+liveCard(plainName,'','inset:110px 16px auto auto;width:180px;height:220px'));
await feedbackCheck('已拉黑',[]);assert.deepEqual(await countLive(),[]);
await setLive(liveCard('',bait).replace('data-e2e="live-slider"',''));
await feedbackCheck('不想看该主播',[]);
assert.deepEqual(await countLive(),[['liveViewDotliveDislikeAnchor','feed-live']]);
await setLive(actualTitle+'<div id="slider-card" data-e2e="feed-live" class="isSmallWindow"></div>');
await feedbackCheck('已拉黑',[]);assert.deepEqual(await countLive(),[]);

// Use actual Chrome key events for the shortcut. Synthetic events are a negative case.
const shortcut=()=>page.keyboard.press('Alt+KeyX');
const ignoredShortcut=async (label,trigger=shortcut)=>{
 await trigger();
 await wait(70);
 assert.deepEqual(all,[],label);
 assert.deepEqual(followUps,[],label);
 assert.ok(!(await status()),label+' should be ignored silently');
 console.log('ok',++checks,'shortcut ignored:',label);
};
await setFeedback();reasons=exact;
await feedbackCheck('已提交「我不喜欢」',['reason','report'],shortcut);
assert.equal(followUps[1].body.object_id,vId);
assert.equal(followUps[1].body.reason,'73');
await setLive(actualTitle);
await feedbackCheck('不想看该主播',[],shortcut);
assert.deepEqual(await countLive(),[['liveViewDotliveDislikeAnchor','live-slider']]);

await reset();
for(const key of ['KeyX','Alt+KeyC','Control+Alt+KeyX','Shift+Alt+KeyX','Meta+Alt+KeyX']){
 await ignoredShortcut(key,()=>page.keyboard.press(key));
}
await ignoredShortcut('untrusted Alt+X',()=>page.evaluate(()=>{
 document.body.dispatchEvent(new KeyboardEvent('keydown',{
  bubbles:true,cancelable:true,composed:true,key:'x',code:'KeyX',altKey:true
 }));
}));
for(const [label,html] of [
 ['search input','<input type="search">'],
 ['textarea','<textarea></textarea>'],
 ['comment editor','<div contenteditable="true">评论</div>'],
 ['textbox role','<div role="textbox" tabindex="0"></div>'],
 ['native dialog','<dialog style="margin:0"><button>退出</button></dialog>'],
 ['custom modal','<div role="dialog" aria-modal="true"><button>关闭</button></div>']
]){
 await reset(feed+html);
 if(label==='native dialog')await page.locator('dialog').evaluate(el=>el.showModal());
 else await page.locator('input,textarea,[contenteditable],[role="textbox"],[role="dialog"] button').focus();
 await ignoredShortcut(label);
}
await reset(feed+'<input>');
await page.locator('input').focus();
await page.evaluate(()=>document.addEventListener('keydown',e=>{
 if(e.code==='KeyX')window.imeKey=e.isTrusted&&e.isComposing;
},true));
await cdp.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
await ignoredShortcut('IME composition');
assert.equal(await page.evaluate(()=>window.imeKey),true);
await cdp.send('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0});

// Repeat only after the first operation finishes, so a disabled button cannot mask a missing repeat guard.
await setFeedback();
await page.keyboard.down('Alt');
try {
 await page.keyboard.down('KeyX');
 await expect('已反馈「不感兴趣」',['get','post']);
 await page.keyboard.down('KeyX');
 await wait(100);
 assert.deepEqual(calls,['get','post']);
 assert.deepEqual(followUps.map(x=>x.kind),['reason','dislike']);
}finally{
 await page.keyboard.up('KeyX');
 await page.keyboard.up('Alt');
}
await reset();
const lookup=page.waitForRequest(req=>req.url().startsWith(getURL),{timeout:2000});
const resume=Promise.withResolvers();
get=async r=>{await resume.promise;await respond(r,info());};
try {
 await shortcut();await lookup;
 await shortcut();await click();
 assert.deepEqual(calls,['get']);
}finally{resume.resolve();}
await expect('已拉黑',['get','post']);
await setFeedback();
get=async r=>{
 await page.evaluate(()=>document.querySelector('main').dataset.e2e='feed-video');
 await respond(r,info());
};
await shortcut();await refused('shortcut target switched during profile lookup',['get']);
assert.deepEqual(followUps,[]);
await reset(feed,'https://example.org/');
await ignoredShortcut('unrelated domain');
assert.deepEqual(errors,[]);
console.log('All',checks,'passed');
}finally{await context.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
