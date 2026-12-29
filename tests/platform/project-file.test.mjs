import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {validateGlb} from '../../src/platform/project-file.js'
import {projectMiddleware} from '../../services/projects.mjs'

function makeGlb(generator='original'){
  // A minimal glTF asset with a real, space-padded JSON chunk; no external assets.
  const json=Buffer.from(JSON.stringify({asset:{version:'2.0',generator}}))
  const length=Math.ceil(json.length/4)*4
  const bytes=Buffer.alloc(20+length,0x20)
  bytes.write('glTF')
  bytes.writeUInt32LE(2,4)
  bytes.writeUInt32LE(bytes.length,8)
  bytes.writeUInt32LE(length,12)
  bytes.write('JSON',16)
  json.copy(bytes,20)
  return bytes
}

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'humanoit-glb-case-'))
  const server=createServer(projectMiddleware(dir))
  t.after(async()=>{
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})
    await rm(dir,{recursive:true,force:true})
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const headers={'x-humanoit':'projects',origin:base}
  const path=file=>'/?file='+encodeURIComponent(file)
  const get=(file,extra='')=>fetch(base+(file===undefined?'/':path(file)+extra),{headers})
  const save=(file,body,extra={})=>fetch(base+path(file),{method:'POST',body,
    headers:{...headers,'content-type':'application/octet-stream',...extra}})
  return {dir,get,save}
}

test('validateGlb accepts a GLB JSON payload regardless of extension case',()=>{
  const bytes=makeGlb()
  assert.deepEqual(JSON.parse(bytes.subarray(20).toString()),{asset:{version:'2.0',generator:'original'}})
  assert.equal(bytes.readUInt32LE(12)%4,0)
  for(const file of ['model.glb','model.GLB','model.Glb'])
    assert.doesNotThrow(()=>validateGlb(file,bytes))
  assert.throws(()=>validateGlb('model.obj',makeGlb()),{status:400})
  assert.throws(()=>validateGlb('model.GLB',new Uint8Array(12)),{status:400})
})

test('projectMiddleware saves and retrieves exact GLB bytes over HTTP for each extension case',async t=>{
  const {dir,get,save}=await fixture(t)
  const payload=makeGlb()
  const files=['lower.glb','upper.GLB','Mixed export · 01.Glb']
  for(const file of files){
    const good=await save(file,payload)
    assert.equal(good.status,200,file)
    const row=await good.json()
    assert.equal(row.file,file)
    assert.equal(row.size,payload.length)
    assert.equal(row.hasThumbnail,false)
    assert.match(row.version,/^[a-f0-9]{64}$/)
    assert.deepEqual(await readFile(join(dir,file)),payload)
    const mesh=await get(file,'&mesh=1')
    assert.equal(mesh.status,200,file)
    assert.equal(mesh.headers.get('content-type'),'application/octet-stream')
    assert.equal(mesh.headers.get('x-project-version'),row.version)
    assert.equal(mesh.headers.get('cache-control'),'no-store')
    assert.deepEqual(Buffer.from(await mesh.arrayBuffer()),payload)
    assert.equal((await get(file)).status,400)
    assert.equal((await get(file,'&mesh=1&thumbnail=1')).status,400)
  }
  assert.deepEqual(await (await get()).json(),{projects:[]})
  assert.deepEqual((await readdir(dir)).sort(),files.sort())
})

test('GLB duplicate and expected-version writes leave the original bytes intact',async t=>{
  const {dir,get,save}=await fixture(t)
  const file='hero.Glb',original=makeGlb(),replacement=makeGlb('replacement')
  const first=await save(file,original)
  assert.equal(first.status,200)
  const {version}=await first.json()
  for(const headers of [{},{'x-project-version':version},{'x-project-version':'stale'}]){
    const denied=await save(file,replacement,headers)
    assert.equal(denied.status,409)
    if(headers['x-project-version'])
      assert.equal((await denied.json()).error,'GLB exports require a new filename.')
    assert.deepEqual(await readFile(join(dir,file)),original)
    assert.deepEqual(Buffer.from(await (await get(file,'&mesh=1')).arrayBuffer()),original)
    assert.deepEqual(await readdir(dir),[file])
  }
  assert.equal((await save('new.GLB',replacement,{'x-project-version':version})).status,409)
  const invalid=makeGlb('invalid')
  invalid.writeUInt32LE(0x12345678,0)
  const denied=await save(file,invalid)
  assert.equal(denied.status,400)
  assert.equal((await denied.json()).error,'Incomplete GLB export.')
  assert.deepEqual(await readFile(join(dir,file)),original)
  assert.deepEqual(await readdir(dir),[file])
})

test('Windows case-insensitive GLB collisions cannot overwrite an existing export',{
  skip:process.platform!=='win32'?'requires the Windows filesystem':false
},async t=>{
  const {dir,get,save}=await fixture(t)
  const file='Hero.GLB',alias='hero.glb',original=makeGlb()
  assert.equal((await save(file,original)).status,200)
  // Prove this directory aliases the names before testing collision handling.
  assert.deepEqual(await readFile(join(dir,alias)),original)
  assert.equal((await save(alias,makeGlb('replacement'))).status,409)
  assert.deepEqual(await readFile(join(dir,file)),original)
  const mesh=await get(alias,'&mesh=1')
  assert.equal(mesh.status,200)
  assert.deepEqual(Buffer.from(await mesh.arrayBuffer()),original)
  assert.deepEqual(await readdir(dir),[file])
})

test('invalid GLB headers reach validation over HTTP and write nothing',async t=>{
  const {dir,save}=await fixture(t)
  for(const [offset,value] of [[0,0x12345678],[4,1],[8,0],[12,0xffffffff],[16,0x004e4942]]){
    const bytes=makeGlb()
    bytes.writeUInt32LE(value,offset)
    assert.throws(()=>validateGlb('broken.GLB',bytes),{status:400})
    const bad=await save('broken.GLB',bytes)
    assert.equal(bad.status,400,`header offset ${offset}`)
    assert.equal((await bad.json()).error,'Incomplete GLB export.')
    assert.deepEqual(await readdir(dir),[])
  }
  for(const bytes of [makeGlb().subarray(0,-1),new Uint8Array(12)]){
    assert.equal((await save('truncated.Glb',bytes)).status,400)
    assert.deepEqual(await readdir(dir),[])
  }
})

test('GLB HTTP exports preserve path, format and local-request restrictions',async t=>{
  const {dir,get,save}=await fixture(t)
  const bytes=makeGlb()
  for(const file of ['../escape.GLB','a/b.Glb','a\\b.GLB','C:\\escape.GLB','.hidden.GLB',
    'CON.GLB','nul.Glb','hero.GLB:stream','hero.GLB\0','hero.GLB ','hero.gltf']){
    assert.throws(()=>validateGlb(file,bytes),{status:400},file)
    assert.equal((await save(file,bytes)).status,400,file)
    assert.equal((await get(file,'&mesh=1')).status,400,file)
    assert.deepEqual(await readdir(dir),[])
  }
  // OBJ is readable via mesh=1, but is not a GLB export format.
  assert.equal((await save('hero.OBJ',bytes)).status,400)
  assert.equal((await save('hero.GLB',bytes,{'content-type':'application/json'})).status,400)
  assert.equal((await save('hero.GLB',bytes,{origin:'https://example.test'})).status,403)
  assert.equal((await save('hero.GLB',bytes,{'x-humanoit':''})).status,403)
  assert.equal((await get('missing.GLB','&mesh=1')).status,404)
  assert.deepEqual(await readdir(dir),[])
})
