import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('all eight shed locations agree in config and helper; existing backend preserved',()=>{
 const config=read('assets/js/dryer_table_config.js');
 const helper=read('assets/js/dryer_table_shed_locations.js');
 for(let i=1;i<=8;i++){
  const pattern=new RegExp('value: "bati-dryer-shed-t'+i+'",\\s*label: "Dryer Shed - T'+i+'",\\s*stationUid: "ST-0102",\\s*bayCount: 1,\\s*noConfiguration: true');
  assert.match(config,pattern);
  assert.match(helper,pattern);
 }
 assert.ok(helper.includes('LEGACY_DRYER_SHED_CODE = "bati-dryer-shed"'));
 assert.ok(helper.includes('legacyOption.hidden = true'));
 assert.ok(config.includes('wwzmajhdusfyfskppupg.supabase.co'));
});
