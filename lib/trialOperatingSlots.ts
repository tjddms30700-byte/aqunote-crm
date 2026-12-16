import {AQUA_PRESETS} from './deskBooking';
export const SUNDAY_TRIAL_SLOTS=['10:00','11:10','12:20','13:30','14:40'];
export const SLOT_DAYS=['일','월','화','수','목','금','토'];
export type AquaHours={branch_id:string;weekdays:string[]|null;overrides:Record<string,string[]>};
export const validTrialTime=(s:string)=>/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s);
export function aquaSlotsForDay(hours:AquaHours|null,day:number,legacy?:string[]){
 const configured=hours?.overrides?.[day];
 if(Array.isArray(configured))return configured;
 if(day===0)return SUNDAY_TRIAL_SLOTS;
 if(day===6)return AQUA_PRESETS;
 return hours?.weekdays??(legacy?.length?legacy:AQUA_PRESETS);
}
