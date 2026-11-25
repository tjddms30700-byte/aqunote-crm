// Single in-flight read per scope; a save/manual refresh may request one trailing read.
export function createScheduleReadGate(){
 let scope='',version=0,pending:Promise<void>|undefined,trailing:Promise<void>|undefined;
 return {
  reset(){scope='';version++;pending=undefined;trailing=undefined;},
  run(key:string,read:(current:()=>boolean)=>Promise<void>,afterWrite=false):Promise<void>{
   if(key!==scope){scope=key;version++;pending=undefined;trailing=undefined;}
   const token=version;
   if(pending){
    if(!afterWrite)return pending;
    return trailing??=pending.then(()=>{if(token!==version)return;trailing=undefined;return this.run(key,read);});
   }
   const task=Promise.resolve().then(()=>token===version?read(()=>token===version):undefined).finally(()=>{if(pending===task)pending=undefined;});
   pending=task;return task;
  }
 };
}
