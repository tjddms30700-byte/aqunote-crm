"use client";
import {useEffect,useState} from 'react';
import {mobileRpc,MOBILE_CHANGED} from './mobileWork';
import {getActiveBranchId,useBranchWatch} from './branchContext';
export function useSlotJournalBadges(slots:any[]){
 const [branch,setBranch]=useState<string|null>(null);useEffect(()=>setBranch(getActiveBranchId()),[]);useBranchWatch(()=>setBranch(getActiveBranchId()));
 const ids=[...new Set(slots.filter(s=>s.member_id&&s.id).map(s=>String(s.id)))].sort().join(',');const key=JSON.stringify([branch,ids]);
 const [value,setValue]=useState<{key:string;ids:Set<string>}|null>(null);
 useEffect(()=>{if(!ids)return;let seq=0,alive=true;async function load(){const n=++seq,all=ids.split(',');try{const marked:string[]=[];for(let i=0;i<all.length;i+=150){const r=await mobileRpc('slot_journal_badges_3949',{p_slots:all.slice(i,i+150)});if(!alive||n!==seq)return;marked.push(...r);}setValue({key,ids:new Set(marked)});}catch{if(alive&&n===seq)setValue(null);}}const refresh=()=>void load();refresh();window.addEventListener(MOBILE_CHANGED,refresh);window.addEventListener('aqunote-clinical-changed',refresh);return()=>{alive=false;window.removeEventListener(MOBILE_CHANGED,refresh);window.removeEventListener('aqunote-clinical-changed',refresh);};},[ids,key]);
 return value?.key===key?value.ids:new Set<string>();
}
