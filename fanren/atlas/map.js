/* global ATLAS, base, rev, initial, indexData, picture, startMap */
(() => {
  'use strict';
  const $=selector=>document.querySelector(selector);
  const atlas=$('#atlas'),wind=$('#wind'),other=$('#other'),wisp=$('#wisp'),up=$('#ascend');
  const nameplate=$('#scene-name'),note=$('#reading'),leave=$('#leave'),clouds=$('#clouds');
  const reduced=matchMedia('(prefers-reduced-motion:reduce)'),coarse=matchMedia('(pointer:coarse)');
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const raf=()=>new Promise(requestAnimationFrame);
  const el=(t,cl)=>{const b=document.createElement(t);if(cl)b.className=cl;return b};
  const img=src=>{
    const i=new Image();i.alt='';i.draggable=false;i.decoding='async';i.src=src;return i
  };
  async function ready(i){
    if(i.decode)try{await i.decode();return i}catch(e){if(i.complete&&!i.naturalWidth)throw e}
    if(!i.complete)await new Promise((ok,no)=>{i.onload=ok;i.onerror=no});
    if(!i.naturalWidth)throw Error('image');
    return i
  }
  const cache=new Map();
  function data(r){
    if(indexData[r])return Promise.resolve(indexData[r]);
    if(cache.has(r))return cache.get(r);
    const done=new Promise((ok,no)=>{
      const script=el('script');script.src=base+r+'.js'+rev;
      script.onload=()=>indexData[r]?ok(indexData[r]):no(Error('atlas'));
      script.onerror=()=>{cache.delete(r);no(Error('data'))};
      document.head.append(script)
    });
    cache.set(r,done);return done
  }

  // 同一页面的三界和洞天。每一个栈项记住自己的视点，不拦截浏览器后退。
  const slug=/^[a-z0-9-]+$/;
  function address(){
    const arr=location.hash.slice(1).split('/');
    return {r:startMap(),id:arr.length===2&&slug.test(arr[1])?arr[1]:''}
  }
  function key({r,id}){return r+(id?'/'+id:'')}
  function addressURL(target){
    const here=new URL(location.href);
    here.hash=key(target)===document.documentElement.dataset.first?'':key(target);
    return here.href
  }
  const stack=()=>history.state?.atlas===1?history.state:null;
  let cur=null,busy=false,waiting=null;
  let w=innerWidth,h=innerHeight,cam={x:0,y:0,k:1},home=1;
  const pos=()=>({x:(w/2-cam.x)/cam.k,y:(h/2-cam.y)/cam.k,z:cam.k/home});
  function save(){
    if(!cur||key(cur)!==key(address()))return;
    history.replaceState({...stack(),atlas:1,key:key(cur),view:pos()},'')
  }
  const visible=()=>!document.hidden;
  function newState(t){
    const from=cur?key(cur):null;
    const returnTo=t.r==='x'&&cur?.r==='l'?'l':'r';
    return {atlas:1,key:key(t),from,returnTo};
  }
  function go(r,id='',focus=''){
    if(!cur||busy||key(cur)===key({r,id}))return;
    save();
    const t={r,id,focus};
    history.pushState(newState(t),'',addressURL(t));visit(t,false)
  }
  function back(){
    if(busy||!cur)return;
    if(!note.hidden){closeNote();return}
    if(stack()?.from){history.back();return}
    if(cur.id||cur.r!=='r'){
      const t={r:cur.id?cur.r:'r',id:''};
      history.replaceState({atlas:1,key:key(t)},'',addressURL(t));visit(t,true)
    }
  }
  window.addEventListener('popstate',()=>{
    const t=address();
    if(stack()?.key===key(t))t.view=stack().view;
    if(busy)waiting=t;else visit(t,true)
  });
  window.addEventListener('pagehide',save);

  // 只在换界时加载下一幅画。光雾完全遮合后，才一次性交接画面和地名。
  let cloudAsset;
  const mist=()=>cloudAsset||(cloudAsset=ready(img(base+'cloud.webp')).catch(()=>null));
  async function shift(phase){
    clouds.className=phase;
    const running=clouds.getAnimations({subtree:true});
    await Promise.allSettled(running.map(a=>a.finished))
  }
  async function mount(t){
    const r=t.r,m=ATLAS[r],id=t.id;
    const bg=id?r+'/inside/'+id+'.webp'+rev:picture(r);
    let cover=img(base+bg);
    cover.fetchPriority='high';
    const info=await data(r);
    const scene=Object.hasOwn(info.scenes,id)?info.scenes[id]:null;
    if(id&&!scene){cover.src=base+picture(r);t.id='';history.replaceState({atlas:1,key:r},'',addressURL(t))}
    try{await ready(cover)}catch(e){
      if(!scene&&bg.endsWith('wide.webp')){cover=await ready(img(base+r+'/full.webp'))}else throw e
    }
    const isWide=cover.src.endsWith('wide.webp');
    const width=scene?2000:m.w,height=scene?1280:m.h,side=scene?360:isWide?m.side*width/m.spec[0][0]:0;
    const plane=el('div','plane'),paper=el('div','paper'),ink=el('div','lettering');
    ink.setAttribute('aria-label',scene?scene.n:m.n);
    cover.className='land';cover.style.cssText='left:'+(-side)+'px;width:'+(width+side*2)+'px;height:'+height+'px';
    paper.append(cover);plane.append(paper,ink);
    const rows=(scene?scene.nodes:info.points).flatMap((p,i)=>{
      if(p.t===4||p.off)return [];
      if(scene)return [{...p,x:p.x*20,y:p.y*12.8,i,t:0}];
      const main={...p,i};
      // 纸稿的跨区题注不另造第二个宗门。四座镇天楼则各保留原签位。
      const extra=r==='x'&&p.n!=='镇天楼'?[]:p.more||[];
      return [main,...extra.map(([x,y])=>({...main,t:p.n==='镇天楼'?main.t:3,x,y,pr:0}))];
    });
    return {...t,r,plane,paper,ink,scene,width,height,side,rows,m,cover,tiles:new Map(),level:0}
  }
  async function visit(t,backward){
    if(busy){waiting=t;return}
    busy=true;cancel();closeNote();
    const previous=cur,travel=previous&&!reduced.matches&&visible(),cross=cur&&cur.r!==t.r;
    wind.classList.remove('show');
    const building=mount(t);
    building.catch(()=>{});
    try{
      if(travel){
        clouds.hidden=false;clouds.style.setProperty('--drift',backward||previous.r==='x'?'-1':'1');
        clouds.style.setProperty('--beat',cross?'660ms':'415ms');
        await Promise.race([mist(),raf().then(raf)]);
        clouds.getBoundingClientRect();
        await shift('veil')
      }
      const realm=await building;
      if(previous)for(const {tile} of previous.tiles.values())tile.remove();
      cur=realm;
      atlas.replaceChildren(cur.plane);
      atlas.dataset.world=cur.r;
      if(cur.scene)atlas.dataset.inside=cur.id;else delete atlas.dataset.inside;
      atlas.dataset.layer=cur.scene?'inside':'0';
      atlas.dataset.pending='0';
      paintHeading();
      fit(t.view);placeNames();refine();save();
      if(cur.scene&&t.focus){
        const p=cur.rows.find(row=>row.n===t.focus);
        if(p&&Math.abs(p.x*cam.k+cam.x-w/2)>w*.44){
          cam.x=w/2-p.x*cam.k;bound(cam);apply();placeNames();
        }
      }
      if(travel){await raf();await shift('part')}
      if(!previous){
        (window.requestIdleCallback||requestAnimationFrame)(()=>{mist()})
      }
    }catch(e){
      console.error(e);
      if(previous){
        history.replaceState({atlas:1,key:key(previous)},'',addressURL(previous));
        message('山河未至','这幅图未能加载，请稍后再试。')
      }else{
        const again=el('button');again.textContent='重新入画';again.onclick=()=>location.reload();
        message('山河未至','',again);
      }
    }finally{
      clouds.hidden=true;clouds.className='';busy=false;atlas.dataset.phase='still';
      if(waiting){const next=waiting;waiting=null;if(!cur||key(next)!==key(cur))visit(next,true)}
    }
  }

  function paintHeading(){
    const {scene,m,r}=cur;
    document.title='凡人修仙传 · '+(scene?scene.n:m.n+'山河图');
    wind.hidden=!!scene;leave.hidden=!scene;nameplate.hidden=!scene;
    if(scene){
      const head=el('span','heading');head.textContent=scene.n;
      const tag=el('small');tag.textContent=scene.mode==='口'?'入口示意':'示意';
      const gloss=el('span','gloss');gloss.textContent=scene.d;
      head.append(tag);nameplate.replaceChildren(head,gloss);
      gloss.addEventListener('animationend',()=>{
        gloss.hidden=true;
        // 很矮的横屏上，小注退去后才有空间放下最后一两处题签。
        if(cur?.scene===scene&&cur.deferred&&!busy&&!held&&!active&&
          atlas.dataset.phase==='still'&&!atlas.contains(document.activeElement))placeNames()
      },{once:true});
      leave.setAttribute('aria-label','返回上一幅地图')
    }else{
      const dest=r==='x'?(stack()?.returnTo==='l'?'l':'r'):'x';
      const alt=['r','l','x'].find(v=>v!==r&&v!==dest);
      up.textContent=r==='x'?'下界':'飞升';
      up.dataset.to=dest;other.dataset.to=alt;
      up.setAttribute('aria-label',up.textContent+'至'+ATLAS[dest].n);
      other.textContent=ATLAS[alt].n;wisp.setAttribute('aria-label','前往'+ATLAS[alt].n)
    }
  }
  up.onclick=()=>go(up.dataset.to);
  wisp.onclick=other.onclick=()=>go(other.dataset.to);
  leave.onclick=()=>{closeNote();back()};

  // 相机只有一个合成变换。移动时不读布局、不重画山河、不遍历地名。
  function minScale(){
    let {width:a,height:b,side,scene,r}=cur;
    if(scene)return Math.max(w/(a+side*2),h/b);
    const crop=r==='r'?.91:r==='l'?.972:.93;
    return Math.max(w/(a+side*2-.2),h/b,Math.min(w/a,h/(b*crop)))
  }
  function bound(q){
    const {width:a,height:b,side}=cur;
    // 宽屏云海也是画面，不能在一点点滚轮输入时反复把透视中心拉回正中。
    const pad=Math.min(side*q.k,Math.max(0,(w-a*home)/2));
    q.x=clamp(q.x,w-a*q.k-pad,pad);
    q.y=h>b*q.k?(h-b*q.k)/2:clamp(q.y,h-b*q.k,0);
    return q
  }
  function fit(view){
    w=innerWidth;h=innerHeight;home=minScale();
    const {width:a,height:b,scene,r}=cur;
    let mx=scene ? .5 :r==='r'?.405:r==='l'?.225:.46;
    if(scene&&!view&&a*home>w){
      const x=cur.rows.map(p=>p.x).sort((x,y)=>Math.abs(x-a/2)-Math.abs(y-a/2))[0];
      if(Math.abs(x-a/2)*home>w*.32)mx=x/a
    }
    const k=home*clamp(view?.z||1,1,scene?4:10);
    cam=bound({k,x:w/2-k*(view?.x??(a*k>w?a*mx:a*.5)),y:h/2-k*(view?.y??b*(r==='r'&&!scene ? .507 : .5))});
    apply()
  }
  let anchor=1;
  function apply(){
    cur.plane.style.transform='translate3d('+cam.x+'px,'+cam.y+'px,0) scale('+(cam.k/anchor)+')'
  }
  function resize(){
    if(!cur||innerWidth===w&&innerHeight===h)return;
    cancel();closeNote();
    const old=pos();
    fit(old);placeNames();refine();
    // 手机转横屏时才另取宽景。失败也保持原有山河铺满。
    const c=cur;
    if(!c.scene&&!c.side&&picture(c.r).endsWith('wide.webp')){
      ready(img(base+picture(c.r))).then(i=>{
        if(cur!==c||c.side||!picture(c.r).endsWith('wide.webp'))return;
        const latest=pos();
        c.side=c.m.side*c.width/c.m.spec[0][0];c.cover.style.left=-c.side+'px';c.cover.style.width=c.width+2*c.side+'px';c.cover.src=i.src;
        fit(latest);placeNames();refine()
      }).catch(()=>{})
    }
  }
  window.addEventListener('resize',resize);

  function edgeNudge(x,size,span){
    const safe=clamp(x,3+size/2,span-3-size/2);
    return Math.abs(safe-x)<=Math.min(size*.3,13)?safe-x:0
  }
  function rank(p){
    return p.pr?p.pr-120:p.t*30-(p.go?6:0)-p.s/20
  }
  function placeNames(){
    const {paper,ink,rows,scene}=cur;
    anchor=cam.k;apply();
    paper.style.transform='scale('+anchor+')';
    const z=cam.k/home,small=w<680,screen=w*h;
    const den=Math.sqrt(screen/(1400*830));
    const factor=clamp(den,.78,1.32);
    const letter=clamp(Math.pow(z,.19),1,1.48),r=cur.r;
    const levels=scene?0:z>=3.12?3:z>=1.7?2:z>=1.12?1:0;
    const min=small?14:clamp(13.6*factor,14,17);
    const selected=rows.filter(p=>p.pr||p.t<=levels||p.go&&z>=1.4&&p.t<=levels+1);
    if(!scene){
      selected.sort((a,b)=>rank(a)-rank(b));
      // 最深一级看近处：把用户正对的地名排在前面，避免小横屏上大字永远盖住小地名。
      if(z>=9){
        let nearest=-1,dist=56;
        for(const [i,p] of selected.entries()){
          const d=Math.hypot(cam.x+p.x*anchor-w/2,cam.y+p.y*anchor-h/2);
          if(d<dist){dist=d;nearest=i}
        }
        if(nearest>0)selected.unshift(...selected.splice(nearest,1))
      }
    }
    // 按可视范围外多排半屏题签。拖动只平移整层，不去改每个字的位置。
    const nav=scene?null:wind.getBoundingClientRect();
    // 用这段小注的实际换行高度避开题签。相机拖动时不查布局。
    cur.deferred=false;
    const corners=scene?[leave,nameplate].map(n=>n.getBoundingClientRect()):null;
    const used=[],bundle=document.createDocumentFragment();
    for(const p of selected){
      if(scene)p.button=null;
      let cx=p.x*anchor,cy=p.y*anchor;
      const large=!scene&&(p.s>=70||p.t===0&&p.k==='域'||r==='r'&&['外星海','内星海','五龙海'].includes(p.n));
      const baseSize=scene?(p.n.length>6?20:23):large?clamp(p.s*(r==='r'?.48:.36),24,44):clamp(14+(p.s-21)*.225+(p.go?1:0),13,24);
      const size=Math.round(clamp(baseSize*factor*letter,scene?17:min,(large?52:scene?32:29)*(small?.82:1)));
      const angle=p.rot||0;
      const sin=Math.abs(Math.sin(angle*.0174533));
      const seal=!scene&&r==='x'?'宗宫城族境关'.indexOf(p.n==='天庭'?'宫':p.k):-1;
      const bw=size*(p.n.length*(large?1.065:1)+sin*.94+(seal>=0?1.62:0))+(p.go?12:0)+5;
      const bh=size*(seal>=0?1.52:1.08)+size*p.n.length*sin+4;
      const sx=cam.x+cx,sy=cam.y+cy;
      if(sx< -w*.62-bw||sy< -h*.56-bh||sx>w*1.62+bw||sy>h*1.56+bh)continue;
      if(!scene&&sy>0&&sy-bh/2<nav.bottom&&sx+bw/2>nav.left&&sx<w)continue;
      // 停稳时不把贴近屏边的题签截掉半个字；轻微越界只在排字余量内向里收。
      cx+=edgeNudge(sx,bw,w);cy+=edgeNudge(sy,bh,h);
      const margin=scene?8:Math.max(coarse.matches?9:5,(large?12:7)/Math.sqrt(z));
      let rect;
      // 搜索很短的排字余量，不移山门，也不为同一签位另画一点。
      for(const offset of (scene?[0,1,-1,1.85,-1.85,2.7,-2.7,3.45,-3.45]:z>=1.35?[0,1,-1,1.85,-1.85]:[0,.48,-.48])){
        const x=cx,y=cy+offset*size;
        const a=x-bw/2,b=y-bh/2,u=a+bw,v=b+bh;
        if(sy>0&&sy<h&&(cam.y+b<1||cam.y+v>h-1)&&(scene||Math.abs(offset)<1.7))continue;
        if(corners?.some(q=>a+cam.x<q.right+4&&u+cam.x>q.left-4&&b+cam.y<q.bottom+5&&v+cam.y>q.top-5)){
          cur.deferred=true;continue
        }
        if(!scene&&cam.y+b<nav.bottom+3&&cam.x+u>nav.left-3&&cam.y+v>0&&cam.x+a<w)continue;
        if(used.some(t=>a<t.u+margin&&u+margin>t.a&&b<t.v+margin&&v+margin>t.b))continue;
        rect={a,b,u,v};cy=y;break
      }
      // 仙界地名有的挤在同一栏，只隔十余图格。深层排不下时，把题字挪到
      // 同栏近侧的空白处；不改原签位、也不把列举顺序连成道路。
      if(!rect&&!scene&&r==='x'&&z>=5.5&&(z>=7||used.some(t=>t.spine===p.x))){
        const sideGap=margin+1;
        for(const offset of [0,1,-1,1.85,-1.85,2.95,-2.95]){
          const y=cy+offset*size,b=y-bh/2,v=b+bh;
          if(cam.y+b<1||cam.y+v>h-1)continue;
          const row=used.filter(t=>b<t.v+margin&&v+margin>t.b);
          const candidates=[cx-bw/2,...row.flatMap(t=>[t.u+sideGap,t.a-bw-sideGap])];
          candidates.sort((a,b)=>Math.abs(a+bw/2-cx)-Math.abs(b+bw/2-cx));
          const a=candidates.find(a=>Math.abs(a+bw/2-cx)<=bw+2*size&&
            a+cam.x>=2&&a+bw+cam.x<w-2&&(b+cam.y>nav.bottom||a+bw+cam.x<nav.left)&&
            row.every(t=>a>=t.u+margin||a+bw+margin<=t.a));
          if(a===undefined)continue;
          rect={a,b,u:a+bw,v};cx=a+bw/2;cy=y;break
        }
      }
      if(!rect)continue;
      rect.spine=p.x;
      used.push(rect);
      // 停下时只裁掉贴着屏边的半字。视野以外的整签提前排好并留在合成层，
      // 不在起拖那一帧同时把上百个带描边的字从 hidden 翻成 visible。
      const l=rect.a+cam.x,t=rect.b+cam.y,rgt=rect.u+cam.x,bot=rect.v+cam.y;
      const rim=l<0||t<0||rgt>w||bot>h;
      if(rim&&rgt>-10&&l<w+10&&bot>-10&&t<h+10)continue;
      const btn=el('button','name'+(large?' major':p.t>0&&!scene?' tiny':'')+(p.go?' door':''));
      btn.textContent=p.n;btn.type='button';btn.dataset.kind=p.k;btn._point=p;
      if(p.go)btn.dataset.door=p.go;
      if(seal>=0){
        const glyph=el('i','seal');
        glyph.style.backgroundImage='url("'+base+'x/seal'+seal+'.webp")';
        btn.prepend(glyph)
      }
      btn.style.cssText='left:'+cx+'px;top:'+cy+'px;--size:'+size+'px;--a:'+angle+'deg';
      if(rim){
        btn.classList.add('rim');btn.tabIndex=-1;btn.setAttribute('aria-hidden','true')
      }
      if(scene)p.button=btn;
      bundle.append(btn)
    }
    ink.replaceChildren(bundle);
    atlas.dataset.zoom=''+Math.round(z*100);
  }

  // 底稿始终留在下层，2px 瓦片出血消除边缝。只换已解码且仍在视窗内的细片。
  function refine(){
    if(cur.scene)return;
    const realm=cur,{m,r,width,paper,tiles}=realm;
    const world=width*cam.k*Math.min(devicePixelRatio,1.7);
    let level=0;
    while(level+1<m.spec.length&&world>m.spec[level][0]*(level<2?1.13:1.16))level++;
    const [W,H]=m.spec[level],ratio=W/width,s=ratio/cam.k;
    const needed=new Set(),jobs=[],d=m.tile,g=m.g;
    if(level)for(let y=Math.max(0,Math.floor(-cam.y*s/d)*d);y<Math.min(H,(h-cam.y)*s);y+=d)
      for(let x=Math.max(0,Math.floor(-cam.x*s/d)*d);x<Math.min(W,(w-cam.x)*s);x+=d){
        const k=level+'/'+x/d+'-'+y/d;
        needed.add(k);
        if(tiles.has(k)){jobs.push(tiles.get(k).done);continue}
        const a=Math.max(0,x-g),b=Math.max(0,y-g);
        const sw=Math.min(W,x+d+g)-a,sh=Math.min(H,y+d+g)-b;
        const tile=img(base+r+'/'+k+'.webp');
        tile.className='tile';
        tile.style.cssText='left:'+a/ratio+'px;top:'+b/ratio+'px;width:'+sw/ratio+'px;height:'+sh/ratio+'px;z-index:'+level;
        const done=ready(tile).then(()=>{
          if(cur!==realm||!tiles.has(k)||tiles.get(k).tile!==tile)return;
          paper.append(tile);
          if(!reduced.matches)return tile.animate([{opacity:0},{opacity:1}],{duration:135}).finished.catch(()=>{})
        }).catch(()=>{if(tiles.get(k)?.tile===tile)tiles.delete(k)});
        tiles.set(k,{tile,done});jobs.push(done)
      }
    atlas.dataset.pending=String(jobs.length);
    const pending=realm.draw=(realm.draw||0)+1;
    const trim=()=>{
      if(cur!==realm||pending!==realm.draw)return;
      for(const [k,v] of tiles)if(!needed.has(k)){v.tile.remove();tiles.delete(k)}
      realm.level=level;atlas.dataset.layer=String(level);atlas.dataset.pending='0'
    };
    if(!jobs.length)trim();else Promise.all(jobs).then(trim)
  }

  // 题跋只留地名与一句话。隐在母地名下的入口借原句中的字进入。
  let active;
  function closeNote(){
    if(active)active.classList.remove('selected');active=null;
    note.hidden=true;note.replaceChildren()
  }
  function message(n,d,extra,x=w/2,y=h/2,links=[]){
    closeNote();
    const text=el('div','copy'),title=el('b');
    title.textContent=n;text.append(title);
    const path=el('span','path');
    let tail=d;
    for(const [name,id] of links){
      const button=el('button');button.textContent=name;
      button.onclick=()=>go(cur.r,id);
      const part=tail.indexOf(name);
      if(part>=0){text.append(tail.slice(0,part),button);tail=tail.slice(part+name.length)}
      else path.append(button)
    }
    text.append(tail);if(path.childNodes.length)text.append(path);if(extra)text.append(extra);
    note.append(text);note.hidden=false;
    const line=note.offsetWidth,dy=note.offsetHeight;
    const top=y-dy-38>25?y-dy-38:y+38;
    note.style.left=clamp(x-line*.5,33,w-line-33)+'px';
    note.style.top=clamp(top,23,h-dy-23)+'px'
  }
  // 洞天内的建筑与题签共享一个入口；空白处仍只收起小注。
  function landmarkHit(e){
    if(!cur.scene)return null;
    const x=(e.clientX-cam.x)/cam.k,y=(e.clientY-cam.y)/cam.k;
    let target=null,best=1;
    for(const p of cur.rows){
      const score=((x-p.x)/100)**2+((y-p.y+99)/76)**2;
      if(score<best&&p.button?.isConnected){target=p.button;best=score}
    }
    return target
  }
  function select(button){
    if(!button||active===button){closeNote();return}
    const p=button._point;
    if(p.go)return go(cur.r,p.go,p.n);
    const b=button.getBoundingClientRect();
    let next;
    if(p.cross){
      const [realm,scene,label]=p.cross;
      next=el('button');next.textContent=label;next.onclick=()=>go(realm,scene);
    }
    message(p.n,p.d,next,b.x+b.width/2,b.y+b.height/2,p.into);
    active=button;active.classList.add('selected')
  }

  let frame=0,settle=0,goal=null,last=0,vx=0,vy=0;
  const pointers=new Map();
  let previous,hit,drag=false,held=false;
  function cancel(){
    cancelAnimationFrame(frame);frame=0;goal=null;vx=vy=0;clearTimeout(settle);
    pointers.clear();held=drag=false;atlas.classList.remove('panning')
  }
  function still(){
    if(!cur||drag||goal||frame||busy)return;
    placeNames();refine();atlas.dataset.phase='still'
  }
  function loop(){
    if(!frame)frame=requestAnimationFrame(tick)
  }
  function tick(now){
    frame=0;
    const dt=clamp(now-last,4,34);last=now;
    if(goal){
      const a=reduced.matches?1:1-Math.exp(-dt/56);
      if(Math.abs(cam.k-goal.k)*cur.width<.4||a===1){
        cam=goal;goal=null;
      }else{
        for(const p of ['x','y','k'])cam[p]+=(goal[p]-cam[p])*a
      }
    }else if(!held&&(vx||vy)){
      cam.x+=vx*dt;cam.y+=vy*dt;bound(cam);
      vx*=Math.exp(-dt/118);vy*=Math.exp(-dt/118);
      if(Math.hypot(vx,vy)<.019||reduced.matches)vx=vy=0
    }
    apply();
    if(goal||!held&&(vx||vy))loop();
    else if(!held){clearTimeout(settle);settle=setTimeout(still,32)}
  }
  function zoom(q,f,px,py,dx=0,dy=0){
    const k=clamp(q.k*f,home,home*(cur.scene?4:10));
    return bound({k,x:px+dx-(px-q.x)*k/q.k,y:py+dy-(py-q.y)*k/q.k})
  }
  atlas.addEventListener('wheel',e=>{
    e.preventDefault();if(busy||!cur||held)return;
    closeNote();vx=vy=0;
    const unit=e.deltaMode===1?18:e.deltaMode===2?370:1;
    const scale=Math.exp(clamp(-e.deltaY*unit*(e.ctrlKey?.008:.001733),-2.65,2.65));
    goal=zoom(goal||cam,scale,e.clientX,e.clientY);atlas.dataset.phase='zoom';
    loop()
  },{passive:false});
  function gesture(){
    const [a,b]=pointers.values();
    if(!b)return {...a,span:0};
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),time:Math.max(a.time,b.time)}
  }
  const point=e=>({x:e.clientX,y:e.clientY,time:e.timeStamp});
  atlas.addEventListener('pointerdown',e=>{
    if(busy||!cur||e.button!==0||pointers.size>1)return;
    e.preventDefault();atlas.setPointerCapture(e.pointerId);
    goal=null;clearTimeout(settle);vx=vy=0;
    pointers.set(e.pointerId,point(e));held=true;
    // 小注打开时，用手指实际落点判空，避免浏览器把邻近空地吸附到另一个题签。
    const aim=e.pointerType==='touch'&&!note.hidden?document.elementFromPoint(e.clientX,e.clientY):e.target;
    hit=aim?.closest('.name')||landmarkHit(e);previous=gesture();
    if(pointers.size>1){drag=true;closeNote();hit=null;atlas.dataset.phase='move';atlas.classList.add('panning')}
  });
  atlas.addEventListener('pointermove',e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,point(e));
    const q=gesture(),dx=q.x-previous.x,dy=q.y-previous.y;
    if(!drag&&Math.hypot(dx,dy)<4)return;
    if(!drag){drag=true;closeNote();atlas.classList.add('panning');atlas.dataset.phase='move'}
    if(q.span){
      cam=zoom(cam,q.span/previous.span,previous.x,previous.y,dx,dy);
      vx=vy=0
    }else{
      const delta=clamp(q.time-previous.time,6,45);
      cam.x+=dx;cam.y+=dy;bound(cam);
      vx=clamp(.54*vx+.46*dx/delta,-2.2,2.2);vy=clamp(.54*vy+.46*dy/delta,-2.2,2.2)
    }
    previous=q;loop()
  });
  function end(e){
    if(!pointers.delete(e.pointerId))return;
    if(pointers.size){previous=gesture();return}
    held=false;atlas.classList.remove('panning');
    if(!drag&&e.type==='pointerup')select(hit);
    if(reduced.matches||e.type!=='pointerup'||e.timeStamp-previous.time>80)vx=vy=0;
    if(drag){drag=false;loop()}
    else if(!busy&&atlas.dataset.phase!=='still'){cancelAnimationFrame(frame);frame=0;still()}
    hit=null
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])atlas.addEventListener(type,end);
  atlas.addEventListener('click',e=>{if(!e.detail&&e.target.closest('.name'))select(e.target.closest('.name'))});
  window.addEventListener('keydown',e=>{
    if(busy||!cur||e.altKey||e.ctrlKey||e.metaKey)return;
    if(e.key==='Escape'){e.preventDefault();back();return}
    if(e.key==='Home'){cancel();closeNote();fit();still();return}
    const d={ArrowLeft:[80,0],ArrowRight:[-80,0],ArrowUp:[0,80],ArrowDown:[0,-80]}[e.key];
    if(!d&&!['+','=','-'].includes(e.key))return;
    e.preventDefault();closeNote();
    atlas.dataset.phase=d?'move':'zoom';vx=vy=0;
    const a=d||[0,0];goal=zoom(goal||cam,d?1:e.key==='-'?.75:1/.75,w/2,h/2,...a);
    if(d){cam=goal;goal=null}loop()
  });
  const first=address();if(stack()?.key===key(first))first.view=stack().view;
  visit(first,false)
})();
