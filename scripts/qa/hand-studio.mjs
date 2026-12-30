import {chromium} from 'playwright-core'
import {localEditor} from '../start-editor.mjs'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const server=await localEditor()
server.listen(0,'127.0.0.1'); await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
let browser
try{
  browser=await chromium.launch({channel:'msedge'})
  const context=await browser.newContext({viewport:{width:1440,height:980},serviceWorkers:'block',acceptDownloads:true})
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
  const page=await context.newPage();page.setDefaultTimeout(90000)
  const errors=[]
  page.on('pageerror',error=>{errors.push(error.message);console.log('PAGE_ERROR',error.message)})
  await page.goto(origin+'/',{waitUntil:'domcontentloaded'})
  await page.getByText('New Project',{exact:true}).first().click({timeout:60000})
  await page.waitForFunction(()=>document.documentElement.dataset.ready==='true',null,{timeout:60000})
  console.log('EDITOR_READY')
  await page.getByText('Hands',{exact:true}).first().click()
  await page.getByRole('button',{name:'Open Hand Studio'}).evaluate(el=>el.click())
  const dialog=page.getByRole('dialog',{name:'Hand Studio'})
  await dialog.waitFor()
  await dialog.getByRole('combobox',{name:'Edit side'}).selectOption('left')
  await dialog.getByRole('button',{name:'Porcelain',exact:true}).click()
  await dialog.getByRole('button',{name:'Fist',exact:true}).click()
  await dialog.getByRole('button',{name:'Frame hands'}).click()
  const getPreset=async()=>{
    const pending=page.waitForEvent('download')
    await dialog.getByRole('button',{name:'Export preset'}).click()
    return JSON.parse(await readFile(await (await pending).path(),'utf8'))
  }
  const preset=await getPreset()
  assert.equal(preset.version,1)
  assert.equal(preset.left.detail.lightness,69)
  assert.equal(preset.left.digits.grip,100)
  await dialog.getByRole('combobox',{name:'Edit side'}).selectOption('both')
  const pair=await getPreset()
  assert.equal(pair.left.detail.lightness,69)
  assert.notEqual(pair.right.detail?.lightness,69)
  assert.notEqual(pair.right.digits.grip,100)
  await dialog.getByRole('combobox',{name:'Edit side'}).selectOption('right')
  const pending=page.waitForEvent('filechooser')
  await dialog.getByRole('button',{name:'Import preset'}).click()
  await (await pending).setFiles({name:'hand-preset.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(preset))})
  await dialog.getByText('Preset applied to the selected hands.').waitFor()
  await dialog.getByRole('button',{name:'Done'}).click()
  await dialog.waitFor({state:'hidden'})
  await page.getByRole('button',{name:'Open Hand Studio'}).evaluate(el=>el.click())
  await dialog.waitFor()
  await dialog.getByRole('combobox',{name:'Edit side'}).selectOption('both')
  const final=await getPreset()
  assert.equal(final.right.detail.lightness,69)
  assert.equal(final.right.digits.grip,100)
  assert.deepEqual(errors,[])
  console.log('PASS real web editor: open, side isolation, tone, pose, frame, portable export/import, close and reopen')
  await dialog.getByRole('button',{name:'Done'}).click()
} finally {await browser?.close();await new Promise(resolve=>server.close(resolve))}