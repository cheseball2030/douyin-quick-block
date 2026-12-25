// Exercise the installed content script without navigating to Douyin or issuing requests.
const {chromium} = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const ext = path.resolve(process.argv[2] || path.join(__dirname,'..'));
const version = JSON.parse(fs.readFileSync(path.join(ext,'manifest.json'))).version;
const markup = '<meta charset="utf-8"><style>body{margin:0;color:#fff;background:#10121b;font:16px system-ui;overflow:hidden}#slidelist{position:fixed;inset:56px 10px 12px 70px;overflow:hidden}section,.playerContainer{position:absolute;inset:0;background:#384753}.live{background:#372937}.label{position:absolute;bottom:30px;left:16px}</style><div class="page-recommend-container"><div id="slidelist"><section data-e2e="feed-active-video"><div class="playerContainer">普通视频</div></section></div></div>';
const host = '#dy-quick-block-v1';
const video = '<section data-e2e="feed-active-video" style="STYLE"><div class="playerContainer">普通视频</div></section>';
const live = '<section id="slider-card" data-e2e="feed-live" class="live"><div class="LivePlayer_Preview"><div class="label">直播中 <a class="LiveLinkA" href="/user/MS4wLjABAAAATestAuthor">@测试账号</a></div><div data-e2e="yellowCart-container">全部商品</div><a data-e2e="live-slider"></a></div></section>';
(async()=>{
 const c = await chromium.launchPersistentContext('',{channel:'chrome',headless:true,ignoreDefaultArgs:['--disable-extensions'],args:['--mute-audio','--enable-unsafe-extension-debugging','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:1'],serviceWorkers:'block',viewport:{width:1180,height:936}});
 try{
  const cd = await c.browser().newBrowserCDPSession();
  await cd.send('Extensions.loadUnpacked',{path:ext});
  const requests=[];
  await c.route('**/*',r=>{
   if(r.request().isNavigationRequest()) return r.fulfill({status:200,contentType:'text/html;charset=utf-8',body:markup});
   requests.push(r.request().method());return r.abort();
  });
  const p=await c.newPage();
  await p.goto('https://www.douyin.com/');
  await p.waitForSelector(host,{state:'attached',timeout:2000});
  const failures=[];
  async function run(label,html,css='') {
   const r=await p.evaluate(async ({html,css,host})=>{
    const area=document.querySelector('#slidelist');
    area.style.cssText=css;
    area.innerHTML=html;
    await new Promise(a=>requestAnimationFrame(()=>requestAnimationFrame(a)));
    const el=document.querySelector(host);
    if(!el)return {ok:false,missing:true};
    const rect=el.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
    const hit=document.elementFromPoint(x,y);
    const style=getComputedStyle(el);
    const ok=rect.width>=35&&rect.height>=20&&rect.left>=0&&rect.top>=0&&rect.right<=innerWidth&&rect.bottom<=innerHeight&&hit===el;
    return {ok,rect:[rect.x,rect.y,rect.width,rect.height].map(Math.round),hit:hit?.id||hit?.tagName,display:style.display,positionVisibility:style.positionVisibility};
   },{html,css,host});
   console.log(label,JSON.stringify(r));
   if(!r.ok){
    failures.push(label);
    if(process.env.DY_CAPTURE)await p.screenshot({path:path.join(__dirname,'transition-'+version+'-'+label+'.png')});
   }
  }
  console.log('Chrome',c.browser().version(),'extension',version);
  await run('video',video);
  await run('swap-gap','<section class="live">加载直播</section>');
  await run('standard-live',live);
  await run('old-inactive',video.replace('feed-active-video','feed-video').replace('STYLE','transform:translateY(-110%)')+live);
  for(const [key,css] of Object.entries({above:'transform:translateY(-110%)',below:'transform:translateY(110%)',left:'transform:translateX(-120%)',hidden:'visibility:hidden',notRendered:'display:none',absoluteBelow:'top:110%;height:100%;bottom:auto'})){
   await run('residual-'+key,video.replace('STYLE',css)+live);
  }
  await run('ad-no-standard-attribute',live.replace('data-e2e="feed-live"',''));
  await run('higher-layer',live,'z-index:65535');
  await run('return-video',video);
  if(requests.length)failures.push('unexpected requests '+requests.length);
  console.log('Failed',failures.length, failures.join(', '),'requests',requests.length);
  if(failures.length)process.exitCode=1;
 }finally{await c.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
