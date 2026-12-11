import {NextResponse} from 'next/server';
import {createClient} from '@supabase/supabase-js';
import {SUNDAY_PROGRAM,sundayTimes} from '@/lib/sundaySpecial';
export const dynamic='force-dynamic';
const fail=(error:string,status:number)=>NextResponse.json({error},{status});
export async function POST(req:Request){
 try{
  if(Number(req.headers.get('content-length')||0)>4096)return fail('신청 내용이 너무 큽니다.',413);
  const text=await req.text();if(Buffer.byteLength(text)>4096)return fail('신청 내용이 너무 큽니다.',413);
  let b:any;try{b=JSON.parse(text);}catch{return fail('신청 형식을 확인해주세요.',400);}
  const name=(v:unknown)=>typeof v==='string'?v.trim():'';
  const child=name(b?.child_name),guardian=name(b?.guardian_name),phone=name(b?.phone).replace(/[\s-]/g,'');const times=sundayTimes(b?.times),event=b?.submission_id;
  if(b?.program!==SUNDAY_PROGRAM||!times||!child||child.length>80||!guardian||guardian.length>80||/[\r\n]/.test(child+guardian)||!/^01[016789]\d{7,8}$/.test(phone)||b.agree_privacy!==true||typeof event!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(event))return fail('이름·연락처·희망시간·동의 항목을 확인해주세요.',400);
  const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'').trim();const key=(process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY||'').trim();
  if(!url.startsWith('https://')||!key)return fail('온라인 접수 연결을 확인 중입니다. 기존 상담창으로 문의해주세요.',503);
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const {data,error}=await db.rpc('consultation_sunday_apply_3950',{p_event:event,p_payload:{child_name:child,guardian_name:guardian,phone,times,agree_privacy:true}});
  if(error||data?.ok!==true){console.warn('[sunday-apply]',error?.code||'unconfirmed');return fail('접수를 확인하지 못했습니다. 작성 화면에서 다시 시도하거나 센터로 문의해주세요.',503);}
  return NextResponse.json({success:true});
 }catch{return fail('접수를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.',503);}
}
