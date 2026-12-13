import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {photoFingerprint,selectNewPhotos,queueCounts,matchQueuedReplacements} from '../assets/js/cosme_photo_upload_queue.mjs';

const src=path=>readFileSync(new URL(path,import.meta.url),'utf8');

test('duplicate photos already recorded on server are excluded after a restarted selection',()=>{
  const files=[
    {name:'IMG_0069.jpeg',size:4469624,lastModified:1},
    {name:'IMG_0200.jpeg',size:555123,lastModified:2},
    {name:'IMG_0200.jpeg',size:555123,lastModified:2}
  ];
  const saved=[{filename:'IMG_0069.jpg',byte_size:1004427,
    photo_metadata:{original_filename:'IMG_0069.jpeg',original_bytes:4469624}}];
  const result=selectNewPhotos(files,saved);
  assert.deepEqual(result.selected.map(x=>x.index),[1]);
  assert.equal(result.skipped,2);
  assert.equal(photoFingerprint('IMG_0069.JPEG',4469624),photoFingerprint('img_0069.jpeg',4469624));
});

test('recovery distinguishes stored photos and pending metadata without re-uploading images',()=>{
  const records=[
    {ready:true,metadataSaved:true},
    {ready:true,metadataSaved:false,uploaded:true},
    {ready:false,metadataSaved:false,uploaded:true},
    {ready:false,metadataSaved:false,uploaded:false}
  ];
  assert.deepEqual(queueCounts(records),{saved:2,complete:1,waiting:3,metadataPending:1});
  assert.deepEqual(queueCounts(records.slice(0,1)),{saved:1,complete:1,waiting:0,metadataPending:0});
});

test('original images are stored in IndexedDB before uploads begin',()=>{
  const queue=src('../assets/js/cosme_photo_upload_queue.mjs');
  const upload=src('../assets/js/cosme_project_library.mjs');
  assert.match(queue,/indexedDB\.open/);
  assert.match(queue,/store\.put\(photo\)/);
  assert.match(queue,/await putQueuedPhoto\(\{ key:/);
  assert.ok(queue.indexOf('await putQueuedPhoto({ key:') < queue.indexOf('await putBatch(batch)'));
  assert.match(upload,/await createQueuedBatch\(/);
  assert.match(upload,/entry\.uploaded=true/);
  assert.match(upload,/entry\.ready=true/);
  assert.match(upload,/entry\.metadataSaved=true/);
  assert.match(upload,/await putQueuedPhoto\(entry\)/);
  assert.match(upload,/if\(\(entry\.ready\|\|entry\.uploaded\) && await verifySaved\(entry\)\)return/);
});

test('completion can be retried against the same immutable reservation',()=>{
  const upload=src('../assets/js/cosme_project_library.mjs');
  assert.match(upload,/if\(!entry\.reservation\)\{/);
  assert.match(upload,/entry\.reservation=await retry/);
  assert.doesNotMatch(upload,/entry\.reservation=check\(await retry/);
  assert.match(upload,/p_id:entry\.reservation\.id/);
  assert.match(upload,/upsert:false/);
  assert.match(upload,/statusCode\|\|stored\.error\.status\)!=="409"/);
  assert.match(upload,/cosme_library_list/);
  assert.match(upload,/savedBatchRecords=new Map/);
  assert.match(upload,/const found=known\?\.get\(entry\.index\+1\)/);
});

test('Home Screen service worker changes never force a reload during uploads',()=>{
  const pwa=src('../assets/js/pwa_bootstrap.js');
  const metrics=src('../assets/js/cosme_metrics_page.js');
  assert.doesNotMatch(pwa,/controllerchange[\s\S]*?window\.location\.reload\(\)/);
  assert.match(pwa,/pwa-last-route-v1/);
  assert.match(metrics,/cosme-last-tab/);
  assert.match(metrics,/cosmePhotoUploading !== "true"/);
  assert.match(metrics,/tab\(selected\)/);
});

test('reselection only restores incomplete photo references, never confirmed uploads',()=>{
  const entries=[
    {key:'b:0',originalName:'IMG_3239.jpeg',originalBytes:123,ready:false,uploaded:false},
    {key:'b:1',originalName:'IMG_3240.jpeg',originalBytes:456,ready:false,uploaded:false},
    {key:'b:2',originalName:'IMG_3000.jpeg',originalBytes:789,ready:true,uploaded:true},
    {key:'b:3',originalName:'IMG_3239.jpeg',originalBytes:999,ready:false,uploaded:false},
    {key:'b:4',originalName:'IMG_3239.jpeg',originalBytes:1,ready:true,uploaded:true}
  ];
  const result=matchQueuedReplacements(entries,[
    {name:'img_3239.JPEG',size:999},
    {name:'IMG_3240.jpeg',size:456},
    {name:'IMG_3000.jpeg',size:789},
    {name:'unrelated.jpg',size:400}
  ]);
  assert.deepEqual(result.matches.map(x=>x.entry.key),['b:3','b:1']);
  assert.deepEqual(result.unmatched,['IMG_3000.jpeg','unrelated.jpg']);
});
test('iPhone upload recovery copies photo bytes and refreshes old reservations',()=>{
  const queue=src('../assets/js/cosme_photo_upload_queue.mjs');
  const upload=src('../assets/js/cosme_project_library.mjs');
  assert.match(queue,/const bytes=await file\.arrayBuffer\(\)/);
  assert.match(queue,/durable=new Blob\(\[bytes\]/);
  assert.match(upload,/Re-select remaining photos/);
  assert.match(upload,/matchQueuedReplacements\(entries,selected\)/);
  assert.match(upload,/entry\.original=new Blob\(\[bytes\]/);
  assert.match(upload,/Date\.now\(\)-reservedAt>45\*60\*1000/);
  assert.match(upload,/entry\.reservation=null/);
  assert.match(upload,/p_id:entry\.reservation\.id/);
  assert.match(upload,/upload\(\s*entry\.reservation\.object_path,bytes,/);
  assert.match(upload,/if\(unavailableSource\(err\)\)/);
  assert.match(upload,/entry\.needsReselect=true/);
});

test('prior missing-iPhone-file errors require reselection rather than endless retry',()=>{
  const src=readFileSync(new URL('../assets/js/cosme_project_library.mjs',import.meta.url),'utf8');
  assert.match(src,/!entry\.needsReselect\)/);
  assert.match(src,/actionable\?"Resume "\+actionableCount\+" available":"Re-select missing photos"/);
  assert.match(src,/unavailableSource\(\{message:entry\.lastError\}\)/);
  assert.match(src,/if\(missing\)repairStatus\.textContent=/);
  const exact=matchQueuedReplacements([{key:'a',originalName:'IMG_3239.jpeg',originalBytes:42,ready:false,uploaded:false}],
    [{name:'IMG_3239.jpeg',size:40}]);
  assert.equal(exact.matches.length,1);
  assert.equal(exact.matches[0].entry.key,'a');
  assert.deepEqual(exact.unmatched,[]);
});

test('batch recovery checks server catalogue once and preflights missing local files',()=>{
  const src=readFileSync(new URL('../assets/js/cosme_project_library.mjs',import.meta.url),'utf8');
  const fn=src.slice(src.indexOf('    let savedBatchRecords=null;'),src.indexOf('    async function saveOne('));
  assert.match(fn,/async function refreshSavedBatch\(\)/);
  assert.match(fn,/savedBatchRecords=new Map/);
  assert.match(fn,/const known=refresh\?await refreshSavedBatch\(\)/);
  assert.match(fn,/entry\.needsReselect=false/);
  assert.match(src,/const existing=await refreshSavedBatch\(\)/);
  assert.match(src,/if\(\(!entry\.ready\|\|!entry\.metadataSaved\)&&existing\.has\(entry\.index\+1\)\)/);
  assert.match(src,/await source\.slice\(0,1\)\.arrayBuffer\(\)/);
  assert.match(src,/delete entry\.original;delete entry\.prepared;/);
  assert.match(src,/if\(!\(await verifySaved\(entry,true\)\)\)/);
});

test('unsaved photos can be explicitly skipped without deleting uploaded server photos',()=>{
  const srcCode=src('../assets/js/cosme_project_library.mjs');
  const start=srcCode.indexOf('    const finishPartial=button(');
  const end=srcCode.indexOf('    finishPartial.classList.add(',start);
  const action=srcCode.slice(start,end);
  assert.ok(start>0&&end>start);
  assert.ok(action.includes('if(!confirm('));
  assert.ok(action.indexOf('if(!confirm(')<action.indexOf('await deleteBatch(queued.id)'));
  assert.match(action,/form\.remove\(\);previews\.resume\(\);refreshResumeAction\(\);status\(summary\)/);
  assert.doesNotMatch(action,/client\.rpc|storage\.from/);
  assert.match(srcCode,/finishPartial.textContent="Clear unfinished upload"/);
});
test('photo tiles avoid a failing Free-tier transform request',()=>{
  const srcCode=src('../assets/js/cosme_project_library.mjs');
  const tile=srcCode.slice(srcCode.indexOf('  function photoTile('),srcCode.indexOf('  function card('));
  assert.match(tile,/previews\.register\(img,item\.object_path\)/);
  assert.doesNotMatch(tile,/transform:/);
  const previews=src("../assets/js/cosme_gallery_previews.mjs");
  assert.match(previews,/createSignedUrl\(path,300\)/);
  assert.doesNotMatch(previews,/transform:/);
  assert.match(previews,/if\(jobs\.has\(path\)\)return/);
});


test('JPEG exports can repair uniquely identified failed HEIC entries',()=>{
  const entry={key:'a',originalName:'IMG_2592.HEIC',originalBytes:42,needsReselect:true};
  const file={name:'img_2592.jpg',size:100};
  assert.equal(matchQueuedReplacements([entry],[file]).matches.length,1);
  assert.equal(matchQueuedReplacements([entry,{...entry,key:'b'}],[file]).matches.length,0);
  assert.equal(matchQueuedReplacements([{...entry,ready:true}],[file]).matches.length,0);
});
test('old prepared HEIC bytes are recovered once and other batches remain reachable',()=>{
  const code=src('../assets/js/cosme_project_library.mjs');
  assert.match(code,/entry\.original=source;delete entry\.prepared/);
  assert.match(code,/entry\.formatRecoveryVersion===1/);
  assert.match(code,/await recoverLegacyFormat\(entry\)/);
  assert.match(code,/pendingRecoveries\.push/);
  assert.match(code,/recoveryBatches\.filter\(b=>b\.id!==id\)/);
});
test('mislabeled HEIC reaches the decoder, then JPEG conversion or explicit repair',async()=>{
  const {prepareLibraryImage}=await import('../assets/js/cosme_photo_exif.mjs');
  const bytes=new Uint8Array([0,0,0,24,102,116,121,112,104,101,105,99,0,0,0,0,109,105,102,49]);
  const file=new File([bytes],'IMG_2592.HEIC',{type:'image/jpeg'});
  let called=0;
  const prevBitmap=globalThis.createImageBitmap,prevDocument=globalThis.document;
  globalThis.createImageBitmap=async()=>{throw Error('unsupported')};
  globalThis.document={createElement:()=>({getContext:()=>({drawImage(){}}),toBlob:(resolve)=>resolve(new Blob([new Uint8Array([255,216,255,217])],{type:'image/jpeg'}))})};
  try{
    const result=await prepareLibraryImage(file,{heicDecoder:async()=>{called++;return {width:120,height:100,close(){}}}});
    assert.equal(called,1);assert.equal(result.file.type,'image/jpeg');assert.equal(result.file.name,'IMG_2592.jpg');assert.equal(result.metadata.original_mime,'image/heic');
    await assert.rejects(prepareLibraryImage(file,{heicDecoder:async()=>{throw Error('failed')}}),{code:'PHOTO_FORMAT_RESELECT'});
  }finally{globalThis.createImageBitmap=prevBitmap;globalThis.document=prevDocument}
});
