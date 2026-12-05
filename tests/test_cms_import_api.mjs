import assert from 'node:assert/strict';
import {API,BASE,GH,TARGETS,readDraft,targetFor,trustedUrl,filePayload,commitSha,preflight,oauthMetadata,registerClient,cmsFile,workflowStatus} from '../assets/js/features/cms-import-api.mjs';
const target=TARGETS.screenshot,sha='a'.repeat(40),payload=JSON.stringify({schemaVersion:1,matches:[{}],tables:[]}),old=JSON.stringify({schemaVersion:1,matches:[],tables:[{}]});
assert.equal(targetFor('constructor'),null);
assert.equal(readDraft(JSON.stringify({kind:'screenshot',payload})).payload,payload);
assert.throws(()=>readDraft(JSON.stringify({kind:'rangliste',payload})));
assert.throws(()=>readDraft(JSON.stringify({kind:'rangliste',payload:JSON.stringify({schemaVersion:1,reports:[{confirmed:false}]})})));
assert.throws(()=>trustedUrl('https://app.pagescms.org.evil.test/token'));
assert.throws(()=>trustedUrl('https://user@app.pagescms.org/token'));
assert.equal(commitSha({sha}),sha);
assert.equal(filePayload({path:target.path,revision:sha,source:JSON.stringify({payload:old})},target),old);
assert.throws(()=>filePayload({path:'other',revision:sha,content:{payload:old}},target));
const response=(body,status=200)=>({ok:status<300,status,json:async()=>body});
function mock(previous=old,status='completed',conclusion='success'){
 return async (url,opt)=>{
  assert.equal(opt.credentials,'omit');
  assert.equal(opt.redirect,'error');
  if(url===BASE+'/files/'+target.file){
   assert.equal(opt.headers.Authorization,'Bearer test-token');
   if(opt.method==='PUT'){
    assert.equal(opt.headers['Idempotency-Key'],'test-key-123');
    assert.equal(JSON.parse(opt.body).revision,sha);
    return response({commit:sha});
   }
   return response({path:target.path,revision:sha,content:{payload:previous}});
  }
  assert.ok(url.startsWith(GH+'/'));
  assert.equal(opt.headers?.Authorization,undefined);
  if(url.includes('/contents/'))return response({encoding:'base64',content:Buffer.from(JSON.stringify({payload:previous})).toString('base64')});
  if(url.includes('/commits?'))return response([{sha}]);
  if(url.includes('/runs?'))return response({workflow_runs:[{head_sha:sha,status,conclusion,id:123}]});
  throw Error('Unexpected request');
 };
}
assert.deepEqual(await preflight(target,'test-token',payload,mock('')),{same:false,revision:sha});
assert.deepEqual(await preflight(target,'test-token',payload,mock()),{same:false,revision:sha});
assert.deepEqual(await preflight(target,'test-token',payload,mock(payload)),{same:true,sha});
await assert.rejects(preflight(target,'test-token',payload,mock(old,'in_progress',null)),/vorherige Datenblock/);
await assert.rejects(preflight(target,'test-token',payload,mock(old,'completed','failure')),/vorherige Datenblock/);
assert.equal((await cmsFile(target,'test-token','PUT',{revision:sha,content:{payload}},'test-key-123',mock())).commit,sha);
assert.equal((await workflowStatus(target,sha,mock())).id,123);
const meta={issuer:'https://app.pagescms.org',code_challenge_methods_supported:['S256'],authorization_endpoint:'https://app.pagescms.org/authorize',token_endpoint:'https://app.pagescms.org/token',registration_endpoint:'https://app.pagescms.org/register',token_endpoint_auth_methods_supported:['none']};
const authMock=async (url,opt)=>{
 if(url.includes('oauth-protected-resource'))return response({resource:API,authorization_servers:[meta.issuer]});
 if(url.includes('oauth-authorization-server'))return response(meta);
 assert.equal(url,meta.registration_endpoint);
 assert.equal(JSON.parse(opt.body).token_endpoint_auth_method,'none');
 return response({client_id:'public-client'});
};
assert.deepEqual(await oauthMetadata(authMock),meta);
assert.equal(await registerClient(meta,'https://www.ttf-laudenbach.de/pages/cms-import-speichern.html',authMock),'public-client');
await assert.rejects(oauthMetadata(async()=>response({resource:API,authorization_servers:['https://evil.test']})),/nicht freigegeben/);
console.log('CMS API: target, OAuth metadata, revision, safe writes and import status passed');
