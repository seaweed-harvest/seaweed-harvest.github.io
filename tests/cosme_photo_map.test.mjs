import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {photoPosition,photosWithPositions,clusterPhotoPositions,photosNearSite,mapPhotoCounts} from "../assets/js/cosme_photo_map_core.mjs";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");

test("camera GPS is exact and overrides the Mkwiro site fallback",()=>{
  const location=photoPosition({
    location:"Mkwiro, Kenya",
    photo_metadata:{gps:{latitude:-4.675681,longitude:39.396539}}
  });
  assert.deepEqual({lat:location.lat,lng:location.lng,source:location.source},
    {lat:-4.675681,lng:39.396539,source:"gps"});
});
test("site anchors come from existing tide site records",()=>{
  const mkwiro=photoPosition({location:"Mkwiro, Kwale County, Kenya"});
  const tumbe=photoPosition({location:"Tumbe, Kenya"});
  assert.equal(mkwiro.siteKey,"mkwiro");
  assert.equal(tumbe.siteKey,"tumbe");
  assert.equal(mkwiro.source,"site");
  assert.ok(mkwiro.lat!==tumbe.lat);
});
test("missing or ambiguous site and invalid GPS are not guessed",()=>{
  assert.equal(photoPosition({location:"Shimoni, Kenya"}),null);
  assert.equal(photoPosition({location:"Mkwiro and Tumbe"}),null);
  assert.equal(photoPosition({location:"Unknown",photo_metadata:{gps:{latitude:200,longitude:500}}}),null);
  const result=photosWithPositions([{location:"Mkwiro"},{location:"Unknown"}]);
  assert.equal(result.located.length,1);
  assert.equal(result.unmapped.length,1);
});
test("zoom clusters split without shifting photo coordinates",()=>{
  const points=[
    {item:{id:"a"},source:"gps",lat:-4.6756,lng:39.3965},
    {item:{id:"b"},source:"gps",lat:-4.6758,lng:39.3963},
    {item:{id:"c"},source:"site",lat:-4.463,lng:39.502}
  ];
  const broad=clusterPhotoPositions(points,p=>({x:p.lng*100,y:p.lat*100}),90);
  const close=clusterPhotoPositions(points,p=>({x:p.lng*50000,y:p.lat*50000}),90);
  assert.equal(broad.length,1);
  assert.equal(close.length,2);
  assert.equal(close.reduce((sum,g)=>sum+g.photos.length,0),3);
  assert.equal(close.find(g=>g.photos.some(p=>p.item.id==="c")).source,"site");
});
test("map uses existing Leaflet assets, protected links and the shared gallery filters",()=>{
  const map=read("../assets/js/cosme_photo_map.mjs");
  const gallery=read("../assets/js/cosme_project_library.mjs");
  const css=read("../assets/css/cosme_photo_map.css");
  assert.match(map,/leaflet\.js/);
  assert.ok(map.includes("https://tile.openstreetmap.org/{z}/{x}/{y}.png"));
  assert.ok(map.includes("OpenStreetMap contributors"));
  assert.ok(!map.includes("cartocdn"),"API-key-gated CARTO tiles must not return");
  assert.match(map,/createSignedUrl\(item\.object_path/);
  assert.match(map,/clusterPhotoPositions/);
  assert.match(map,/map\.flyTo/);
  assert.match(map,/onOpen\(representative\)/);
  assert.doesNotMatch(map,/innerHTML|getPublicUrl|navigator\.geolocation/);
  assert.match(gallery,/\["map","Map"\]/);
  assert.match(gallery,/photos:visible/);
  assert.match(gallery,/!mapMode&&visible\.length>photoLimit/);
  assert.match(css,/library-map-pin-count/);
  assert.match(css,/library-map-sheet/);
});

test("near-site jumps use actual GPS, preserve coordinates and respect supplied filters",()=>{
 const samples=[
  {id:"mk",location:"Mkwiro",asset:"Raft A",photo_metadata:{gps:{latitude:-4.67943,longitude:39.39882}}},
  {id:"tb",location:"Tumbe",asset:"Raft B",photo_metadata:{gps:{latitude:-4.46465,longitude:39.50539}}},
  {id:"fallback",location:"Mkwiro",asset:"Off-bottom A"},
  {id:"contradictory",location:"Mkwiro",photo_metadata:{gps:{latitude:-4.46465,longitude:39.50539}}},
  {id:"unknown",location:"Unknown"}
 ];
 const original=JSON.stringify(samples);
 const {located}=photosWithPositions(samples);
 assert.deepEqual(photosNearSite(located,"mkwiro").map(p=>p.item.id),["mk","fallback"]);
 assert.deepEqual(photosNearSite(located,"tumbe").map(p=>p.item.id),["tb","contradictory"]);
 assert.deepEqual(photosNearSite(located.filter(p=>p.source==="gps"),"mkwiro").map(p=>p.item.id),["mk"]);
 assert.deepEqual(mapPhotoCounts(samples.slice(0,1),samples),{visible:1,total:5,located:1,unmapped:0,visibleGps:1,totalGps:3});
 assert.equal(JSON.stringify(samples),original);
});
test("map count and navigation remain separate from grid pagination",()=>{
 const map=read("../assets/js/cosme_photo_map.mjs");
 const gallery=read("../assets/js/cosme_project_library.mjs");
 assert.match(gallery,/photos:visible,totalPhotos:activeItems/);
 assert.match(gallery,/releasePhotoMap\(\);mapState=null;draw\(\)/);
 assert.match(map,/photosNearSite\(visiblePositions\(\),key\)/);
 assert.match(map,/gpsOnly:|,gpsOnly/);
 assert.match(map,/library-map-location-badge/);
});
