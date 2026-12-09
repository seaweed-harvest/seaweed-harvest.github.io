// Private, bounded gallery preview loader. Originals are never changed.
export function createGalleryPreviews(client,bucket,{limit=3,cacheLimit=1024,cacheBytesLimit=48*1024*1024,mountedLimit=160}={}){
  const cache=new Map(),jobs=new Map(),queue=[],mounted=new Map();
  let cacheBytes=0;
  const thumbnailBucket="cosme-project-thumbnails",stored=new Set();
  const thumbnailPath=path=>path+".thumb.jpg";
  let canStore=false,preparation=null;
  let active=0,activeOriginal=0,paused=false,observer=null;
  const signed=new Map(),signPending=new Map();
  let signScheduled=false;
  function signThumbnail(path){
    const old=signed.get(path);
    if(old&&old.expires>Date.now())return old.promise;
    let resolve;const promise=new Promise(r=>{resolve=r});
    const entry={promise,expires:Date.now()+240000,resolve};
    signed.set(path,entry);signPending.set(path,entry);
    while(signed.size>256)signed.delete(signed.keys().next().value);
    if(!signScheduled){signScheduled=true;queueMicrotask(flushSignatures)}
    return promise;
  }
  async function flushSignatures(){
    signScheduled=false;const pending=[...signPending];signPending.clear();
    for(let i=0;i<pending.length;i+=48){
      const batch=pending.slice(i,i+48);
      try{
        const {data,error}=await client.storage.from(thumbnailBucket).createSignedUrls(batch.map(([p])=>thumbnailPath(p)),300);
        if(error)throw error;
        const urls=new Map((data||[]).map(row=>[row.path,row.signedUrl]));
        for(const [path,entry] of batch){
          const url=urls.get(thumbnailPath(path))||null;
          if(!url&&signed.get(path)===entry)signed.delete(path);
          entry.resolve(url);
        }
      }catch{for(const [path,entry] of batch){if(signed.get(path)===entry)signed.delete(path);entry.resolve(null)}}
    }
  }
  function setStoredPaths(paths,editable){stored.clear();for(const p of paths||[])stored.add(p);canStore=editable===true;}
  async function saveThumbnail(path,blob){
    if(!canStore||stored.has(path)||blob.size>131072)return stored.has(path);
    const response=await client.storage.from(thumbnailBucket).upload(thumbnailPath(path),blob,{contentType:"image/jpeg",cacheControl:"3600",upsert:false});
    if(response.error&&!/already exists|duplicate|409/i.test(String(response.error.message)+" "+String(response.error.statusCode)))return false;
    stored.add(path);return true;
  }
  async function loadBlob(bucketName,path,signal){
    let url=null;
    if(bucketName===thumbnailBucket)url=await signThumbnail(path.slice(0,-10));
    if(signal?.aborted)throw Error("Cancelled");
    if(!url){const {data,error}=await client.storage.from(bucketName).createSignedUrl(path,300);
      if(error||!data?.signedUrl)throw error||Error("Image unavailable");url=data.signedUrl;}
    if(signal?.aborted)throw Error("Cancelled");
    const response=await fetch(url,{signal});
    if(!response.ok)throw Error("Image download failed");
    return response.blob();
  }
  async function storeFromBlob(path,blob){
    if(!canStore||!path||!blob||stored.has(path))return false;
    try{return await saveThumbnail(path,await smallBlob(blob))}catch{return false}
  }
  function missingCount(paths){return paths.filter(path=>!stored.has(path)).length}
  async function prepare(paths,onProgress=()=>{}){
    if(!canStore||preparation)return;
    pause();const controller=new AbortController();preparation=controller;
    const missing=[...new Set(paths)].filter(path=>!stored.has(path));
    let saved=0,failed=0,attempted=0;
    try{
      onProgress({saved,failed,attempted,total:missing.length});
      for(const path of missing){
        if(controller.signal.aborted||document.visibilityState==="hidden")break;
        try{
          const blob=await smallBlob(await loadBlob(bucket,path,controller.signal));
          if(controller.signal.aborted)break;
          if(await saveThumbnail(path,blob))saved++;else failed++;
        }catch{if(controller.signal.aborted)break;failed++}
        attempted++;onProgress({saved,failed,attempted,total:missing.length});
      }
      return {saved,failed,attempted,total:missing.length,stopped:attempted<missing.length};
    }finally{if(preparation===controller){preparation=null;resume()}}
  }
  function stopPreparation(){if(preparation){const previous=preparation;preparation=null;previous.abort();resume()}}
  const targets=new Map();
  function releaseTile(t){
    t.img.removeAttribute("src");delete t.img.dataset.preview;mounted.delete(t.img);
  }
  function trimMounted(){
    for(const [img,t] of mounted){
      if(mounted.size<=mountedLimit)break;
      if(t.visible)continue;
      releaseTile(t);
    }
  }
  function evict(){
    trimMounted();
    for(const [path,entry] of cache){
      if(cache.size<=cacheLimit&&cacheBytes<=cacheBytesLimit)break;
      if([...targets.values()].some(t=>t.path===path&&t.visible))continue;
      for(const t of targets.values())if(t.path===path&&t.img.getAttribute("src")===entry.url)releaseTile(t);
      URL.revokeObjectURL(entry.url);cache.delete(path);cacheBytes-=entry.bytes;
    }
  }
  function touch(path){
    const entry=cache.get(path);
    if(entry){cache.delete(path);cache.set(path,entry)}
    return entry?.url;
  }
  function remember(path,blob){
    const existing=cache.get(path);
    if(existing)return touch(path);
    const url=URL.createObjectURL(blob);
    const bytes=Number(blob.size)||0;
    cache.set(path,{url,bytes});cacheBytes+=bytes;return url;
  }
  async function smallBlob(blob){
    let source,temporary;
    try{
      if(typeof createImageBitmap==="function"){
        try{source=await createImageBitmap(blob)}catch{}
      }
      if(!source){
        temporary=URL.createObjectURL(blob);
        source=await new Promise((resolve,reject)=>{
          const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error("Preview decode failed"));img.src=temporary;
        });
      }
      const w=source.width,h=source.height,scale=Math.min(1,360/Math.max(w,h));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      const ctx=canvas.getContext("2d");if(!ctx)throw Error("Preview canvas unavailable");
      ctx.drawImage(source,0,0,canvas.width,canvas.height);
      return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error("Preview encoding failed")),"image/jpeg",0.76));
    }finally{source?.close?.();if(temporary)URL.revokeObjectURL(temporary)}
  }
  function visibleTargets(path){return [...targets.values()].filter(t=>t.path===path&&t.visible&&t.img.isConnected)}
  function paint(path,url,kind="small"){
    for(const t of visibleTargets(path)){
      if(t.img.getAttribute("src")!==url)t.img.src=url;
      t.img.dataset.preview=kind;
      mounted.delete(t.img);if(kind==="small")mounted.set(t.img,t);
    }
    trimMounted();
  }
  function fallbackOriginal(job,url){
    return new Promise(resolve=>{
      const preloaded=new Image();let timer;
      const finish=()=>{clearTimeout(timer);job.controller.signal.removeEventListener("abort",stop);preloaded.onload=null;preloaded.onerror=null;resolve()};
      const stop=()=>{preloaded.removeAttribute("src");finish()};
      preloaded.onload=()=>{if(!job.controller.signal.aborted&&jobs.get(job.path)===job)paint(job.path,url,"original");finish()};
      preloaded.onerror=finish;timer=setTimeout(stop,15000);
      job.controller.signal.addEventListener("abort",stop,{once:true});
      if(job.controller.signal.aborted){stop();return}
      preloaded.src=url;
    });
  }
  function schedule(path){
    if(!visibleTargets(path).length)return;
    const hit=touch(path);if(hit){paint(path,hit);return}
    if(paused)return;
    if(jobs.has(path))return;
    if(stored.has(path))signThumbnail(path);
    const job={path,controller:new AbortController(),started:false};
    jobs.set(path,job);queue.push(job);pump();
  }
  function pump(){
    while(!paused&&active<Math.max(limit,8)&&queue.length){
      const next=queue.findIndex(job=>stored.has(job.path)||activeOriginal<limit);
      if(next<0)break;
      const job=queue.splice(next,1)[0],path=job.path;
      if(jobs.get(path)!==job||!visibleTargets(path).length){if(jobs.get(path)===job)jobs.delete(path);continue}
      const original=!stored.has(path);let retryOriginal=false;
      job.started=true;active++;if(original)activeOriginal++;
      const timeout=setTimeout(()=>job.controller.abort(),25000);
      (async()=>{
        if(stored.has(path)){
          try{
            const blob=await loadBlob(thumbnailBucket,thumbnailPath(path),job.controller.signal);
            if(job.controller.signal.aborted||jobs.get(path)!==job)return;
            const url=remember(path,blob);paint(path,url);evict();return;
          }catch{if(job.controller.signal.aborted)return;stored.delete(path);signed.delete(path);retryOriginal=true;return}
        }
        const {data,error}=await client.storage.from(bucket).createSignedUrl(path,300);
        if(error||!data?.signedUrl)throw error||Error("Preview unavailable");
        if(job.controller.signal.aborted) return;
        try{
          const response=await fetch(data.signedUrl,{signal:job.controller.signal});
          if(!response.ok)throw Error("Preview download failed");
          const blob=await smallBlob(await response.blob());
          if(job.controller.signal.aborted||jobs.get(path)!==job)return;
          const url=remember(path,blob);paint(path,url);evict();
          if(canStore&&!job.controller.signal.aborted)await saveThumbnail(path,blob).catch(()=>false);
        }catch(error){
          if(!job.controller.signal.aborted&&jobs.get(path)===job)await fallbackOriginal(job,data.signedUrl);
        }
      })().catch(()=>{
        // Leave a tappable tile; opening it still uses the independent original viewer.
      }).finally(()=>{
        clearTimeout(timeout);
        if(jobs.get(path)===job)jobs.delete(path);
        active--;if(original)activeOriginal--;
        if(retryOriginal&&!paused&&!job.controller.signal.aborted)schedule(path);
        pump();
      });
    }
  }
  function cancel(path){
    if(visibleTargets(path).length)return;
    const job=jobs.get(path);
    // A small download already underway is useful on return; finish it and cache it.
    if(job?.started&&stored.has(path))return;
    if(job){job.controller.abort();jobs.delete(path)}
  }
  function unregister(img){
    const t=targets.get(img);if(!t)return;
    observer?.unobserve(img);targets.delete(img);releaseTile(t);cancel(t.path);
  }
  function register(img,path){
    targets.set(img,{img,path,visible:false});
    if(typeof IntersectionObserver==="function"){
      if(!observer)observer=new IntersectionObserver(entries=>{
        for(const entry of entries){
          const t=targets.get(entry.target);if(!t)continue;
          if(!t.img.isConnected){unregister(t.img);continue}
          t.visible=entry.isIntersecting;
          if(t.visible)schedule(t.path);
          else{
            // Keep decoded small previews mounted within a bounded working set.
            // Older previews retain their compressed blob in the session cache.
            if(t.img.dataset.preview!=="small")releaseTile(t);
            cancel(t.path);
          }
        }
        evict();
      },{rootMargin:"500px 0px"});
      observer.observe(img);
    }else{targets.get(img).visible=true;schedule(path)}
  }
  function pause(){
    paused=true;if(preparation){const previous=preparation;preparation=null;previous.abort()}
    for(const job of jobs.values())job.controller.abort();
    jobs.clear();queue.length=0;
  }
  function resume(){paused=false;for(const t of targets.values())if(t.visible&&t.img.isConnected&&!t.img.getAttribute("src"))schedule(t.path);pump()}
  function reset(){
    pause();observer?.disconnect();observer=null;
    for(const t of targets.values())releaseTile(t);
    targets.clear();mounted.clear();paused=false;
  }
  function clear(){reset();for(const entry of cache.values())URL.revokeObjectURL(entry.url);cache.clear();cacheBytes=0;stored.clear();signed.clear();for(const entry of signPending.values())entry.resolve(null);signPending.clear();canStore=false}
  return {register,unregister,pause,resume,reset,clear,setStoredPaths,storeFromBlob,missingCount,prepare,stopPreparation};
}
