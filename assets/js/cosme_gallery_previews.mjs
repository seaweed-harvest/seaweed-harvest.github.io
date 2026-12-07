// Private, bounded gallery preview loader. Originals are never changed.
export function createGalleryPreviews(client,bucket,{limit=3,cacheLimit=96}={}){
  const cache=new Map(),jobs=new Map(),queue=[];
  let active=0,paused=false,observer=null;
  const targets=new Map();
  function evict(){
    for(const [path,url] of cache){
      if(cache.size<=cacheLimit)break;
      if([...targets.values()].some(t=>t.path===path&&t.visible))continue;
      URL.revokeObjectURL(url);cache.delete(path);
    }
  }
  function touch(path){
    const url=cache.get(path);if(url){cache.delete(path);cache.set(path,url)}return url;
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
  function paint(path,url,kind="small"){for(const t of visibleTargets(path)){t.img.src=url;t.img.dataset.preview=kind}}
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
    if(paused||!visibleTargets(path).length)return;
    const hit=touch(path);if(hit){paint(path,hit);return}
    if(jobs.has(path))return;
    const job={path,controller:new AbortController(),started:false};
    jobs.set(path,job);queue.push(job);pump();
  }
  function pump(){
    while(!paused&&active<limit&&queue.length){
      const job=queue.shift(),path=job.path;
      if(jobs.get(path)!==job||!visibleTargets(path).length){if(jobs.get(path)===job)jobs.delete(path);continue}
      job.started=true;active++;
      const timeout=setTimeout(()=>job.controller.abort(),25000);
      (async()=>{
        const {data,error}=await client.storage.from(bucket).createSignedUrl(path,300);
        if(error||!data?.signedUrl)throw error||Error("Preview unavailable");
        if(job.controller.signal.aborted) return;
        try{
          const response=await fetch(data.signedUrl,{signal:job.controller.signal});
          if(!response.ok)throw Error("Preview download failed");
          const blob=await smallBlob(await response.blob());
          if(job.controller.signal.aborted||jobs.get(path)!==job)return;
          const url=URL.createObjectURL(blob);cache.set(path,url);paint(path,url);evict();
        }catch(error){
          if(!job.controller.signal.aborted&&jobs.get(path)===job)await fallbackOriginal(job,data.signedUrl);
        }
      })().catch(()=>{
        // Leave a tappable tile; opening it still uses the independent original viewer.
      }).finally(()=>{
        clearTimeout(timeout);
        if(jobs.get(path)===job)jobs.delete(path);
        active--;pump();
      });
    }
  }
  function cancel(path){
    if(visibleTargets(path).length)return;
    const job=jobs.get(path);if(job){job.controller.abort();jobs.delete(path)}
  }
  function unregister(img){
    const t=targets.get(img);if(!t)return;
    observer?.unobserve(img);targets.delete(img);img.removeAttribute("src");delete img.dataset.preview;cancel(t.path);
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
          else{t.img.removeAttribute("src");delete t.img.dataset.preview;cancel(t.path)}
        }
        evict();
      },{rootMargin:"200px 0px"});
      observer.observe(img);
    }else{targets.get(img).visible=true;schedule(path)}
  }
  function pause(){
    paused=true;for(const job of jobs.values())job.controller.abort();
    jobs.clear();queue.length=0;
  }
  function resume(){paused=false;for(const t of targets.values())if(t.visible&&t.img.isConnected&&!t.img.getAttribute("src"))schedule(t.path);pump()}
  function reset(){
    pause();observer?.disconnect();observer=null;
    for(const t of targets.values()){t.img.removeAttribute("src");delete t.img.dataset.preview}
    targets.clear();paused=false;
  }
  function clear(){reset();for(const url of cache.values())URL.revokeObjectURL(url);cache.clear()}
  return {register,unregister,pause,resume,reset,clear};
}
