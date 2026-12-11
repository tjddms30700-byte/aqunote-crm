export const SUNDAY_PROGRAM='sunday-2027-q1';
export const SUNDAY_PATH='/apply-sunday';
export const SUNDAY_LABEL='일요일 방학특강';
export const SUNDAY_SLOTS=[['10:00','11:10'],['11:10','12:20'],['12:20','13:30'],['13:30','14:40'],['14:40','15:50']] as const;
export function sundayTimes(input:unknown):string[]|null{
 if(!Array.isArray(input)||input.length<1||input.length>SUNDAY_SLOTS.length||new Set(input).size!==input.length)return null;
 if(input.some(t=>!SUNDAY_SLOTS.some(([start])=>start===t)))return null;
 return SUNDAY_SLOTS.map(([start])=>start).filter(start=>input.includes(start));
}
