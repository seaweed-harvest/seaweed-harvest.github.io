// Real Chromium, actual Leaflet and map module, synthetic photos only.
// Tile/thumbnail calls intercepted. No production credentials or data.
import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {spawn} from "node:child_process";
import {once} from "node:events";

const origin="http://127.0.0.1:8765";
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2m0AAAAASUVORK5CYII=","base64");
const server=spawn("python3",["-m","http.server","8765","--bind","127.0.0.1"],{stdio:"ignore"});
let browser;
try{
 for(let i=0;i<40;i++){
  try{if((await fetch(origin+"/cosme_metrics.html")).ok)break}catch{}
  if(i===39)throw Error("Static fixture server unavailable");
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 browser=await chromium.launch({executablePath:process.env.CHROME_BIN||"/usr/bin/google-chrome",headless:true,args:["--no-sandbox"]});
 for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:900}});
  const page=await context.newPage();
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.fulfill({status:200,contentType:"image/png",body:png});
   if(url.pathname==="/map-fixture.html")return route.fulfill({contentType:"text/html",body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/assets/css/cosme_photo_map.css"><div class="project-library"><div id="host" class="library-photo-map-host"></div></div>'});
   return route.continue();
  });
  await page.goto(origin+"/map-fixture.html");
  await page.evaluate(async()=>{
   const module=await import("/assets/js/cosme_photo_map.mjs");
   const gps=(latitude,longitude)=>({gps:{latitude,longitude}});
   const mk={id:"mk1",title:"Mkwiro raft A",asset:"Raft A",location:"Mkwiro",object_path:"mk1.jpg",photo_metadata:gps(-4.67943,39.39882)};
   window.photos=[mk,{...mk,id:"mk2",title:"Mkwiro raft B",object_path:"mk2.jpg"},
    {id:"tb",title:"Tumbe raft",asset:"Raft B",location:"Tumbe",object_path:"tb.jpg",photo_metadata:gps(-4.46465,39.50539)},
    {id:"site",title:"Approximate Mkwiro shore",location:"Mkwiro",asset:"Off-bottom A",object_path:"site.jpg"},
    {id:"none",title:"Unplaced",object_path:"none.jpg"}];
   const client={storage:{from:()=>({createSignedUrl:async path=>({data:{signedUrl:"https://fixture.invalid/"+path}})})}};
   window.opened=[];
   window.mount=async(photos,initialView)=>{window.renderer?.destroy();window.renderer=await module.createPhotoMap({client,host:document.querySelector("#host"),photos,totalPhotos:window.photos,bucket:"fixture-only",onOpen:item=>opened.push(item.id),initialView})};
   await mount(window.photos);
  });
  await page.getByRole("button",{name:"Mkwiro (3)",exact:true}).waitFor();
  await page.getByRole("button",{name:"Tumbe (1)",exact:true}).waitFor();
  assert.match(await page.locator(".library-map-detail-count").innerText(),/3 \/ 3 GPS photos.*5 \/ 5 visible/);
  const overflow=await page.locator(".library-map-floating").evaluate(e=>{const box=e.getBoundingClientRect(),parent=e.parentElement.getBoundingClientRect();return box.right>parent.right+1||box.left<parent.left-1});
  assert.equal(overflow,false,"controls overflow the map");
  await page.getByRole("button",{name:"GPS only",exact:true}).click();
  await page.getByRole("button",{name:"Mkwiro (2)",exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"GPS only",exact:true}).getAttribute("aria-pressed"),"true");
  await page.getByRole("button",{name:"Tumbe (1)",exact:true}).click();
  await page.waitForFunction(()=>{const view=renderer.getView();return Math.abs(view.lat+4.46465)<0.002 && Math.abs(view.lng-39.50539)<0.002;},{},{timeout:5000});
  const view=await page.evaluate(()=>renderer.getView());
  assert.ok(Math.abs(view.lat+4.46465)<0.002 && Math.abs(view.lng-39.50539)<0.002);
  await page.evaluate(async()=>mount([photos[2]],renderer.getView()));
  await page.getByRole("button",{name:"Tumbe (1)",exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Mkwiro (0)",exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole("button",{name:"GPS only",exact:true}).getAttribute("aria-pressed"),"true");
  assert.match(await page.locator(".library-map-detail-count").innerText(),/1 \/ 3 GPS photos.*1 \/ 5 visible/);
  await page.evaluate(async()=>mount(photos,{lat:-4.67943,lng:39.39882,zoom:16,gpsOnly:true}));
  await page.getByRole("button",{name:"Mkwiro (2)",exact:true}).waitFor();
  const group=page.locator(".leaflet-marker-icon").filter({has:page.locator(".library-map-pin-count")});
  await group.first().click();
  await page.getByRole("button",{name:/Mkwiro raft B/}).waitFor();
  await page.getByRole("button",{name:/Mkwiro raft B/}).click();
  assert.deepEqual(await page.evaluate(()=>opened),["mk2"]);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log("Map desktop/mobile accepted:",width);
 }
}finally{
 if(browser)await browser.close();
 server.kill();
 await once(server,"exit").catch(()=>{});
}
