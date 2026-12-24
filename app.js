const {createApp,ref,computed,watch,nextTick}=Vue
const {ElMessage,ElMessageBox}=ElementPlus
const local=(d=new Date())=>new Date(d.getTime()+28800000).toISOString().slice(0,16)
const today=()=>local().slice(0,10)
const shift=(d,i)=>new Date(Date.parse(d)+86400000*i).toISOString().slice(0,10)
const split=x=>x.split(/[,，]\s*/)
const fmt=t=>t.slice(11,16)
const roleNames={super:'总审核',leader:'组内负责人',member:'普通账号'}
const cfgLabels={step:'时段粒度（5 / 10 / 15 / 30 / 60 分钟）',alert:'提前提醒（分钟）',checkin:'提前签到（分钟，0 为到点才能签到）',types:'用途选项',off:'节假日',days:'调休工作日',states:'会议室状态（只有可用允许预约）'}
const roomLabels={id:'编号',name:'名称',kind:'类型',capacity:'容纳人数',location:'位置',equipment:'设备',tags:'用途标签'}
const bookLabels={count:'参会人数',person:'使用责任人',phone:'联系方式',purpose:'用途说明',equipment:'所需设备（选填）'}
const detailLabels={id:'编号',title:'主题',mode:'预约类型',status:'状态',room:'会议室',start:'开始',end:'结束',type:'用途类型',...bookLabels,applicant:'申请人',team:'组别',no:'工号 / 学号',reviewer:'审批人',arrival:'签到时间',departure:'离场时间',checkinMode:'签到方式',note:'备注',created:'提交时间'}
const statuses=['待审核','已通过','已驳回','已取消','已使用','已过期','固定排期']
const taskStates=['待开始','进行中','已完成']
const activeStates=['待审核','已通过','固定排期','已使用']
const modes=['常规预约','长期占用','临时借用','固定排期']
async function api(path,data,silent=false){
 const r=await fetch('/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
 const json=await r.json().catch(()=>({}))
 if(!r.ok){if(!silent)ElMessage.error(json.message||'操作失败，请刷新后重试');throw Error(json.message)}
 return json
}
createApp({setup(){
 const scene=ref('608'),reveal=ref(false),signing=ref(false),auth=ref({id:'',password:''}),registering=ref(false),reg=ref({group:'综合组',book:false})
 const initNeeded=ref(false),initBusy=ref(false),initForm=ref({group:'综合组'})
 const me=ref(null),rooms=ref([]),config=ref({}),bookings=ref([]),users=ref([]),transfers=ref([]),notices=ref([]),logs=ref([]),tasks=ref([]),settings=ref({}),profileForm=ref({}),superTarget=ref(''),version=ref(0),syncAt=ref('')
 const taskForm=ref({title:'',detail:'',assignee:'',status:'待开始',progress:0,due:''})
 const superRole=computed(()=>me.value?.role==='super')
 const leaderRole=computed(()=>me.value?.role==='leader')
 const canManage=computed(()=>superRole.value||leaderRole.value)
 const canBook=computed(()=>canManage.value||!!me.value?.book)
 const groups=computed(()=>['综合组','数字人组','信息化组','无人机组','测试组','人力行政组'])
 const page=ref('会议室总览')
 const tabs=computed(()=>{
  if(superRole.value)return ['会议室总览','预约台账','待我审批','通知提醒','统计分析','资源管理','账号与权限','基础配置','操作日志']
  if(leaderRole.value)return ['会议室总览','预约台账','待我审批','统计分析','组员管理','组内协作','个人资料']
  if(me.value?.book)return ['会议室总览','预约情况','我的预约','个人资料']
  return ['会议室总览','预约情况','个人资料']
 })
 const nowMs=ref(Date.now()),clock=computed(()=>local(new Date(nowMs.value)))
 const room=ref(''),week=ref(false),day=ref(today()),search=ref(''),filter=ref({})
 const selected=computed(()=>rooms.value.filter(r=>!room.value||room.value===r.id))
 const dates=computed(()=>week.value?Array.from({length:7},(_,i)=>shift(day.value,i-(new Date(day.value).getDay()+6)%7)):[day.value])
 const holiday=d=>split(config.value.days).includes(d)?'工作日':split(config.value.off).includes(d)?'节假日':[0,6].includes(new Date(d).getDay())?'周末':'工作日'
 const types=computed(()=>split(config.value.types||''))
 const daySpan=d=>{const s=Date.parse(d+'T00:00');return [s,s+86400000]}
 const overlaps=(b,d)=>{const [a,z]=daySpan(d);return Date.parse(b.start)<z&&Date.parse(b.end)>a}
 const slots=(d,r)=>bookings.value.filter(b=>b.room===r&&overlaps(b,d)&&activeStates.includes(b.status)).sort((a,b)=>a.start.localeCompare(b.start))
 const laneStyle=(b,d)=>{const [a,z]=daySpan(d);const s=Math.max(Date.parse(b.start),a),e=Math.min(Date.parse(b.end),z);return {left:(s-a)/60000/14.4+'%',width:Math.max(0,(e-s)/60000/14.4)+'%'}}
 const inUse=b=>['已通过','固定排期'].includes(b.status)&&b.start<=clock.value&&clock.value<b.end
 const roomName=id=>rooms.value.find(r=>r.id===id)?.name||id
 const userName=id=>users.value.find(u=>u.id===id)?.name||(me.value?.id===id?me.value.name:id)
 const pending=computed(()=>bookings.value.filter(b=>b.id&&b.canApprove))
 const unread=computed(()=>notices.value.filter(n=>n.read!=='true'))
 const groupUsers=computed(()=>users.value.filter(u=>u.group===me.value?.group))
 const groupTransfers=computed(()=>transfers.value.filter(t=>t.group===me.value?.group))
 const pendingTransfers=computed(()=>transfers.value.filter(t=>t.status==='待审核'))
 const transferCandidates=computed(()=>users.value.filter(u=>u.role!=='super'&&u.id!==me.value?.id))
 const alerts=computed(()=>{
  const out=[]
  if(superRole.value&&unread.value.length)out.push('有 '+unread.value.length+' 条未读提醒，请到「通知提醒」查看')
  for(const b of bookings.value){
   if(!b.id||!['已通过','待审核'].includes(b.status))continue
   if(!(superRole.value||b.owner===me.value?.id||(leaderRole.value&&b.team===me.value?.group)))continue
   const r=rooms.value.find(r=>r.id===b.room)
   if(r&&r.state!=='可用')out.push(r.name+' '+r.state+'，请协调「'+b.title+'」的使用安排')
   const mins=(Date.parse(b.start)-Date.parse(clock.value))/60000
   if(b.status==='已通过'&&mins>=0&&mins<=+config.value.alert)out.push(b.title+' 将于 '+fmt(b.start)+' 在 '+r?.name+' 开始')
  }
  return out.slice(0,5)
 })
 const rows=computed(()=>{
  if(page.value==='待我审批')return pending.value.slice().sort((a,b)=>a.start.localeCompare(b.start))
  const f=filter.value
  return bookings.value.filter(b=>b.id&&(!f.room||b.room===f.room)&&(!f.from||b.start>=f.from)&&(!f.to||b.start.slice(0,10)<=f.to)&&(!f.status||f.status===b.status)&&(!f.mode||(b.mode||'常规预约')===f.mode)&&(!f.name||(b.applicant||'').includes(f.name))&&(!f.type||b.type===f.type)&&(page.value!=='我的预约'||b.owner===me.value?.id)).sort((a,b)=>b.start.localeCompare(a.start))
 })
 let chart
 function draw(){
  const el=document.getElementById('chart')
  if(!el){chart?.dispose();chart=null;return}
  chart=chart||echarts.init(el)
  const data=selectedStats()
  chart.setOption({color:['#20594c','#bb8850'],tooltip:{trigger:'axis'},legend:{},xAxis:{type:'category',data:data.map(x=>x.name)},yAxis:[{type:'value',minInterval:1},{type:'value'}],series:[{name:'预约次数',type:'bar',barMaxWidth:42,data:data.map(x=>x.count)},{name:'使用小时',type:'bar',yAxisIndex:1,barMaxWidth:42,data:data.map(x=>x.hours)}]})
 }
 function selectedStats(){
  return rooms.value.filter(r=>!filter.value.room||r.id===filter.value.room).map(r=>{
   const list=rows.value.filter(b=>b.room===r.id&&['已通过','已使用'].includes(b.status))
   return {name:r.name,count:list.length,hours:+list.reduce((h,b)=>h+(b.arrival?(Date.parse(b.departure||(b.end<clock.value?b.end:b.arrival))-Date.parse(b.arrival))/3600000:0),0).toFixed(2)}
  })
 }
 watch([rows,page],()=>nextTick(draw));window.addEventListener('resize',()=>chart?.resize())
 const form=ref({}),open=ref(false),action=ref(''),busy=ref(false),existing=ref(false),detail=ref(null),imageData=ref('')
 const signOpen=ref(false),signTarget=ref(null),signPhoto=ref(''),signNote=ref(''),camReady=ref(false),camError=ref(''),videoEl=ref(null)
 let camStream=null
 const chosen=computed(()=>rooms.value.find(r=>r.id===form.value.room))
 const displayRoom=r=>r.name.replace(/([^\d\s])(\d+)$/,'$1 $2')
 const minutes=s=>Number(s.slice(11,13))*60+Number(s.slice(14,16))
 const at=(d,m)=>d+'T'+String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')
 const dialogTitle=computed(()=>action.value==='会议室'?(existing.value?'编辑会议室':'新增会议室'):action.value==='变更'?'变更预约':form.value.mode==='长期占用'?'长期占用申请':form.value.mode==='临时借用'?'临时借用':'预约会议室')
 const modeOptions=computed(()=>{
  const list=[{v:'常规预约',t:'常规预约（需审核）'},{v:'长期占用',t:'长期占用（需审批单）'}]
  if(canManage.value)list.push({v:'临时借用',t:'临时借用（10–30 分钟免审）'})
  if(superRole.value)list.push({v:'固定排期',t:'固定排期（管理排期）'})
  return list
 })
 const timing=computed(()=>{
  const mode=form.value.mode
  if(mode==='临时借用')return '临时借用时长 10–30 分钟，免审核，提交后立即生效并提醒总审核人员。'
  if(mode==='长期占用')return '长期占用至少提前 '+config.value.leadMinutes+' 分钟，须上传图片审批单，提交后由组内负责人初审、总审核终审，可跨天选择时段。'
  if(mode==='固定排期')return '固定排期由总审核直接维护并生效。'
  return '常规预约至少提前 '+config.value.leadMinutes+' 分钟，起止时间可精确到任意分钟，提交后由组内负责人初审、总审核终审。'+(form.value.id?'变更后须重新审核。':'')
 })
 const checks=computed(()=>{
  const f=form.value
  if(!open.value||action.value==='会议室'||!f.start||!f.end)return ''
  const a=Date.parse(f.start),z=Date.parse(f.end)
  if(!(z>a))return '结束时间须晚于开始时间'
  if(f.mode==='临时借用'){
   const mins=(z-a)/60000
   if(mins<10||mins>30)return '临时借用时长须为 10–30 分钟'
   if(a<Date.now())return '临时借用不可选择已过去的时间'
  }else{
   if(f.mode!=='固定排期'&&f.start<earliestSlot.value)return '请至少提前 '+config.value.leadMinutes+' 分钟预约'
   if(!['固定排期','长期占用'].includes(f.mode)&&f.start.slice(0,10)!==f.end.slice(0,10))return '请选择同一天内的有效起止时间'
   if(!['固定排期','临时借用'].includes(f.mode)&&f.count&&+f.count>+chosen.value?.capacity)return '参会人数超过该会议室容量'
  }
  if(f.mode==='长期占用'&&!imageData.value&&f.approval!=='有')return '请上传审批单图片'
  const hit=bookings.value.find(x=>x.id!==f.id&&!['已取消','已驳回','已过期'].includes(x.status)&&x.room===f.room&&Date.parse(x.start)<z&&Date.parse(x.end)>a)
  return hit?fmt(hit.start)+' – '+fmt(hit.end)+' 已由'+hit.team+'占用，请调整时间':''
 })
 function canEdit(b){
  const own=b.owner===me.value?.id
  const group=leaderRole.value&&b.team===me.value?.group
  return (superRole.value||own||group)&&['固定排期','待审核','已通过'].includes(b.status)
 }
 function canSign(b){
  const early=(+config.value.checkin||0)*60000
  const from=local(new Date(Date.parse(b.start+':00+08:00')-early))
  const inWindow=b.status==='已通过'&&from<=clock.value&&clock.value<b.end
  const role=superRole.value||b.owner===me.value?.id||(leaderRole.value&&b.team===me.value?.group)
  return inWindow&&role
 }
 let loading=false,pendingRefresh=false,realtimeKey='',pollTimer=null,queued=null
 async function refresh(silent=false){
  if(loading){pendingRefresh=true;return}
  loading=true
  try{
   const x=await api('state',null,silent)
   me.value=x.me;rooms.value=x.rooms;config.value=x.config;bookings.value=x.bookings
   users.value=x.users||[];transfers.value=x.transfers||[];notices.value=x.notices||[];logs.value=x.logs||[];tasks.value=x.tasks||[]
   version.value=x.version||0;syncAt.value=new Date().toTimeString().slice(0,8)
   ensureRealtime()
  }catch(e){if(e.message==='请先登录'){me.value=null;closeRealtime()}}
  finally{loading=false;if(pendingRefresh){pendingRefresh=false;refresh(true)}}
 }
 function closeRealtime(){
  if(pollTimer){clearInterval(pollTimer);pollTimer=null}
  if(queued){clearTimeout(queued);queued=null}
  realtimeKey=''
 }
 function scheduleRefresh(){
  if(queued)return
  queued=setTimeout(()=>{queued=null;refresh(true)},50)
 }
 function setupRealtime(){
  closeRealtime()
  if(!me.value)return
  realtimeKey=me.value.id+':'+me.value.role
  const every=canManage.value?300:5000
  pollTimer=setInterval(async()=>{
   if(!me.value)return
   try{const v=await api('version',null,true);if(v.version!==version.value)scheduleRefresh()}catch(e){}
  },every)
 }
 function ensureRealtime(){
  if(!me.value){closeRealtime();return}
  const key=me.value.id+':'+me.value.role
  if(key!==realtimeKey)setupRealtime()
 }
 window.addEventListener('online',()=>{if(me.value)scheduleRefresh()})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&me.value)scheduleRefresh()})
 function go(v){page.value=v;filter.value={};search.value='';settings.value={...config.value}
  if(v==='个人资料')profileForm.value={name:me.value.name,group:me.value.group,phone:me.value.phone,password:''}
 }
 function resetLogin(){
  auth.value={id:'',password:''}
  reveal.value=false
 }
 watch([registering,initNeeded],resetLogin)
 async function login(){
  if(signing.value||!auth.value.id||!auth.value.password)return
  signing.value=true
  try{
   await api('login',auth.value)
   resetLogin()
   await refresh()
   page.value='会议室总览'
  }catch{}finally{signing.value=false}
 }
 async function logout(){closeRealtime();await api('logout',{});location.reload()}
 async function doRegister(){
  if(signing.value)return
  if(reg.value.password!==reg.value.confirm)return ElMessage.error('两次输入的密码不一致')
  signing.value=true
  try{
   const x=await api('register',reg.value)
   ElMessage.success(x.message||'注册成功')
   reg.value={group:'综合组',book:false}
   registering.value=false
  }catch{}finally{signing.value=false}
 }
 async function doInit(){
  if(initBusy.value)return
  if(initForm.value.password!==initForm.value.confirm)return ElMessage.error('两次输入的密码不一致')
  initBusy.value=true
  try{
   const x=await api('init',initForm.value)
   ElMessage.success(x.message||'初始化完成')
   initForm.value={group:'综合组'}
   initNeeded.value=false
  }catch{}finally{initBusy.value=false}
 }
 async function saveProfile(){
  try{await api('profile',profileForm.value);ElMessage.success('资料已保存');await refresh()}catch{}
 }
 function resource(r){existing.value=!!r;form.value=r?{...r}:{state:'可用'};action.value='会议室';open.value=true}
 function nextBookingStart(now,stepMinutes=config.value.step){
  const step=stepMinutes*60000
  return Math.ceil((now+config.value.leadMinutes*60000)/step)*step
 }
 const earliestSlot=computed(()=>local(new Date(nextBookingStart(nowMs.value,1))))
 const track=ref(null)
 function selectHour(r,h){
  const step=+config.value.step
  const earliest=local(new Date(nextBookingStart(Date.now())))
  const list=slots(day.value,r.id)
  for(let m=h*60;m<(h+1)*60;m+=step){
   const start=at(day.value,m)
   if(start<earliest||list.some(b=>b.start<=start&&b.end>start))continue
   const until=Math.min(m+60,1440-step,...list.filter(b=>b.start>start).map(b=>minutes(b.start)))
   if(until<=m)continue
   edit(null,r.id);form.value.start=start;form.value.end=at(day.value,until);return
  }
  ElMessage.info('该小时内没有可预约的时段，请选择其他时间')
 }
 watch([track,day],([el,date])=>{
  if(!el)return
  nextTick(()=>{
   const start=date===today()?Math.max(0,Math.floor(minutes(clock.value)/60)-1):8
   el.scrollLeft=(el.scrollWidth-el.querySelector('th').offsetWidth)/24*start
  })
 })
 function edit(b,id,d=day.value){
  action.value=b?'变更':'申请'
  imageData.value=''
  if(b){form.value={...b,reason:''};open.value=true;return}
  let start=Math.max(nextBookingStart(Date.now()),Date.parse(d+'T09:00:00+08:00'))
  if(local(new Date(start)).slice(0,10)!==local(new Date(start+3600000)).slice(0,10))start=Date.parse(shift(local(new Date(start)).slice(0,10),1)+'T09:00:00+08:00')
  form.value={room:id||room.value||rooms.value.find(r=>r.state==='可用')?.id,start:local(new Date(start)),end:local(new Date(start+3600000)),mode:'常规预约',type:types.value[0],count:1,person:me.value.name,phone:me.value.phone}
  open.value=true
 }
 function setTemp(m){
  if(!form.value.start)return
  const end=new Date(Date.parse(form.value.start)+m*60000)
  form.value.end=local(end)
 }
 function pickImage(e){
  const file=e.target.files&&e.target.files[0]
  e.target.value=''
  if(!file)return
  if(!file.type.startsWith('image/'))return ElMessage.error('请选择图片文件')
  const reader=new FileReader()
  reader.onload=()=>{
   const img=new Image()
   img.onload=()=>{
    const max=1400,scale=Math.min(1,max/Math.max(img.width,img.height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale))
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
    imageData.value=canvas.toDataURL('image/jpeg',.72)
    ElMessage.success('审批单已就绪')
   }
   img.src=reader.result
  }
  reader.readAsDataURL(file)
 }
 async function submit(){
  if(busy.value||checks.value)return
  busy.value=true
  try{
   const a=action.value==='变更'?'变更':form.value.mode==='常规预约'?'申请':form.value.mode
   await api('change',{...form.value,action:a,approvalImage:imageData.value})
   open.value=false;ElMessage.success(a==='变更'?'变更已提交':form.value.mode+'已提交')
   if(form.value.start){day.value=form.value.start.slice(0,10);room.value=form.value.room}
   await refresh();settings.value={...config.value}
  }catch{}finally{busy.value=false}
 }
 async function save(a,f){
  if(busy.value)return
  busy.value=true
  try{
   await api('change',{...f,action:a});open.value=false;ElMessage.success(a+'成功')
   if(f.start){day.value=f.start.slice(0,10);room.value=f.room}
   await refresh();settings.value={...config.value}
  }catch{}finally{busy.value=false}
 }
 async function act(a,b){
  try{
   const {value}=await ElMessageBox.prompt('请填写操作原因或备注',a+' · '+b.title,{inputValue:['签到','离场','通过'].includes(a)?a:'',inputPattern:/\S/,inputErrorMessage:'请输入原因',confirmButtonText:'确认',cancelButtonText:'返回'})
   await save(a,{id:b.id,reason:value})
  }catch{}
 }
 async function checkin(b){
  if(busy.value)return
  try{
   await ElMessageBox.confirm('确认为「'+b.title+'」按钮签到？签到时间记录为当前时间。','按钮签到',{confirmButtonText:'确认签到',cancelButtonText:'返回'})
  }catch{return}
  busy.value=true
  try{
   await api('change',{id:b.id,action:'签到',reason:'按钮签到'})
   ElMessage.success('签到成功');await refresh()
  }catch{}finally{busy.value=false}
 }
 function stopCam(){
  const v=videoEl.value
  if(camStream){camStream.getTracks().forEach(t=>t.stop());camStream=null}
  if(v){v.pause();v.srcObject=null}
  camReady.value=false
 }
 async function startCam(){
  stopCam();camError.value=''
  for(let i=0;i<2;i++){
   try{
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw Error('unsupported')
    camStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}},audio:false})
    const v=videoEl.value
    if(!v){stopCam();return}
    v.srcObject=camStream
    await v.play()
    camReady.value=true
    return
   }catch{
    stopCam()
    if(i===0){await new Promise(r=>setTimeout(r,400));continue}
    camError.value='无法调用摄像头，可点击「选择照片」上传现场照片'
   }
  }
 }
 async function openCheckin(b){
  signTarget.value=b;signPhoto.value='';signNote.value='';camError.value=''
  signOpen.value=true
  await nextTick()
  await startCam()
 }
 function shoot(){
  const v=videoEl.value
  if(!v||!v.videoWidth)return ElMessage.error('画面尚未就绪，请稍候再拍')
  const scale=Math.min(1,900/Math.max(v.videoWidth,v.videoHeight))
  const c=document.createElement('canvas')
  c.width=Math.max(1,Math.round(v.videoWidth*scale));c.height=Math.max(1,Math.round(v.videoHeight*scale))
  c.getContext('2d').drawImage(v,0,0,c.width,c.height)
  signPhoto.value=c.toDataURL('image/jpeg',.72)
  stopCam()
 }
 function retake(){signPhoto.value='';nextTick(startCam)}
 function pickSignPhoto(e){
  const file=e.target.files&&e.target.files[0]
  e.target.value=''
  if(!file)return
  if(!file.type.startsWith('image/'))return ElMessage.error('请选择图片文件')
  const reader=new FileReader()
  reader.onload=()=>{
   const img=new Image()
   img.onload=()=>{
    const scale=Math.min(1,900/Math.max(img.width,img.height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale))
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
    signPhoto.value=canvas.toDataURL('image/jpeg',.72)
    stopCam();ElMessage.success('现场照片已就绪')
   }
   img.src=reader.result
  }
  reader.readAsDataURL(file)
 }
 async function submitCheckin(){
  if(busy.value)return
  if(!signPhoto.value)return ElMessage.error('请先拍摄或选择现场照片')
  busy.value=true
  try{
   await api('change',{id:signTarget.value.id,action:'签到',reason:signNote.value||'拍照签到',checkinImage:signPhoto.value})
   ElMessage.success('拍照签到成功')
   signOpen.value=false;stopCam();await refresh()
  }catch{}finally{busy.value=false}
 }
 function closeCheckin(){signOpen.value=false;stopCam()}
 function closedCheckin(){if(!signOpen.value)stopCam()}
 async function setBook(u,v){
  try{await api('user',{id:u.id,book:v,reason:'账号预约权限调整'});ElMessage.success('已更新');await refresh()}catch{}
 }
 async function askLeader(u){
  try{
   const {value}=await ElMessageBox.prompt('填写负责人调整原因。提交后由总审核审批；组内已有两名负责人时将替换申请人。','申请调整负责人 · '+u.name,{inputPattern:/\S/,inputErrorMessage:'请输入原因',confirmButtonText:'提交申请',cancelButtonText:'返回'})
   const x=await api('transfer',{kind:'leader',target:u.id,reason:value})
   ElMessage.success(x.status==='待审核'?'申请已提交，等待总审核审批':'已调整');await refresh()
  }catch{}
 }
 async function removeLeader(u){
  try{
   const {value}=await ElMessageBox.prompt('取消后该账号变为普通只读账号，请填写原因','取消负责人 · '+u.name,{inputPattern:/\S/,inputErrorMessage:'请输入原因',confirmButtonText:'确认取消',cancelButtonText:'返回'})
   await api('user',{id:u.id,demote:true,reason:value});ElMessage.success('已取消负责人身份');await refresh()
  }catch{}
 }
 const userEdit=ref(null)
 function openUserEdit(u){userEdit.value={id:u.id,no:u.no,name:u.name,phone:u.phone,group:u.group,role:u.role,reason:''}}
 async function saveUserEdit(){
  if(busy.value)return
  if(!userEdit.value.name)return ElMessage.error('请填写姓名')
  busy.value=true
  try{
   const f=userEdit.value
   await api('user',{id:f.id,name:f.name,phone:f.phone,group:f.group,reason:f.reason})
   ElMessage.success('资料已更新');userEdit.value=null;await refresh()
  }catch{}finally{busy.value=false}
 }
 async function resetUserPassword(u){
  try{
   const {value}=await ElMessageBox.prompt('请设置初始化密码（至少 6 位，默认 123456），初始化后请及时告知本人。','初始化密码 · '+u.name,{inputValue:'123456',inputPattern:/^\S{6,}$/,inputErrorMessage:'密码至少 6 位且不能包含空格',confirmButtonText:'确认初始化',cancelButtonText:'返回'})
   await api('user',{id:u.id,password:value,reason:'密码初始化'})
   ElMessage.success('密码已初始化，请使用新密码登录');await refresh()
  }catch{}
 }
 function resetTask(){taskForm.value={title:'',detail:'',assignee:'',status:'待开始',progress:0,due:''}}
 function editTask(t){taskForm.value={...t}}
 async function saveTask(){
  if(busy.value)return
  if(!taskForm.value.title)return ElMessage.error('请填写任务标题')
  busy.value=true
  try{
   const x=await api('task',{...taskForm.value})
   ElMessage.success(taskForm.value.id?'任务已更新':'任务已新增')
   taskForm.value={...x}
   resetTask();await refresh()
  }catch{}finally{busy.value=false}
 }
 async function deleteTask(t){
  if(busy.value)return
  try{
   await ElMessageBox.confirm('确认删除任务「'+t.title+'」？删除后双方将同步移除。','删除任务',{confirmButtonText:'删除',cancelButtonText:'取消',type:'warning'})
   busy.value=true
   await api('task',{id:t.id,delete:true,reason:'组内任务删除'})
   ElMessage.success('任务已删除');resetTask();await refresh()
  }catch{}finally{busy.value=false}
 }
 async function appointLeader(u){
  try{
   const {value}=await ElMessageBox.prompt('填写调整原因','直接设为负责人 · '+u.name,{inputPattern:/\S/,inputErrorMessage:'请输入原因',confirmButtonText:'确认',cancelButtonText:'返回'})
   await api('transfer',{kind:'leader',group:u.group,target:u.id,reason:value});ElMessage.success('已设为负责人');await refresh()
  }catch{}
 }
 async function transferSuper(){
  if(!superTarget.value)return
  try{
   const {value}=await ElMessageBox.prompt('确认后总审核权限将转交给该账号，本人将变为普通账号。请填写原因','转移总审核权限',{inputPattern:/\S/,inputErrorMessage:'请输入原因',confirmButtonText:'确认转移',cancelButtonText:'返回'})
   await api('transfer',{kind:'super',target:superTarget.value,reason:value})
   ElMessage.success('总审核权限已转移');superTarget.value='';await refresh();page.value='个人资料'
  }catch{}
 }
 async function decideTransfer(t,ok){
  try{
   const {value}=await ElMessageBox.prompt('请填写审批意见',(ok?'通过':'驳回')+'负责人转移 · '+userName(t.from)+' → '+userName(t.to),{inputPattern:/\S/,inputErrorMessage:'请输入原因',confirmButtonText:'确认',cancelButtonText:'返回'})
   await api('transfer/decide',{id:t.id,approve:ok,reason:value});ElMessage.success('已处理');await refresh()
  }catch{}
 }
 async function markAllRead(){
  try{await api('notice',{all:true});await refresh()}catch{}
 }
 async function markRead(n){
  try{await api('notice',{id:n.id});await refresh()}catch{}
 }
 // 只检查是否需要初始化，登录成功后才加载用户数据。
 window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()})
 api('init',null,true).then(x=>{initNeeded.value=!!x.needed}).catch(()=>{})
 setInterval(()=>{nowMs.value=Date.now()},15000)
 return {earliestSlot,track,chosen,displayRoom,minutes,at,selectHour,checks,scene,reveal,signing,auth,registering,reg,groups,me,superRole,leaderRole,canManage,canBook,roleNames,login,logout,doRegister,tabs,page,go,rooms,selected,room,config,settings,logs,search,filter,rows,alerts,types,pending,unread,notices,day,shift,today,week,dates,holiday,slots,laneStyle,inUse,roomName,userName,fmt,clock,split,form,open,detail,action,imageData,existing,resource,edit,act,save,submit,setTemp,pickImage,cfgLabels,bookLabels,roomLabels,detailLabels,statuses,modes,dialogTitle,modeOptions,timing,canEdit,canSign,users,groupUsers,groupTransfers,pendingTransfers,transferCandidates,superTarget,setBook,askLeader,appointLeader,transferSuper,decideTransfer,markAllRead,markRead,saveProfile,profileForm,tasks,taskForm,taskStates,saveTask,editTask,deleteTask,resetTask,syncAt,version,removeLeader,userEdit,openUserEdit,saveUserEdit,resetUserPassword,checkin,signOpen,signTarget,signPhoto,signNote,camReady,camError,videoEl,openCheckin,shoot,retake,pickSignPhoto,submitCheckin,closeCheckin,closedCheckin,initNeeded,initBusy,initForm,doInit}
 }}).component('liquid-art',LiquidArt).use(ElementPlus).mount('#app')
