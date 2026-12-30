import {fingers} from '../extremities/controls.js'
import {sourceHandDetail} from '../extremities/hand-detail.js'
import {applyHands,captureHands} from '../extremities/hand-presets.js'
import {handTones,toneFields,handPoses,fingerFields,setHandTone,setHandPose,parseHandStudioFile,handStudioSnapshot,handStudioSnapshotCurrent,handStudioPresetApplied} from '../extremities/hand-studio.js'
import {button,div,h,info,readFile,download,select} from './ui.js'
import './hand-studio-dialog.css'

// Edit the open character through the existing undoable editor path, not a
// generated hand in a second renderer. File operations use the shared v1 format.
export function openHandStudio(ctx){
  if(ctx.loading||ctx.pending)return
  const {dialog,main,close}=ctx.modal('Hand Studio',{cls:'hand-studio-dialog'})
  let side=ctx.side==='left'||ctx.side==='right'?ctx.side:'both',finger='index'
  const skin=div('stack'),pose=div('stack'),status=h('p','hint')
  status.setAttribute('role','status')
  function change(fn){
    if(!dialog.open||ctx.loading||ctx.pending)return
    ctx.edit(fn,'commit')
    refresh()
  }
  const active=()=>side==='both'?['left','right']:[side]
  const readTone=(s,key)=>ctx.s.look.handDetail?.[s]?.[key]??sourceHandDetail[s][key]
  const readPose=(s,key)=>ctx.s.digits[s]?.[key]??ctx.s.digits[key]??0
  function control(c,read,write){
    const input=h('input')
    input.type='range'
    Object.assign(input,{min:c.min,max:c.max,step:c.step??1})
    input.setAttribute('aria-label',c.label)
    const values=active().map(s=>read(s,c.id))
    input.value=values[0]
    const output=h('output','',values.every(v=>v===values[0])?values[0]+(c.unit??''):'Mixed')
    input.oninput=()=>{output.textContent=input.value+(c.unit??'')}
    input.onchange=()=>change(s=>write(s,{[c.id]:input.valueAsNumber}))
    return h('label','hand-studio-control',h('span','',c.label),input,output)
  }
  function refresh(){
    skin.replaceChildren(h('h3','','Skin tone'),div('chip-grid',handTones.map(t=>button(t.name,()=>change(s=>setHandTone(s,side,t.values)),'','chip'))),
      toneFields.map(c=>control(c,readTone,(s,v)=>setHandTone(s,side,v))))
    pose.replaceChildren(h('h3','','Finger pose'),div('chip-grid',handPoses.map(p=>button(p.label,()=>change(s=>setHandPose(s,side,p.values,{preset:true})),'','chip'))),
      select('Finger',fingers.map((id,i)=>[id,['Thumb','Index','Middle','Ring','Little'][i]]),finger,v=>{finger=v;refresh()}),
      fingerFields(finger).map(c=>control(c,readPose,(s,v)=>setHandPose(s,side,v))))
  }
  async function importPreset(){
    const snapshot=handStudioSnapshot(ctx.s,side)
    const current=()=>dialog.open&&!ctx.loading&&!ctx.pending&&handStudioSnapshotCurrent(snapshot,ctx.s,side)
    try{
      const file=await readFile('.json,application/json')
      if(!file||!dialog.open)return
      if(!current())throw Error('Hand selection or project changed. Choose the preset again.')
      if(file.size>65536)throw Error('Choose a hand preset under 64 KB.')
      const preset=parseHandStudioFile(await file.text())
      if(!current())throw Error('Hand selection or project changed. Choose the preset again.')
      change(s=>applyHands(s,preset,snapshot.side,{pose:true}))
      if(!handStudioPresetApplied(ctx.s,preset,snapshot.side))
        throw Error('The editor rejected the preset. Check the rig and active constraints.')
      status.textContent='Preset applied to the selected hands.'
    }catch(error){if(dialog.open)status.textContent=error.message}
  }
  main.append(info('Edit the character in this workspace. Changes use the editor undo history; saved preset files contain hand settings only.'),
    select('Edit side',[['both','Both hands'],['left','Left hand'],['right','Right hand']],side,v=>{side=v;refresh()}),
    button('Frame hands',()=>ctx.focus('hands'),'Focus','secondary'),skin,pose,
    div('split',button('Import preset',importPreset,'Upload','secondary'),
      button('Export preset',()=>download(JSON.stringify(captureHands(ctx.s,side),null,2),'hand-preset.json','application/json'),'Download','secondary')),
    status,div('modal-bottom',button('Done',close,'Check','primary')))
  refresh()
}
