'use strict';
// Private speech-to-text proxy. No API keys or recordings are returned or persisted.
const SUPABASE_URL='https://lcmyjxalriloybgbiwpx.supabase.co';
const SUPABASE_PUBLISHABLE='sb_publishable_yAtIkTPfisKRLPx0Tpd6jA_ybsdWUMm';
const MODELS=new Set(['whisper-large-v3-turbo','whisper-large-v3']);
const FORMATS={'audio/mp4':'m4a','audio/m4a':'m4a','audio/x-m4a':'m4a','audio/webm':'webm','audio/ogg':'ogg','audio/wav':'wav','audio/mpeg':'mp3','video/mp4':'mp4','video/webm':'webm'};
const MAX_BYTES=1024*1024;
const PROMPT='English trading journal. NQ, MNQ, SPX, SPXW, QQQ, 0DTE, AOI, DUP, DDP, OVN, RTH, HTF, GEX, POC, VWAP, TP1, TP2, 2B, bull retest, bear retest, sweep and reclaim, upper bound, lower bound, invalidation, liquidity, wick, futures, options, Topstep, IBKR. Prices and signed AOI levels.';
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 const reply=(status,error)=>res.status(status).json({error});
 if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(405,'POST required');}
 const key=process.env.GROQ_API_KEY;
 const allowed=(process.env.GROQ_ALLOWED_EMAIL||'').trim().toLowerCase();
 if(!key||!allowed)return reply(503,'AI dictation is not configured. Add the Groq key and authorized cloud email in Vercel.');
 const auth=req.headers.authorization||'';
 if(typeof auth!=='string'||!/^Bearer [A-Za-z0-9._-]+$/.test(auth)||auth.length>8192)return reply(401,'Sign in to Cloud sync first.');
 try{
  const check=await fetch(SUPABASE_URL+'/auth/v1/user',{headers:{apikey:SUPABASE_PUBLISHABLE,Authorization:auth},signal:AbortSignal.timeout(8000)});
  if(!check.ok)return reply(401,'Cloud session expired. Sign in again.');
  const user=await check.json();
  if(!user.id||!user.email_confirmed_at||String(user.email||'').toLowerCase()!==allowed)return reply(403,'This cloud account is not authorized for AI dictation.');
  let body=req.body;
  if(typeof body==='string'){try{body=JSON.parse(body);}catch(e){return reply(400,'Invalid request.');}}
  const encoded=body?.audio, mime=String(body?.mime||'').split(';')[0].trim().toLowerCase(), model=body?.model||'whisper-large-v3-turbo';
  if(!FORMATS[mime]||!MODELS.has(model)||typeof encoded!=='string'||encoded.length>Math.ceil(MAX_BYTES/3)*4||!(/^[A-Za-z0-9+/]+={0,2}$/).test(encoded))return reply(400,'Invalid audio or model.');
  const bytes=Buffer.from(encoded,'base64');
  if(!bytes.length||bytes.length>MAX_BYTES)return reply(413,'Recording exceeds the 1 MB limit.');
  const form=new FormData();
  form.append('file',new Blob([bytes],{type:mime}),'note.'+FORMATS[mime]);
  form.append('model',model);form.append('language','en');form.append('prompt',PROMPT);form.append('temperature','0');form.append('response_format','json');
  const result=await fetch('https://api.groq.com/openai/v1/audio/transcriptions',{method:'POST',headers:{Authorization:'Bearer '+key},body:form,signal:AbortSignal.timeout(20000)});
  if(result.status===429)return reply(429,'Groq free-tier limit reached. Try again later.');
  if(result.status===401||result.status===403)return reply(503,'Groq rejected the configured API key.');
  if(!result.ok)return reply(502,'Groq could not transcribe this recording.');
  const json=await result.json();const transcript=typeof json.text==='string'?json.text.trim():'';
  if(!transcript)return reply(422,'No speech detected. Try again.');
  return res.status(200).json({text:transcript});
 }catch(e){return reply(502,'Voice transcription unavailable. Check the connection and try again.');}
};
