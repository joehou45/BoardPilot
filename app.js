const $=id=>document.getElementById(id)
let db,rows=[],photo='',epoch=0
const norm=s=>s.trim().toUpperCase()
const key=r=>JSON.stringify([r.kind,norm(r.model),norm(r.slot)])
const error=()=> $('status').textContent='本機讀寫失敗，請檢查空間與瀏覽器權限。'
const openDB=indexedDB.open('boardpilot-v1',1)
openDB.onupgradeneeded=()=>openDB.result.createObjectStore('stock',{autoIncrement:true})
openDB.onerror=error
openDB.onsuccess=()=>{db=openDB.result;refresh()}
function refresh(){
 const req=db.transaction('stock').objectStore('stock').getAll()
 req.onerror=error
 req.onsuccess=()=>{rows=req.result;render()}
}
function write(items,replace=false){
 if(!db)return error()
 $('save').disabled=true
 const tx=db.transaction('stock','readwrite'), table=tx.objectStore('stock')
 if(replace)table.clear()
 for(const item of items)table.add(item)
 tx.onabort=()=>{$('save').disabled=false;error()}
 tx.oncomplete=()=>{reset();$('query').value='';refresh()}
}
function render(){
 const groups=new Map()
 for(const r of rows){
  const g=groups.get(key(r))||{...r,qty:0,specs:new Set()}
  g.qty+=r.qty
  g.photo=r.photo||g.photo
  if(r.spec)g.specs.add(r.spec)
  groups.set(key(r),g)
 }
 $('total').textContent=rows.reduce((n,r)=>n+r.qty,0)+' 件 · '+groups.size+' 筆庫存'
 const list=$('list')
 list.replaceChildren()
 for(const g of [...groups.values()].reverse()){
  const desc=[g.kind,g.slot,...g.specs].join(' · ')
  if(!norm(g.model+' '+desc).includes(norm($('query').value)))continue
  const el=document.createElement('article')
  function add(tag,value){const child=document.createElement(tag);child.textContent=value;el.append(child);return child}
  if(g.photo)add('img','').src=g.photo
  add('strong','× '+g.qty);add('b',g.model);add('p',desc)
  list.append(el)
 }
 if(!list.children.length)list.textContent=rows.length?'查無相符庫存':'尚無庫存，拍攝第一件零件開始盤點。'
}
$('query').oninput=render
function reset(show=false){
 epoch++;photo=''
 $('entry').reset();$('entry').hidden=!show
 $('preview').hidden=true;$('preview').removeAttribute('src')
 $('choices').replaceChildren();$('hint').textContent=$('status').textContent=''
 $('save').disabled=false
 if(show)$('entry').scrollIntoView()
}
$('cancel').onclick=()=>reset()
$('manual').onclick=()=>reset(true)
$('shoot').onclick=()=>$('camera').click()
$('choose').onclick=()=>$('album').click()
$('camera').onchange=$('album').onchange=async e=>{
 const file=e.target.files[0]
 if(!file)return
 e.target.value=''
 reset(true)
 const id=epoch,url=URL.createObjectURL(file),img=new Image()
 let worker
 $('save').disabled=true
 try{
  img.src=url;await img.decode()
  if(id!==epoch)return
  function scale(max){
   const c=document.createElement('canvas'),s=Math.min(1,max/Math.max(img.width,img.height))
   c.width=Math.max(1,img.width*s);c.height=Math.max(1,img.height*s)
   c.getContext('2d').drawImage(img,0,0,c.width,c.height)
   return c
  }
  photo=scale(640).toDataURL('image/jpeg',.8)
  $('preview').src=photo;$('preview').hidden=false;$('save').disabled=false
  $('hint').textContent='正在本機讀取英文刻字，可直接手填…'
  const path=new URL('ocr/',location.href).href
  worker=await Tesseract.createWorker('eng',1,{workerPath:path+'worker.min.js',corePath:path+'tesseract-core-lstm.wasm.js',langPath:path.slice(0,-1),workerBlobURL:false})
  if(id!==epoch)return
  await worker.setParameters({tessedit_pageseg_mode:'11'})
  const {data}=await worker.recognize(scale(1800))
  if(id!==epoch)return
  const codes=[...new Set(data.text.toUpperCase().match(/[A-Z0-9][A-Z0-9._-]{2,39}/g)||[])].filter(x=>/\d/.test(x)&&/[A-Z]/.test(x)).slice(0,6)
  $('hint').textContent=codes.length?'OCR 刻字候選，點選後請核對型號':'未讀到型號，請手填或重拍。'
  for(const code of codes){
   const b=document.createElement('button')
   b.type='button';b.textContent=code;b.onclick=()=>$('model').value=code
   $('choices').append(b)
  }
 }catch{
  if(id===epoch){$('save').disabled=false;$('hint').textContent=photo?'OCR 無法使用，請手填。':'照片無法讀取，請重選或手動入庫。'}
 }finally{URL.revokeObjectURL(url);worker?.terminate()}
}
$('entry').onsubmit=e=>{
 e.preventDefault()
 const r={photo,qty:Number($('qty').value),created:new Date().toISOString()}
 for(const field of ['kind','model','slot','spec'])r[field]=$(field).value.trim()
 if(photo&&rows.some(x=>x.photo===photo)&&!confirm('照片已登錄。確定是另一批實體嗎？'))return
 const n=rows.filter(x=>key(x)===key(r)).reduce((a,x)=>a+x.qty,0)
 if(n&&!confirm(r.model+' · '+r.slot+' 已有 '+n+' 件，累加至 '+(n+r.qty)+' 件？'))return
 write([r])
}
$('backup').onclick=()=>{
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify({boardpilot:1,rows})],{type:'application/json'}))
 a.download='BoardPilot-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
$('restore').onclick=()=>$('json').click()
$('json').onchange=async e=>{
 const file=e.target.files[0];if(!file)return
 e.target.value=''
 try{
  const data=JSON.parse(await file.text())
  if(data.boardpilot!==1||!Array.isArray(data.rows))throw Error()
  const items=data.rows.map(({kind,model,slot,spec,photo,qty,created})=>{
   if(!['板子','晶片','模組','其他'].includes(kind)||![model,slot,spec,photo,created].every(v=>typeof v==='string')||!model.trim()||!slot.trim()||!Number.isInteger(qty)||qty<1||qty>999999||(photo&&!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(photo)))throw Error()
   return {kind,model,slot,spec,photo,qty,created}
  })
  if(confirm('以 '+items.length+' 筆入庫紀錄覆蓋全部本機庫存與照片？'))write(items,true)
 }catch{$('status').textContent='備份格式錯誤，未還原。'}
}
