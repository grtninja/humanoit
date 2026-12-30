import {digitControls,digitPresets,fingers} from './controls.js'
import {handFields,sourceHandDetail} from './hand-detail.js'
import {captureHands,sameHands,validateHands} from './hand-presets.js'

// Tone palette adapted from TimothyVang's Hand Studio, upstream PR #86.
// The editor's native character, joints and portable v1 hand identities own the result.
export const handTones=[
  ['Porcelain',69,-24,40],['Sand',33,-11,9],['Honey',12,12,-21],
  ['Natural',0,0,0],['Umber',-45,-7,-8],['Espresso',-93,-10,21]
].map(([name,lightness,saturation,cool])=>({name,values:{lightness,saturation,cool}}))
export const toneFields=handFields.filter(c=>['lightness','saturation','cool','roughness'].includes(c.id))
export const handPoses=Object.values(digitPresets).filter(p=>p.area==='Hands')
export const fingerFields=finger=>digitControls.filter(c=>c.area==='Hands'&&c.kind==='pose'&&fingers.includes(finger)&&c.id.startsWith(finger))
const poseFields=digitControls.filter(c=>c.area==='Hands'&&c.kind==='pose'&&!c.id.startsWith('wrist'))
const picked=side=>side==='both'?['left','right']:['left','right'].includes(side)?[side]:(()=>{throw Error('Choose a hand.')})()
function bound(value,c){
  if(!Number.isFinite(value))throw Error('Invalid hand value.')
  return Math.max(c.min,Math.min(c.max,value))
}
export function setHandTone(state,side,values){
  const fields=Object.entries(values).map(([id,value])=>{
    const c=toneFields.find(x=>x.id===id)
    if(!c)throw Error('Unknown tone control.')
    return [id,bound(value,c)]
  })
  for(const key of picked(side)){
    state.look.handDetail??={}
    state.look.handDetail[key]={...sourceHandDetail[key],...state.look.handDetail[key],...Object.fromEntries(fields)}
  }
  state.look.shade='studio'
}
export function setHandPose(state,side,values,{preset=false}={}){
  const selected=Object.entries(values).map(([id,value])=>{
    const c=poseFields.find(x=>x.id===id)
    if(!c)throw Error('Unknown finger control.')
    return [id,bound(value,c)]
  })
  for(const key of picked(side)){
    const local=state.digits[key]??={}
    if(preset)for(const c of poseFields)local[c.id]=0
    Object.assign(local,Object.fromEntries(selected))
  }
}
export function parseHandStudioFile(text){
  if(new TextEncoder().encode(text).length>65536)throw Error('Choose a hand preset under 64 KB.')
  return validateHands(JSON.parse(text))
}

// Snapshot the selected hand data, not just the mutably edited project object.
export function handStudioSnapshot(state,side){
  return {state,side,identity:JSON.stringify(captureHands(state,side))}
}
export function handStudioSnapshotCurrent(snapshot,state,side){
  return snapshot.state===state&&snapshot.side===side&&snapshot.identity===JSON.stringify(captureHands(state,side))
}
export function handStudioPresetApplied(state,preset,side){
  return sameHands(state,preset,side,{pose:true})
}
