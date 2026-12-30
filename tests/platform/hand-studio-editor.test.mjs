import assert from 'node:assert/strict'
import test from 'node:test'
import {captureHands,applyHands} from '../../src/extremities/hand-presets.js'
import {handTones,handPoses,fingerFields,setHandTone,setHandPose,parseHandStudioFile,handStudioSnapshot,handStudioSnapshotCurrent,handStudioPresetApplied} from '../../src/extremities/hand-studio.js'

const fresh=()=>({digits:{left:{wristFlex:12,indexMcp:5},right:{indexMcp:9},fingerSpread:8},look:{shade:'flat',handDetail:{right:{lightness:10}}},body:{height:170}})
test('tone works on actual project sides, preserving the other hand and body',()=>{
  const s=fresh(),right=structuredClone(s.look.handDetail.right)
  setHandTone(s,'left',handTones[0].values)
  assert.equal(s.look.handDetail.left.lightness,69)
  assert.deepEqual(s.look.handDetail.right,right)
  assert.equal(s.look.shade,'studio')
  assert.deepEqual(s.body,{height:170})
})
test('native finger controls and gestures preserve wrist and opposite hand',()=>{
  const s=fresh()
  assert.ok(fingerFields('index').some(c=>c.id==='indexMcp'))
  setHandPose(s,'left',{indexMcp:500})
  assert.equal(s.digits.left.indexMcp,52)
  assert.equal(s.digits.right.indexMcp,9)
  setHandPose(s,'left',handPoses.find(p=>p.label==='Fist').values,{preset:true})
  assert.equal(s.digits.left.wristFlex,12)
  assert.equal(s.digits.left.grip,100)
  assert.equal(s.digits.right.indexMcp,9)
})
test('portable hand identity round trip, no non-hand payload or oversized file',()=>{
  const s=fresh()
  setHandTone(s,'both',handTones[2].values)
  setHandPose(s,'both',{indexMcp:17})
  const file=JSON.stringify(captureHands(s))
  const preset=parseHandStudioFile(file)
  const target=fresh()
  applyHands(target,preset,'both',{pose:true})
  assert.deepEqual(captureHands(target),preset)
  assert.throws(()=>parseHandStudioFile(' '.repeat(65537)))
  assert.throws(()=>parseHandStudioFile(JSON.stringify({...preset,body:{height:200}})))
  assert.throws(()=>setHandPose(s,'both',{wristFlex:20}))
  assert.throws(()=>setHandTone(s,'both',{lightness:NaN}))
})

test('file import refuses in-place concurrent hand edit, side change and project switch',()=>{
  const s=fresh(),snapshot=handStudioSnapshot(s,'left')
  assert.equal(handStudioSnapshotCurrent(snapshot,s,'left'),true)
  assert.equal(handStudioSnapshotCurrent(snapshot,s,'right'),false)
  assert.equal(handStudioSnapshotCurrent(snapshot,structuredClone(s),'left'),false)
  setHandTone(s,'right',{lightness:21})
  assert.equal(handStudioSnapshotCurrent(snapshot,s,'left'),true)
  setHandPose(s,'left',{indexMcp:20})
  assert.equal(handStudioSnapshotCurrent(snapshot,s,'left'),false)
})
test('import reports success only if the selected hand actually matches the requested identity',()=>{
  const target=fresh(),donor=fresh()
  setHandPose(donor,'left',{indexMcp:25})
  const preset=captureHands(donor,'left')
  assert.equal(handStudioPresetApplied(target,preset,'left'),false)
  applyHands(target,preset,'left',{pose:true})
  assert.equal(handStudioPresetApplied(target,preset,'left'),true)
  assert.equal(handStudioPresetApplied(target,preset,'right'),false)
})