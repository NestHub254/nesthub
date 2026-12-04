import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { communityRoutes } from './community.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const origins = new Set([
  'https://nesthub.sionaglobal.com', 'https://nesthub-six.vercel.app', 'https://nesthub-tenants.vercel.app',
  'http://localhost:5173', 'http://localhost:5174',
]);
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
// Public OAuth audience owned by the NestHub Google Cloud project (not a secret).
const googleClientId = Deno.env.get('GOOGLE_CLIENT_ID') || '687819091894-qb0bn62e5ufc3c5uh9is98et445p9sb7.apps.googleusercontent.com';
type Account = { id: string; full_name: string; email: string; role: string; property_id: string | null; password_hash: string; google_subject: string | null; removed_at?: string | null };
class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
function check(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new HttpError(status, message);
}
function text(value: unknown, label: string, max = 255): string {
  check(typeof value === 'string' && value.trim().length > 0 && value.length <= max, `${label} is required (maximum ${max} characters).`);
  return value.trim();
}
function email(value: unknown) {
  const result = text(value, 'Email').toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result), 'Enter a valid email address.');
  return result;
}
function password(value: unknown) {
  check(typeof value === 'string' && value.length >= 6 && new TextEncoder().encode(value).length <= 72, 'Password must be at least 6 characters and at most 72 bytes.');
  return value;
}
function uuid(value: unknown) {
  check(typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value), 'A valid property is required.');
  return value;
}
function unwrap<T>({ data, error }: { data: T; error: { code?: string; message: string } | null }): T {
  if (error) {
    if (error.code === 'P0001') throw new HttpError(409, error.message);
    if (error.code === '23505') throw new HttpError(409, 'This email, payment reference, or record already exists. Check before submitting again.');
    console.error('Database operation failed:', error.code);
    throw new HttpError(500, 'Unable to save or load this record. Please try again.');
  }
  return data;
}
function publicUser(user: Pick<Account, 'id' | 'full_name' | 'email' | 'role' | 'property_id' | 'removed_at'>) {
  return { userId: user.id, fullName: user.full_name, email: user.email, role: user.role, propertyId: user.property_id, removedAt: user.removed_at ?? null };
}
async function digest(token: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map(v => v.toString(16).padStart(2, '0')).join('');
}
async function session(user: Account) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(v => v.toString(16).padStart(2, '0')).join('');
  unwrap(await db.from('app_sessions').insert({ token_hash: await digest(token), user_id: user.id, expires_at: new Date(Date.now() + 3600000).toISOString() }));
  return { ...publicUser(user), token };
}
async function currentUser(req: Request): Promise<Account> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer /, '') || '';
  check(/^[a-f0-9]{64}$/.test(token), 'Please log in again.', 401);
  const record = unwrap(await db.from('app_sessions').select('user_id').eq('token_hash', await digest(token)).gt('expires_at', new Date().toISOString()).maybeSingle());
  check(record, 'Your session expired. Please log in again.', 401);
  const user = unwrap(await db.from('users').select('*').eq('id', record.user_id).maybeSingle());
  check(user && !user.removed_at, 'This account no longer has access. Contact the property owner.', 401);
  // A tenant's active lease is the authoritative property link. Older or
  // manually repaired accounts can have a null users.property_id even though
  // their active unit assignment is valid; resolve it for this request so the
  // tenant portal does not appear unassigned.
  if (user.role === 'tenant' && !user.property_id) {
    const assignment = unwrap(await db.from('unit_assignments').select('property_id').eq('tenant_id', user.id).is('ended_at', null).maybeSingle());
    if (assignment?.property_id) user.property_id = assignment.property_id;
  }
  return user as Account;
}
async function ownedProperty(user: Account, propertyId: unknown) {
  const id = uuid(propertyId);
  const property = unwrap(await db.from('properties').select('*').eq('id', id).maybeSingle());
  check(property && (user.role === 'owner' ? property.owner_id === user.id : user.role === 'manager' && user.property_id === id), 'You do not have access to this property.', 403);
  return property;
}
async function rateLimit(key: string, limit=30) {
  const count = unwrap(await db.rpc('consume_auth_attempt', { bucket_key: await digest(key), window_start: new Date(Math.floor(Date.now() / 900000) * 900000).toISOString() }));
  check(count <= limit, 'Too many attempts. Please wait 15 minutes.', 429);
}
function tenancyTerms(body: Record<string, unknown>) {
      const rent = Number(body.rentAmount), deposit = Number(body.depositAmount || 0), due = Number(body.dueDay);
      check(body.rentAmount !== '' && Number.isFinite(rent) && rent >= 0 && rent <= 9999999999.99, 'Enter a valid monthly rent.');
      check(Number.isFinite(deposit) && deposit >= 0 && deposit <= 9999999999.99, 'Enter a valid deposit.');
      check(Number.isInteger(due) && due >= 1 && due <= 28, 'Rent due day must be between 1 and 28.');
      const validDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
      check(validDate(body.startsOn), 'Enter a valid start date.');
      check(!body.endsOn || (validDate(body.endsOn) && String(body.endsOn) >= String(body.startsOn)), 'End date must be on or after the start date.');
  return {p_rent: rent,p_deposit: deposit,p_due: due,p_start: body.startsOn,p_end: body.endsOn || null};
}
async function handle(req: Request) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/nesthub-api/, '').replace(/^\/functions\/v1\/nesthub-api/, '');
  if (req.method === 'GET' && path === '/api/health') return { status: 'ok' };
  let body: Record<string, unknown> = {};
  if (!['GET','HEAD','OPTIONS'].includes(req.method)) {
    const maxBody=path==='/api/repairs/photo'||path==='/api/utilities/reading'?4300000:path==='/api/inspections'?4700000:path==='/api/properties/media'?2400000:path==='/api/community/profile'?1500000:path==='/api/communications/prepare'?60000:16384;
    check(Number(req.headers.get('content-length') || 0) < maxBody, 'Request is too large.', 413);
    const raw = await req.text();
    check(raw.length < maxBody, 'Request is too large.', 413);
    try { body = JSON.parse(raw); } catch { throw new HttpError(400, 'Invalid JSON.'); }
    check(body && typeof body === 'object' && !Array.isArray(body), 'Invalid request.');
  }
  if(req.method==='POST' && path==='/api/auth/forgot-password') {
    const address=email(body.email);
    const ip=req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown';
    await rateLimit(`reset-ip:${ip}`,20);
    await rateLimit(`reset-email:${address}`,3);
    let key=Deno.env.get('BREVO_API_KEY'),sender=Deno.env.get('RESET_EMAIL_FROM');
    if(!key||!sender){
      const config=unwrap(await db.rpc('nesthub_email_configuration')) as Record<string,string>;
      key=key||config.nesthub_brevo_api_key;sender=sender||config.nesthub_reset_email_from;
    }
    check(key&&sender,'Email recovery is not configured yet. Contact your administrator.',503);
    const account=unwrap(await db.from('users').select('id,email,role').eq('email',address).maybeSingle());
    const response={message:'If this email belongs to a NestHub account, a reset link and code will arrive shortly.'};
    if(!account)return response;
    const token=[...crypto.getRandomValues(new Uint8Array(32))].map(v=>v.toString(16).padStart(2,'0')).join('');
    // Rejection sampling avoids modulo bias in six-digit codes.
    let n:number;do{n=crypto.getRandomValues(new Uint32Array(1))[0];}while(n>=4294000000);
    const otp=String(n%1000000).padStart(6,'0');
    unwrap(await db.from('tenant_password_resets').update({consumed_at:new Date().toISOString()}).eq('user_id',account.id).is('consumed_at',null));
    const row=unwrap(await db.from('tenant_password_resets').insert({user_id:account.id,email:address,token_hash:await digest(token),otp_hash:await digest(`${token}:${otp}`),expires_at:new Date(Date.now()+900000).toISOString()}).select('id').single());
    check(row,'Unable to create recovery request.',500);
    const tenant=account.role==='tenant';
    const link=`https://nesthub.sionaglobal.com${tenant?'/tenant':''}/forgot-password#token=${token}`;
    try {
    const sent=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':key,'Content-Type':'application/json'},body:JSON.stringify({sender:{name:'NestHub',email:sender},to:[{email:address}],subject:'Reset your NestHub password',htmlContent:`<div style="font-family:Arial,Helvetica,sans-serif;background:#f3f6fa;padding:28px;color:#23334d"><div style="max-width:560px;margin:auto;background:#fff;border-radius:16px;padding:28px"><img src="${tenant?'https://nesthub.sionaglobal.com/tenant/brand/tenant-192.png':'https://nesthub.sionaglobal.com/brand/owner-192.png'}" width="56" height="56" alt="NestHub" style="border-radius:12px"><p style="font-size:20px;font-weight:bold">NestHub · ${tenant?'Tenant':'Property'} portal</p><h2>Reset your NestHub password</h2><p><a href="${link}">Open your secure reset form</a></p><p>Your one-time code: <strong>${otp}</strong></p><p>Enter this code and choose a new password. This link expires in 15 minutes. Do not share the link or code.</p><p>If you did not request this, ignore this email. Your password has not changed.</p><hr style="border:0;border-top:1px solid #e5eaf2"><p style="font-size:12px;color:#65738a">Secure access to your home, payments and property team.</p></div></div>`}),signal:AbortSignal.timeout(15000)});
      if(!sent.ok)throw new Error('Email delivery unavailable');
    }catch{
      unwrap(await db.from('tenant_password_resets').update({consumed_at:new Date().toISOString()}).eq('id',row.id));
      console.error('Password recovery provider delivery failed');
      // Keep account existence private, including when a recipient is rejected.
    }
    return response;
  }
  if(req.method==='POST' && path==='/api/auth/reset-password') {
    const ip=req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown';
    await rateLimit(`reset-complete-ip:${ip}`,20);
    check(typeof body.token==='string'&&/^[a-f0-9]{64}$/.test(body.token),'Invalid or expired reset link.');
    check(typeof body.otp==='string'&&/^\d{6}$/.test(body.otp),'Enter the six-digit code from your email.');
    const next=password(body.password);check(next.length>=8,'Use at least eight characters.');
    check(next===body.confirmPassword,'Passwords do not match.');
    const valid=unwrap(await db.rpc('complete_account_password_reset',{p_token:await digest(body.token),p_otp:await digest(`${body.token}:${body.otp}`),p_password_hash:await bcrypt.hash(next,10)}));
    check(valid,'The link or code is invalid, expired, or used. Request a new email.',400);
    return {message:'Password reset. Sign in with your new password.'};
  }
  if(req.method==='POST'&&['/api/auth/tenant-otp/request','/api/auth/tenant-otp/verify'].includes(path)){
    const ip=req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown';
    await rateLimit(`tenant-otp-ip:${ip}`,20);
    const supplied=typeof body.phone==='string'?body.phone.trim().replace(/[\s()-]/g,''):'';
    const phone=supplied.startsWith('+254')?supplied:supplied.startsWith('254')?'+'+supplied:supplied.startsWith('0')?'+254'+supplied.slice(1):supplied;
    check(/^\+254[17]\d{8}$/.test(phone),'Enter a valid Kenyan mobile number.');
    await rateLimit(`tenant-otp-phone:${phone}`,path.endsWith('/request')?4:10);
    const variants=[phone,`0${phone.slice(4)}`,phone.slice(1)];
    const user=unwrap(await db.from('users').select('*').eq('role','tenant').in('phone',variants).limit(1).maybeSingle());
    if(path.endsWith('/request')){
      const response={message:'If this phone number belongs to an active tenant account, a one-time code will be sent.'};
      if(!user)return response;
      let config:Record<string,string>;
      try{config=unwrap(await db.rpc('nesthub_communication_configuration')) as Record<string,string>;}catch{return response;}
      const key=Deno.env.get('AT_API_KEY')||config.nesthub_at_api_key,userName=Deno.env.get('AT_USERNAME')||config.nesthub_at_username,sender=Deno.env.get('AT_SENDER')||config.nesthub_at_sender,mode=Deno.env.get('AT_MODE')||config.nesthub_at_mode;
      check(key&&userName&&mode==='live','Tenant phone sign-in is unavailable. Contact property management.',503);
      const otp=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');
      const row=unwrap(await db.from('tenant_phone_otps').insert({user_id:user.id,otp_hash:await digest(`${user.id}:${otp}`),expires_at:new Date(Date.now()+300000).toISOString()}).select('id').single());
      check(row,'Could not create a sign-in code. Please try again.',500);
      try{
        const payload=new URLSearchParams({username:userName,to:phone,message:`NestHub verification code: ${otp}. It expires in 5 minutes. Do not share this code.`,bulkSMSMode:'1',...(sender?{from:sender}:{})});
        const sent=await fetch('https://api.africastalking.com/version1/messaging',{method:'POST',headers:{apikey:key,Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:payload,signal:AbortSignal.timeout(12000)});
        const data=await sent.json().catch(()=>({})),status=data.SMSMessageData?.Recipients?.[0]?.statusCode;
        if(!sent.ok||Number(status)!==101)throw new Error('Provider rejected OTP');
      }catch{unwrap(await db.from('tenant_phone_otps').delete().eq('id',row.id));throw new HttpError(503,'Could not send your code. Please try again or use your password.');}
      return response;
    }
    check(user,'The code is invalid or expired. Use your tenant phone number and request a new code.',401);
    check(typeof body.otp==='string'&&/^\d{6}$/.test(body.otp),'Enter the six-digit code.');
    const rows=unwrap(await db.from('tenant_phone_otps').select('id,otp_hash').eq('user_id',user.id).is('consumed_at',null).gt('expires_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(5))||[];
    const otpHash=await digest(`${user.id}:${body.otp}`),match=rows.find(row=>row.otp_hash===otpHash);
    check(match,'The code is invalid or expired. Request a new code.',401);
    const consumed=unwrap(await db.from('tenant_phone_otps').update({consumed_at:new Date().toISOString()}).eq('id',match.id).is('consumed_at',null).select('id'))||[];
    check(consumed.length===1,'The code has already been used. Request a new code.',401);
    return session(user);
  }
  if (req.method === 'POST' && ['/api/auth/login', '/api/auth/register', '/api/auth/google'].includes(path)) {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    await rateLimit(`ip:${ip}`);
    if (path === '/api/auth/google') {
      check(googleClientId, 'Google sign-in is being configured. Please use email and password.', 503);
      check(body.portal === 'staff', 'Google sign-in is only available in the property portal. Tenants must use email and password.', 403);
      let identity;
      try {
        identity = (await jwtVerify(text(body.credential, 'Google credential', 12000), googleKeys, {
          algorithms: ['RS256'], audience: googleClientId, issuer: ['https://accounts.google.com', 'accounts.google.com'], requiredClaims: ['sub', 'exp', 'email'],
        })).payload;
      } catch { throw new HttpError(401, 'Google sign-in could not be verified.'); }
      check(identity.email_verified === true, 'Google email must be verified.', 401);
      const address = email(identity.email);
      let user = unwrap(await db.from('users').select('*').eq('google_subject', identity.sub!).maybeSingle());
      if (!user) {
        user = unwrap(await db.from('users').select('*').ilike('email', address.replace(/[%_]/g, '\\$&')).maybeSingle());
        if (user) {
          check((address.endsWith('@gmail.com') || typeof identity.hd === 'string') && (!user.google_subject || user.google_subject === identity.sub), 'Use your email and password to access this account.', 403);
        } else {
          check(body.register === true && body.portal === 'staff', 'No account exists for this email. Ask your property team to create one, or register as an owner.', 403);
          user = unwrap(await db.from('users').insert({ full_name: typeof identity.name === 'string' ? identity.name.slice(0,255) : address, email: address, password_hash: await bcrypt.hash(crypto.randomUUID(), 10), role: 'owner', google_subject: identity.sub }).select('*').single());
        }
        check(user.role !== 'tenant', 'Tenant accounts must sign in with email and password in the tenant portal.', 403);
        user = unwrap(await db.from('users').update({ google_subject: identity.sub }).eq('id', user.id).select('*').single());
      }
      check(user.role !== 'tenant', 'Tenant accounts must sign in with email and password in the tenant portal.', 403);
      check(!user.removed_at, 'This staff account has been removed. Contact the property owner.', 403);
      return session(user);
    }
    const address = email(body.email);
    const pass = password(body.password);
    await rateLimit(`email:${address}`);
    if (path === '/api/auth/register') {
      check(pass.length>=8,'Use at least eight characters.');
      check(pass === body.confirmPassword, 'Passwords do not match.');
      const user = unwrap(await db.from('users').insert({ full_name: text(body.fullName, 'Full name'), email: address, password_hash: await bcrypt.hash(pass, 10), role: 'owner' }).select('*').single());
      return session(user);
    }
    const user = unwrap(await db.from('users').select('*').eq('email', address).maybeSingle());
    check(user, 'Incorrect email or password.', 401);
    check(!user.removed_at, 'This staff account is no longer active. Contact the property owner.', 403);
    check(await bcrypt.compare(pass, user.password_hash), 'Incorrect email or password.', 401);
    if (body.portal) check((body.portal === 'tenant') === (user.role === 'tenant'), 'Please use the portal for your account.', 403);
    return session(user);
  }
  if(path==='/api/payments/mpesa/callback'&&req.method==='POST'){
    const callback=(body as any)?.Body?.stkCallback;
    check(callback&&typeof callback.CheckoutRequestID==='string','Invalid M-Pesa callback.');
    const attempt=unwrap(await db.from('mpesa_stk_attempts').select('*').eq('checkout_request_id',callback.CheckoutRequestID).maybeSingle());
    check(attempt,'M-Pesa request not found.',404);
    if(attempt.status==='Confirmed')return {ResultCode:0,ResultDesc:'Already processed'};
    if(Number(callback.ResultCode)!==0){unwrap(await db.from('mpesa_stk_attempts').update({status:'Failed',result_code:String(callback.ResultCode),updated_at:new Date().toISOString()}).eq('id',attempt.id));return {ResultCode:0,ResultDesc:'Accepted'};}
    const items=Array.isArray(callback.CallbackMetadata?.Item)?callback.CallbackMetadata.Item:[],get=(name:string)=>items.find((item:any)=>item.Name===name)?.Value;
    const callbackAmount=Number(get('Amount')),receipt=String(get('MpesaReceiptNumber')||''),callbackPhone=String(get('PhoneNumber')||'');
    check(callbackAmount===Number(attempt.amount)&&/^\d{6,24}$/.test(receipt)&&callbackPhone===attempt.phone.slice(1),'M-Pesa callback details did not match the pending request.',409);
    const integration=unwrap(await db.rpc('read_property_mpesa_integration',{p_actor:attempt.tenant_id,p_property:attempt.property_id})) as any;
    check(integration?.credentials,'M-Pesa integration credentials are unavailable.',503);
    const c=integration.credentials,base=integration.environment==='sandbox'?'https://sandbox.safaricom.co.ke':'https://api.safaricom.co.ke';
    const auth=await fetch(`${base}/oauth/v1/generate?grant_type=client_credentials`,{headers:{Authorization:`Basic ${btoa(`${c.consumerKey}:${c.consumerSecret}`)}`},signal:AbortSignal.timeout(12000)}),authData=await auth.json().catch(()=>({}));
    check(auth.ok&&typeof authData.access_token==='string','Could not verify the M-Pesa callback with Safaricom.',502);
    const now=new Date(),parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now),stamp=(key:string)=>parts.find(p=>p.type===key)?.value||'00',timestamp=`${stamp('year')}${stamp('month')}${stamp('day')}${stamp('hour')}${stamp('minute')}${stamp('second')}`;
    const query=await fetch(`${base}/mpesa/stkpushquery/v1/query`,{method:'POST',headers:{Authorization:`Bearer ${authData.access_token}`,'Content-Type':'application/json'},body:JSON.stringify({BusinessShortCode:c.shortcode,Password:btoa(`${c.shortcode}${c.passkey}${attempt.stk_timestamp}`),Timestamp:attempt.stk_timestamp,CheckoutRequestID:attempt.checkout_request_id}),signal:AbortSignal.timeout(12000)}),queryData=await query.json().catch(()=>({}));
    check(query.ok&&queryData.ResponseCode==='0'&&String(queryData.ResultCode)==='0','Safaricom has not confirmed this payment request.',409);
    unwrap(await db.rpc('confirm_mpesa_stk_attempt',{p_attempt:attempt.id,p_amount:callbackAmount,p_receipt:receipt}));
    return {ResultCode:0,ResultDesc:'Accepted'};
  }
  const user = await currentUser(req);
  if(path==='/api/resident-tools'&&req.method==='GET'){
    const properties=unwrap(await db.from('properties').select('id').eq('id',user.property_id||'00000000-0000-0000-0000-000000000000'))||[];
    const ids=properties.map(p=>p.id); if(user.role==='owner'){const owned=unwrap(await db.from('properties').select('id').eq('owner_id',user.id))||[];ids.push(...owned.map(p=>p.id));}
    if(!ids.length)return {rules:[],readings:[],inspections:[],passes:[]};
    const tenant=user.role==='tenant';
    const [rules,readings,inspections,passes]=await Promise.all([
      tenant?[]:unwrap(await db.from('utility_billing_rules').select('*').in('property_id',ids).order('created_at',{ascending:false}))||[],
      unwrap(await db.from('utility_meter_readings').select('*').in('property_id',ids).match(tenant?{tenant_id:user.id}:{}).order('created_at',{ascending:false}).limit(100))||[],
      unwrap(await db.from('property_inspections').select('*').in('property_id',ids).match(tenant?{tenant_id:user.id}:{}).order('created_at',{ascending:false}).limit(100))||[],
      unwrap(await db.from('tenant_visitor_passes').select('id,property_id,tenant_id,visitor_name,purpose,starts_at,expires_at,status,created_at').in('property_id',ids).match(tenant?{tenant_id:user.id}:{}).order('created_at',{ascending:false}).limit(100))||[]
    ]);
    const inspectionsWithPhotos=await Promise.all(inspections.map(async(inspection:any)=>{
      const paths=(inspection.checklist||[]).flatMap((item:any)=>Array.isArray(item.photos)?item.photos:[]);
      const signed=await Promise.all(paths.map(async(path:string)=>{const result=await db.storage.from('repair-photos').createSignedUrl(path,600);return result.error?null:result.data?.signedUrl||null;}));
      return {...inspection,photos:signed.filter(Boolean)};
    }));
    return {rules,readings,inspections:inspectionsWithPhotos,passes};
  }
  if(path==='/api/utilities/rules'&&req.method==='POST'){
    check(['owner','manager'].includes(user.role),'Property management access required.',403);const p=await ownedProperty(user,body.propertyId),unitId=uuid(body.unitId),tenantId=uuid(body.tenantId);
    const mode=body.mode==='fixed'?'fixed':'metered',kind=['Water','Electricity','Other'].includes(String(body.kind))?String(body.kind):'Other';
    check((unwrap(await db.from('workspace_records').select('id').eq('id',unitId).eq('property_id',p.id).eq('category','units/inventory').maybeSingle())),'Choose a unit in this property.');
    check(unwrap(await db.from('unit_assignments').select('id').eq('unit_id',unitId).eq('tenant_id',tenantId).is('ended_at',null).maybeSingle()),'Choose the current resident of this unit.');
    const row=unwrap(await db.from('utility_billing_rules').upsert({property_id:p.id,unit_id:unitId,tenant_id:tenantId,utility_type:kind,meter_reference:typeof body.meterReference==='string'?body.meterReference.slice(0,100):'',billing_mode:mode,monthly_amount:mode==='fixed'?Number(body.amount):null,rate_per_unit:mode==='metered'?Number(body.rate):null,active:true,created_by:user.id},{onConflict:'unit_id,utility_type'}).select('*').single());
    return row;
  }
  if(path==='/api/utilities/reading'&&req.method==='POST'){
    check(['owner','manager'].includes(user.role),'Property management access required.',403);const rule=unwrap(await db.from('utility_billing_rules').select('*').eq('id',uuid(body.ruleId)).maybeSingle());check(rule,'Utility rule not found.',404);await ownedProperty(user,rule.property_id);
    check(/^\d{4}-\d{2}-01$/.test(String(body.period)),'Choose a billing month.');const prev=Number(body.previous),curr=Number(body.current);check(Number.isFinite(prev)&&Number.isFinite(curr)&&curr>=prev,'Current reading must be at least the previous reading.');
    const encoded=String(body.photo||''),match=encoded.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);check(match,'Attach a meter photo (JPEG, PNG or WebP).');const bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));check(bytes.length<=3145728,'Meter photos must be under 3 MB.');
    const assignment=unwrap(await db.from('unit_assignments').select('id').eq('unit_id',rule.unit_id).eq('tenant_id',rule.tenant_id).is('ended_at',null).maybeSingle());check(assignment,'No active tenancy is linked to this utility rule.');
    const period=String(body.period),rate=Number(rule.rate_per_unit),consumption=curr-prev,amount=Math.round(consumption*rate*100)/100,dueOn=`${period.slice(0,7)}-01`;check(consumption>0&&amount>0,'This reading shows no billable consumption.');
    const charge=unwrap(await db.from('rental_charges').insert({property_id:rule.property_id,tenant_id:rule.tenant_id,assignment_id:assignment.id,kind:rule.utility_type,description:`${rule.utility_type} meter ${rule.meter_reference||''} · ${period.slice(0,7)} · ${consumption} units`,amount,due_on:dueOn,period}).select('id').single());check(charge,'Could not create the utility bill.',500);
    const path=`utility-meter/${rule.id}/${crypto.randomUUID()}.${match[1]==='image/jpeg'?'jpg':match[1]==='image/png'?'png':'webp'}`;const up=await db.storage.from('repair-photos').upload(path,bytes,{contentType:match[1],upsert:false});if(up.error){await db.from('rental_charges').delete().eq('id',charge.id);throw new HttpError(500,'Could not save the meter photo.');}
    const row=unwrap(await db.from('utility_meter_readings').insert({property_id:rule.property_id,rule_id:rule.id,tenant_id:rule.tenant_id,billing_period:period,previous_reading:prev,current_reading:curr,consumption,rate_per_unit:rate,amount,photo_path:path,charge_id:charge.id,recorded_by:user.id}).select('*').single());
    unwrap(await db.from('workflow_events').insert({property_id:rule.property_id,actor_id:user.id,entity_type:'utility-meter-reading',entity_id:row.id,action:'meter-reading-billed',before_data:null,after_data:row,reason:'Meter photo evidence saved.'}));return {message:'Meter reading saved and utility bill added.',reading:row};
  }
  if(path==='/api/inspections'&&req.method==='POST'){
    check(['owner','manager'].includes(user.role),'Property management access required.',403);const property=await ownedProperty(user,body.propertyId),assignment=unwrap(await db.from('unit_assignments').select('id,tenant_id,property_id').eq('id',uuid(body.assignmentId)).eq('property_id',property.id).maybeSingle());check(assignment,'Tenancy not found.',404);
    check(['Move-in','Move-out'].includes(String(body.type)),'Choose an inspection type.');check(Array.isArray(body.checklist)&&body.checklist.length>0&&body.checklist.length<=60,'Add inspection checklist items.');
    const encodedPhotos=Array.isArray(body.photos)?body.photos:[];check(encodedPhotos.length<=3,'Attach up to three inspection photos.');
    const inspectionId=crypto.randomUUID(),photoPaths:string[]=[];
    for(const encoded of encodedPhotos){const match=String(encoded).match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);check(match,'Inspection photos must be JPEG, PNG or WebP.');const bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));check(bytes.length<=1048576,'Each inspection photo must be under 1 MB.');const ext=match[1]==='image/jpeg'?'jpg':match[1]==='image/png'?'png':'webp',path=`inspection-evidence/${inspectionId}/${crypto.randomUUID()}.${ext}`,saved=await db.storage.from('repair-photos').upload(path,bytes,{contentType:match[1],upsert:false});if(saved.error){if(photoPaths.length)await db.storage.from('repair-photos').remove(photoPaths);throw new HttpError(500,'Could not save inspection photo evidence.');}photoPaths.push(path);}
    const checklist:any[]=body.checklist.map((x:any)=>({item:String(x.item||'').slice(0,120),condition:String(x.condition||'').slice(0,40),notes:String(x.notes||'').slice(0,500)}));if(photoPaths.length)checklist.push({item:'Photo evidence',condition:'Recorded',notes:'Photos attached to this inspection report.',photos:photoPaths});
    const inserted=await db.from('property_inspections').insert({id:inspectionId,property_id:property.id,assignment_id:assignment.id,tenant_id:assignment.tenant_id,inspection_type:body.type,checklist,notes:typeof body.notes==='string'?body.notes.slice(0,3000):'',created_by:user.id}).select('*').single();if(inserted.error){if(photoPaths.length)await db.storage.from('repair-photos').remove(photoPaths);throw inserted.error;}
    const row=inserted.data;unwrap(await db.from('workflow_events').insert({property_id:property.id,actor_id:user.id,entity_type:'property-inspection',entity_id:row.id,action:'inspection-created',before_data:null,after_data:{inspection_type:row.inspection_type,checklist:row.checklist,photo_count:photoPaths.length},reason:'Move-in/move-out condition report created.'}));
    const photos=await Promise.all(photoPaths.map(async(path)=>{const result=await db.storage.from('repair-photos').createSignedUrl(path,600);return result.error?null:result.data?.signedUrl||null;}));return {...row,photos:photos.filter(Boolean)};
  }
  if(path==='/api/inspections/sign'&&req.method==='POST'){
    check(user.role==='tenant','Tenant access required.',403);const name=text(body.signedName,'Your full name',255),row=unwrap(await db.from('property_inspections').update({status:'Signed',signed_name:name,signed_at:new Date().toISOString()}).eq('id',uuid(body.id)).eq('tenant_id',user.id).eq('status','Awaiting tenant signature').select('*').maybeSingle());check(row,'Inspection not found or already signed.',404);unwrap(await db.from('workflow_events').insert({property_id:row.property_id,actor_id:user.id,entity_type:'property-inspection',entity_id:row.id,action:'inspection-signed',before_data:null,after_data:{signed_name:name,signed_at:row.signed_at},reason:'Tenant acknowledged inspection checklist.'}));return row;
  }
  if(path==='/api/visitor-passes'&&req.method==='POST'){
    check(user.role==='tenant'&&user.property_id,'Tenant access required.',403);const visitor=text(body.visitorName,'Visitor name',120),purpose=typeof body.purpose==='string'?body.purpose.slice(0,300):'',hours=Number(body.hours);check(Number.isInteger(hours)&&hours>=1&&hours<=48,'Pass duration must be 1 to 48 hours.');
    const pin=String(crypto.getRandomValues(new Uint32Array(1))[0]%100000000).padStart(8,'0');const row=unwrap(await db.from('tenant_visitor_passes').insert({property_id:user.property_id,tenant_id:user.id,visitor_name:visitor,purpose,pin_hash:await digest(pin),starts_at:new Date().toISOString(),expires_at:new Date(Date.now()+hours*3600000).toISOString()}).select('id,visitor_name,purpose,starts_at,expires_at,status').single());return {...row,pin};
  }
  if(path==='/api/visitor-passes/verify'&&req.method==='POST'){
    check(['owner','manager','maintenance'].includes(user.role),'Property staff access required.',403);const propertyId=user.role==='owner'?uuid(body.propertyId):user.property_id;check(propertyId,'Property access required.',403);await ownedProperty(user,propertyId);const pass=unwrap(await db.from('tenant_visitor_passes').select('id,expires_at,status,tenant_id').eq('property_id',propertyId).eq('pin_hash',await digest(text(body.pin,'PIN',8))).maybeSingle());check(pass&&pass.status==='Active'&&new Date(pass.expires_at)>new Date(),'Pass is invalid or expired.',404);unwrap(await db.from('tenant_visitor_passes').update({status:'Used'}).eq('id',pass.id));return {valid:true,message:'Visitor pass verified and marked used.'};
  }
  if(path==='/api/integrations/mpesa'&&req.method==='GET'){
    check(['owner','manager'].includes(user.role),'Property management access required.',403);
    const property=await ownedProperty(user,url.searchParams.get('propertyId'));
    const row=unwrap(await db.from('property_mpesa_integrations').select('environment,transaction_type,enabled,updated_at').eq('property_id',property.id).maybeSingle());
    return {configured:!!row,enabled:row?.enabled||false,environment:row?.environment||null,transactionType:row?.transaction_type||null,updatedAt:row?.updated_at||null,callbackUrl:`${Deno.env.get('SUPABASE_URL')}/functions/v1/nesthub-api/api/payments/mpesa/callback`};
  }
  if(path==='/api/integrations/mpesa'&&req.method==='POST'){
    check(['owner','manager'].includes(user.role),'Property management access required.',403);
    const property=await ownedProperty(user,body.propertyId),credentials=body.credentials as Record<string,unknown>;
    check(credentials&&typeof credentials==='object'&&!Array.isArray(credentials),'Enter M-Pesa Daraja credentials.');
    const consumerKey=text(credentials.consumerKey,'Consumer key',255),consumerSecret=text(credentials.consumerSecret,'Consumer secret',255),shortcode=text(credentials.shortcode,'Shortcode',12),passkey=text(credentials.passkey,'Passkey',255);
    check(/^\d{5,7}$/.test(shortcode),'Shortcode must contain 5 to 7 digits.');
    const environment=body.environment==='live'?'live':'sandbox',transactionType=body.transactionType==='CustomerBuyGoodsOnline'?'CustomerBuyGoodsOnline':'CustomerPayBillOnline',enabled=body.enabled===true;
    unwrap(await db.rpc('save_property_mpesa_integration',{p_actor:user.id,p_property:property.id,p_credentials:{consumerKey,consumerSecret,shortcode,passkey},p_environment:environment,p_transaction_type:transactionType,p_enabled:enabled}));
    return {message:'Daraja credentials saved encrypted in Supabase Vault.',configured:true,enabled,environment,transactionType};
  }
  if(path==='/api/payments/mpesa/stk'&&req.method==='POST'){
    check(user.role==='tenant'&&user.property_id,'Tenant access required.',403);
    const propertyId=uuid(body.propertyId),chargeId=uuid(body.chargeId),amount=Number(body.amount);
    check(propertyId===user.property_id,'You do not have access to this property.',403);
    check(Number.isInteger(amount)&&amount>0&&amount<=99999999,'Enter an amount in whole KES.');
    const supplied=typeof body.phone==='string'?body.phone.trim().replace(/[\s()-]/g,''):'';
    const phone=supplied.startsWith('+254')?supplied:supplied.startsWith('254')?'+'+supplied:supplied.startsWith('0')?'+254'+supplied.slice(1):supplied;
    check(/^\+254[17]\d{8}$/.test(phone),'Enter a valid Kenyan mobile number.');
    await rateLimit(`stk:${user.id}`,8);
    const assignment=unwrap(await db.from('unit_assignments').select('id').eq('tenant_id',user.id).eq('property_id',propertyId).is('ended_at',null).limit(1));check(assignment?.length,'An active tenancy is required.',403);
    const charge=unwrap(await db.from('rental_charges').select('*').eq('id',chargeId).eq('property_id',propertyId).eq('tenant_id',user.id).maybeSingle());check(charge,'Bill not found.',404);
    const integration=unwrap(await db.rpc('read_property_mpesa_integration',{p_actor:user.id,p_property:propertyId})) as any;
    check(integration?.credentials,'Property M-Pesa collection is not configured.',409);
    check(integration.enabled===true||integration.environment==='sandbox','Live M-Pesa collection is disabled by property management.',409);
    const c=integration.credentials,base=integration.environment==='sandbox'?'https://sandbox.safaricom.co.ke':'https://api.safaricom.co.ke';
    let accessToken:string;
    try{const auth=await fetch(`${base}/oauth/v1/generate?grant_type=client_credentials`,{headers:{Authorization:`Basic ${btoa(`${c.consumerKey}:${c.consumerSecret}`)}`},signal:AbortSignal.timeout(12000)});const data=await auth.json().catch(()=>({}));check(auth.ok&&typeof data.access_token==='string','Could not authenticate with Safaricom Daraja.',502);accessToken=data.access_token;}catch(error){if(error instanceof HttpError)throw error;throw new HttpError(502,'Safaricom Daraja is not responding. Try again shortly.');}
    const now=new Date(),parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now),stamp=(key:string)=>parts.find(p=>p.type===key)?.value||'00',timestamp=`${stamp('year')}${stamp('month')}${stamp('day')}${stamp('hour')}${stamp('minute')}${stamp('second')}`,passwordValue=btoa(`${c.shortcode}${c.passkey}${timestamp}`);
    const callbackUrl=`${Deno.env.get('SUPABASE_URL')}/functions/v1/nesthub-api/api/payments/mpesa/callback`;
    const attempt=unwrap(await db.from('mpesa_stk_attempts').insert({property_id:propertyId,tenant_id:user.id,charge_id:chargeId,amount,phone,stk_timestamp:timestamp,status:'Initiating'}).select('id').single());check(attempt,'Could not start M-Pesa checkout.',500);
    try{
      const response=await fetch(`${base}/mpesa/stkpush/v1/processrequest`,{method:'POST',headers:{Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json'},body:JSON.stringify({BusinessShortCode:c.shortcode,Password:passwordValue,Timestamp:timestamp,TransactionType:integration.transactionType,Amount:amount,PartyA:phone.slice(1),PartyB:c.shortcode,PhoneNumber:phone.slice(1),CallBackURL:callbackUrl,AccountReference:propertyId.slice(0,12),TransactionDesc:String(charge.description||'Rent').slice(0,13)}),signal:AbortSignal.timeout(20000)});
      const data=await response.json().catch(()=>({}));check(response.ok&&data.ResponseCode==='0'&&data.CheckoutRequestID,'Safaricom did not accept the STK request.',502);
      unwrap(await db.from('mpesa_stk_attempts').update({status:'Pending',checkout_request_id:data.CheckoutRequestID,merchant_request_id:data.MerchantRequestID,updated_at:new Date().toISOString()}).eq('id',attempt.id));
      return {id:attempt.id,message:'M-Pesa prompt sent. Enter your M-Pesa PIN on your phone to approve it.',checkoutRequestId:data.CheckoutRequestID};
    }catch(error){unwrap(await db.from('mpesa_stk_attempts').update({status:'Failed',updated_at:new Date().toISOString()}).eq('id',attempt.id));if(error instanceof HttpError)throw error;throw new HttpError(502,'Safaricom did not complete the STK request. Try again shortly.');}
  }
  if(path==='/api/payments/mpesa/status'&&req.method==='GET'){
    const id=uuid(url.searchParams.get('id'));
    let q=db.from('mpesa_stk_attempts').select('id,status,amount,receipt,updated_at').eq('id',id);
    if(user.role==='tenant')q=q.eq('tenant_id',user.id);else check(['owner','manager'].includes(user.role),'Property access required.',403);
    const attempt=unwrap(await q.maybeSingle());check(attempt,'Payment request not found.',404);
    if(user.role!=='tenant'){const record=unwrap(await db.from('mpesa_stk_attempts').select('property_id').eq('id',id).single());check(record,'Payment request not found.',404);await ownedProperty(user,record.property_id);}
    return attempt;
  }
    if(path.startsWith('/api/community')||path.startsWith('/api/communications'))return await communityRoutes(req,url,path,body,user,{db,check,unwrap,uuid,text,ownedProperty,rateLimit});
    if(path==='/api/move-out-notices'&&req.method==='POST'){
      check(user.role==='tenant'&&user.property_id,'Tenant access required.',403);
      const assignmentId=uuid(body.assignmentId),intended=text(body.intendedMoveOut,'Move-out date',10),note=text(body.note,'Notice details',1500);
      check(/^\d{4}-\d{2}-\d{2}$/.test(intended)&&!Number.isNaN(Date.parse(intended)),'Enter a valid move-out date.');
      const earliest=new Date();earliest.setHours(0,0,0,0);earliest.setDate(earliest.getDate()+30);
      check(intended>=earliest.toISOString().slice(0,10),'Give at least 30 days notice.');
      const assignment=unwrap(await db.from('unit_assignments').select('id,property_id').eq('id',assignmentId).eq('tenant_id',user.id).eq('property_id',user.property_id).is('ended_at',null).maybeSingle());
      check(assignment,'An active tenancy is required to submit a move-out notice.',409);
      const existing=unwrap(await db.from('tenant_move_out_notices').select('id').eq('assignment_id',assignmentId).eq('status','Received').limit(1));
      check(!existing?.length,'Your notice is already on file. Contact management through NestHub if you need to change it.',409);
      const property=unwrap(await db.from('properties').select('name,payment_instructions,owner_id').eq('id',assignment.property_id).single());
      check(property,'Property not found.',404);
      const notice=unwrap(await db.from('tenant_move_out_notices').insert({property_id:assignment.property_id,assignment_id:assignment.id,tenant_id:user.id,intended_move_out:intended,note}).select('*').single());
      const emailLine=String(property.payment_instructions||'').split(/\r?\n/).find((line:string)=>/^Property email:/i.test(line.trim()));
      const destination=emailLine?.slice(emailLine.indexOf(':')+1).trim()||'';
      let emailStatus='Not configured';
      if(destination&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destination))try{
        let key=Deno.env.get('BREVO_API_KEY'),sender=Deno.env.get('RESET_EMAIL_FROM');
        if(!key||!sender){const c=unwrap(await db.rpc('nesthub_email_configuration')) as Record<string,string>;key=key||c.nesthub_brevo_api_key;sender=sender||c.nesthub_reset_email_from;}
        if(key&&sender){const response=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':key,'Content-Type':'application/json'},body:JSON.stringify({sender:{name:'NestHub · '+property.name,email:sender},to:[{email:destination}],subject:`Move-out notice received · ${property.name}`,textContent:`${user.full_name} submitted a move-out notice in NestHub. Intended date: ${intended}.\n\n${note}\n\nReview it in the property workspace.`}),signal:AbortSignal.timeout(12000)});const sent=await response.json().catch(()=>({}));emailStatus=response.ok&&sent.messageId?'Accepted':'Failed';}else emailStatus='Not configured';
      }catch{emailStatus='Failed';}
      unwrap(await db.from('tenant_move_out_notices').update({email_status:emailStatus}).eq('id',notice.id));
      unwrap(await db.from('property_conversations').insert({property_id:assignment.property_id,author_id:user.id,recipient_id:user.id,channel:'Private',body:`Move-out notice submitted for ${intended}. Management can review it in NestHub.`}));
      return {message:emailStatus==='Accepted'?'Notice saved in NestHub and email accepted by the property email provider.':'Notice saved in NestHub for management review.',emailStatus};
    }
    if(path==='/api/move-out-notices/review'&&req.method==='POST'){
      check(['owner','manager'].includes(user.role),'Property management access required.',403);
      const id=uuid(body.id),notice=unwrap(await db.from('tenant_move_out_notices').select('id,property_id').eq('id',id).maybeSingle());
      check(notice,'Notice not found.',404);await ownedProperty(user,notice.property_id);
      unwrap(await db.from('tenant_move_out_notices').update({status:'Reviewed',reviewed_at:new Date().toISOString(),reviewed_by:user.id}).eq('id',id));
      return {message:'Move-out notice marked reviewed.'};
    }
    if(path==='/api/repairs/photo/delete' && req.method==='POST') {
      const objectPath=unwrap(await db.rpc('remove_draft_repair_photo',{p_actor:user.id,p_photo:uuid(body.id)}));
      const removed=await db.storage.from('repair-photos').remove([objectPath]);
      if(removed.error)console.error('Orphan draft photo requires storage cleanup');
      return {message:'Draft photo removed.'};
    }
    if(path==='/api/repairs/photo' && req.method==='POST') {
      const repairId=uuid(body.repairId), mime=String(body.mime);
      check(['Before','After'].includes(String(body.stage||'Before')),'Choose before or after.');
      check(['image/jpeg','image/png','image/webp'].includes(mime),'Use a JPEG, PNG or WebP image.');
      check(typeof body.image==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(body.image),'Invalid image.');
      let bytes:Uint8Array;try{bytes=Uint8Array.from(atob(body.image),c=>c.charCodeAt(0));}catch{throw new HttpError(400,'Invalid image.');}
      check(bytes.length>12&&bytes.length<=3145728,'Photos must be under 3 MB.');
      const valid=mime==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:mime==='image/png'?[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v):new TextDecoder().decode(bytes.slice(0,4))==='RIFF'&&new TextDecoder().decode(bytes.slice(8,12))==='WEBP';
      check(valid,'The file does not match its image type.');
      const path=`${repairId}/${crypto.randomUUID()}.${mime==='image/jpeg'?'jpg':mime==='image/png'?'png':'webp'}`;
      const photoId=unwrap(await db.rpc('reserve_repair_photo',{p_actor:user.id,p_repair:repairId,p_path:path,p_caption:typeof body.caption==='string'?body.caption.slice(0,200):''}));
      const upload=await db.storage.from('repair-photos').upload(path,bytes,{contentType:mime,upsert:false});
      if(upload.error){unwrap(await db.from('repair_photos').delete().eq('id',photoId));throw new HttpError(500,'Photo upload failed. Please try again.');}
      check(['Before','After'].includes(String(body.stage||'Before')),'Choose before or after.');
      const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes).buffer))].map(v=>v.toString(16).padStart(2,'0')).join('');
      unwrap(await db.from('repair_photos').update({stage:body.stage||'Before',content_hash:hash,ready:true}).eq('id',photoId));
      return {message:'Evidence saved with its upload time and integrity hash.'};
    }
    if(path==='/api/users/edit' && req.method==='POST') {
      check(['owner','manager'].includes(user.role),'Management access required.',403);
      const phone=typeof body.phone==='string'?body.phone.trim():'';
      check(phone.length<=30&&(!phone||/^\+?[0-9 ()-]{7,30}$/.test(phone)),'Enter a valid phone number.');
      unwrap(await db.rpc('edit_tenant_contact',{p_actor:user.id,p_tenant:uuid(body.id),p_name:text(body.fullName,'Full name'),p_email:email(body.email),p_phone:phone}));
      return {message:'Tenant details updated.'};
    }
  if(path === '/api/operations/action' && req.method === 'POST') {
    const action=text(body.action,'Action',40);
    check(body.data && typeof body.data==='object' && !Array.isArray(body.data),'Invalid action details.');
    const data=body.data as Record<string,unknown>;
    if(action==='message')check(data.channel==='Staff'&&user.role!=='tenant','Use Community for resident chat or Communications for email and SMS.',409);
    if(action==='remind')check(false,'Send rent reminders through Communications by email or SMS.',409);
    if(action==='rent')check(['owner','manager'].includes(user.role),'Only property management can generate rent bills.',403);
    uuid(data.propertyId);
    for(const [key,value] of Object.entries(data)) check(key.length<=60 && (typeof value==='string'||typeof value==='number') && String(value).length<=3000,'Invalid field value.');
    for(const key of ['description','supplier','title','body','reference']) if(key in data) text(data[key],key,3000);
    for(const key of ['dueOn','paidOn']) if(key in data) check(/^\d{4}-\d{2}-\d{2}$/.test(String(data[key]))&&!Number.isNaN(Date.parse(String(data[key]))),'Enter a valid date.');
    if('amount' in data)check(Number.isFinite(Number(data.amount))&&Number(data.amount)>0&&Number(data.amount)<=9999999999.99,'Enter a positive amount.');
    if(action==='credit-note')return unwrap(await db.rpc('issue_rental_credit_note',{p_actor:user.id,p_property:uuid(data.propertyId),p_charge:uuid(data.chargeId),p_amount:Number(data.amount),p_reason:text(data.reason,'Reason',2000)}));
    return unwrap(await db.rpc('rental_action',{p_actor:user.id,p_action:action,p_data:data}));
  }
  if(path === '/api/operations' && req.method === 'GET') {
    const owner=user.role==='owner',tenant=user.role==='tenant',maintenance=user.role==='maintenance';
    // Applying credits locks wallet rows. Do it for initial loads / explicit
    // refreshes, never for the tenant portal's frequent background polls.
    if(tenant&&url.searchParams.get('applyCredits')==='1')unwrap(await db.rpc('apply_tenant_wallet_credits',{p_tenant:user.id}));
    const properties=unwrap(await (owner?db.from('properties').select('*').eq('owner_id',user.id):db.from('properties').select('*').eq('id',user.property_id||'00000000-0000-0000-0000-000000000000'))) || [];
    const ids=properties.map(p=>p.id);
    if(!tenant&&!maintenance&&ids.length){
      const rules=unwrap(await db.from('utility_billing_rules').select('*').in('property_id',ids).eq('active',true).eq('billing_mode','fixed'))||[];
      const month=new Date().toISOString().slice(0,7)+'-01';
      for(const rule of rules){const assignment=unwrap(await db.from('unit_assignments').select('id,due_day').eq('unit_id',rule.unit_id).eq('tenant_id',rule.tenant_id).is('ended_at',null).maybeSingle());if(!assignment)continue;const day=String(Math.min(28,Number(assignment.due_day)||1)).padStart(2,'0');unwrap(await db.from('rental_charges').upsert({property_id:rule.property_id,tenant_id:rule.tenant_id,assignment_id:assignment.id,kind:rule.utility_type,description:`Monthly ${rule.utility_type} · ${month.slice(0,7)}`,amount:rule.monthly_amount,due_on:`${month.slice(0,7)}-${day}`,period:month},{onConflict:'assignment_id,kind,period',ignoreDuplicates:true}));}
    }
    const mpesaIntegrations=ids.length?unwrap(await db.from('property_mpesa_integrations').select('property_id,enabled,environment').in('property_id',ids))||[]:[];
    const publicProperties=properties.map(p=>({...p,mpesa_configured:mpesaIntegrations.some(i=>i.property_id===p.id),mpesa_enabled:mpesaIntegrations.some(i=>i.property_id===p.id&&(i.enabled&&i.environment==='live'||i.environment==='sandbox')),mpesa_environment:mpesaIntegrations.find(i=>i.property_id===p.id)?.environment||null}));
    const empty={properties:publicProperties,units:[],people:[],assignments:[],charges:[],payments:[],creditNotes:[],expenses:[],messages:[],repairs:[],photos:[],propertyMedia:[],activity:[],walletCredits:[],moveOutNotices:[],self:publicUser(user)};
    if(!ids.length)return empty;
    async function list(table:string,select='*',filter?:[string,string]) {
      const out:Record<string,unknown>[]=[];
      for(let start=0;;start+=1000){let q=db.from(table).select(select).in('property_id',ids).order('id').range(start,start+999);if(filter)q=q.eq(filter[0],filter[1]);const rows=(unwrap(await q)||[]) as unknown as Record<string,unknown>[];out.push(...rows);if(rows.length<1000)break;}
      return out;
    }
    async function tenantMessages(){
      if(!tenant)return list('property_conversations');
      return unwrap(await db.from('property_conversations').select('*').in('property_id',ids).or(`channel.in.(Group,Announcements),and(channel.eq.Private,recipient_id.eq.${user.id})`).order('id'))||[];
    }
    const [units,people,assignments,charges,payments,creditNotes,expenses,messages,repairs,activity,settlements,billingRuns,workflowEvents,moveOutNotices,walletCredits,propertyMedia]=await Promise.all([
      list('workspace_records',maintenance?'id,title,property_id':'*',['category','units/inventory']),
        list('users',owner||user.role==='manager'?'id,full_name,role,property_id,email,phone,removed_at':'id,full_name,role,property_id'),
      maintenance?[]:list('unit_assignments','*',tenant?['tenant_id',user.id]:undefined),
      maintenance?[]:list('rental_charges','*',tenant?['tenant_id',user.id]:undefined),
      maintenance?[]:list('rental_payments','*',tenant?['tenant_id',user.id]:undefined),
      maintenance?[]:list('rental_credit_notes','*',tenant?['tenant_id',user.id]:undefined),
      tenant||maintenance?[]:list('property_expenses'),
        tenantMessages(),
      list('property_repairs','*',tenant?['tenant_id',user.id]:maintenance?['assigned_to',user.id]:undefined),
      tenant||maintenance?[]:list('property_activity'),
      maintenance?[]:list('deposit_settlements','*',tenant?['tenant_id',user.id]:undefined),
      owner?(unwrap(await db.from('billing_runs').select('*').in('property_id',ids).order('created_at',{ascending:false}).limit(30))||[]):[],
      owner?(unwrap(await db.from('workflow_events').select('*').in('property_id',ids).order('created_at',{ascending:false}).limit(100))||[]):[]
      ,tenant?unwrap(await db.from('tenant_move_out_notices').select('*').in('property_id',ids).eq('tenant_id',user.id).order('created_at',{ascending:false}).limit(20))||[]:owner||user.role==='manager'?unwrap(await db.from('tenant_move_out_notices').select('*').in('property_id',ids).order('created_at',{ascending:false}).limit(100))||[]:[]
      ,maintenance?[]:unwrap(await db.from('tenant_wallet_credits').select('id,property_id,tenant_id,amount,remaining,receipt,created_at').in('property_id',ids).match(tenant?{tenant_id:user.id}:{}) .gt('remaining',0).order('created_at',{ascending:false}).limit(500))||[]
      ,maintenance?[]:list('property_media')
    ]);
      const visiblePhotos=repairs.length?unwrap(await db.from('repair_photos').select('*').in('repair_id',repairs.map(r=>r.id)).eq('ready',true).order('id'))||[]:[];
      const signed=visiblePhotos.length?unwrap(await db.storage.from('repair-photos').createSignedUrls(visiblePhotos.map(p=>String(p.object_path)),900)):[];
      const visiblePropertyMedia=tenant?propertyMedia.filter((m:any)=>!m.unit_id||assignments.some((a:any)=>a.unit_id===m.unit_id)):propertyMedia;
      const mediaSigned=visiblePropertyMedia.length?unwrap(await db.storage.from('repair-photos').createSignedUrls(visiblePropertyMedia.map((m:any)=>String(m.object_path)),900)):[];
      return {...empty,units:tenant?units.filter(r=>assignments.some(a=>a.unit_id===r.id)):maintenance?units.filter(r=>repairs.some(a=>a.unit_id===r.id)):units,people:tenant?people.filter(p=>p.id===user.id||p.role!=='tenant'):maintenance?people.filter(p=>p.role!=='tenant'):people,
        assignments,charges,payments,creditNotes,expenses,settlements,billingRuns,workflowEvents,moveOutNotices,walletCredits,propertyMedia:visiblePropertyMedia.map((m:any)=>({...m,url:mediaSigned?.find((s:any)=>s.path===m.object_path)?.signedUrl||''})),messages:(tenant?messages.filter(m=>m.channel!=='Staff'&&(m.channel!=='Private'||m.recipient_id===user.id)):maintenance?messages.filter(m=>m.channel==='Staff'):messages).map(m=>({...m,author_name:people.find(p=>p.id===m.author_id)?.full_name||'Property team'})),repairs,photos:visiblePhotos.map(p=>({...p,url:signed?.find(s=>s.path===p.object_path)?.signedUrl||''})),activity};
  }
  if(path==='/api/properties/media'&&req.method==='POST'){
    check(['owner','manager'].includes(user.role),'Property management access required.',403);
    const propertyId=uuid(body.propertyId),property=await ownedProperty(user,propertyId);
    if(body.action==='delete'){
      const record=unwrap(await db.from('property_media').select('id,object_path').eq('id',uuid(body.id)).eq('property_id',property.id).maybeSingle());
      check(record,'Property photo not found.',404);
      unwrap(await db.from('property_media').delete().eq('id',record.id).eq('property_id',property.id));
      const removed=await db.storage.from('repair-photos').remove([record.object_path]);if(removed.error)console.error('Property media storage cleanup needed.');
      return {message:'Property photo removed.'};
    }
    const unitId=body.unitId?uuid(body.unitId):null;
    if(unitId)check(unwrap(await db.from('workspace_records').select('id').eq('id',unitId).eq('property_id',property.id).eq('category','units/inventory').maybeSingle()),'Choose a room in this property.',404);
    const encoded=String(body.image||''),match=encoded.match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    check(match,'Choose a JPEG, PNG or WebP photo.');
    const bytes=Uint8Array.from(atob(match[1]),c=>c.charCodeAt(0));check(bytes.length<=1700000,'This image is too large. Choose a smaller photo.');
    const path=`property-gallery/${property.id}/${unitId||'building'}/${crypto.randomUUID()}.jpg`;
    const saved=await db.storage.from('repair-photos').upload(path,bytes,{contentType:'image/jpeg',upsert:false});if(saved.error)throw new HttpError(500,'Could not save this property photo.');
    const rowResult=await db.from('property_media').insert({property_id:property.id,unit_id:unitId,object_path:path,caption:typeof body.caption==='string'?body.caption.trim().slice(0,120):'',created_by:user.id}).select('*').single();
    if(rowResult.error){await db.storage.from('repair-photos').remove([path]);throw rowResult.error;}
    return {message:'Property photo added.',photo:rowResult.data};
  }
  if (path.startsWith('/api/assignments')) {
    check(user.role === 'owner', 'Owner access required.', 403);
    if (path === '/api/assignments' && req.method === 'GET') {
      const result = [];
      for (let start = 0; ; start += 1000) {
        const rows = unwrap(await db.from('unit_assignments').select('*').eq('owner_id', user.id).order('created_at', { ascending: false }).order('id').range(start, start + 999)) || [];
        result.push(...rows);
        if (rows.length < 1000) break;
      }
      return result;
    }
    if (path === '/api/assignments/end' && req.method === 'POST') return unwrap(await db.rpc('finish_tenancy', { p_actor: user.id, p_assignment: uuid(body.id), p_notes:text(body.notes,'Move-out inspection notes',3000) }));
    if (path === '/api/assignments' && req.method === 'POST') {
      return unwrap(await db.rpc('assign_workspace_unit', { p_owner: user.id, p_unit: uuid(body.unitId), p_tenant: uuid(body.tenantId), ...tenancyTerms(body) }));
    }
  }
  if (path === '/api/workspace' || path === '/api/workspace/save') {
    check(user.role === 'owner', 'Owner access required.', 403);
    if (path === '/api/workspace' && req.method === 'GET') {
      const records = [];
      for (let start = 0; ; start += 1000) {
        const page = unwrap(await db.from('workspace_records').select('*').eq('owner_id', user.id).order('created_at', { ascending: false }).order('id').range(start, start + 999));
        records.push(...(page || []));
        if (!page || page.length < 1000) break;
      }
      return records;
    }
    if (path === '/api/workspace/save' && req.method === 'POST') {
      if (body.propertyId) await ownedProperty(user, body.propertyId);
      const category = text(body.category, 'Category', 80);
      check(/^[a-z]+\/[a-z-]+$/.test(category), 'Invalid category.');
      check(body.details && typeof body.details === 'object' && !Array.isArray(body.details), 'Invalid details.');
      check(Object.entries(body.details).every(([key, value]) => key.length <= 100 && typeof value === 'string' && value.length <= 3000), 'Details must be text values of at most 3000 characters.');
      const value = { property_id: body.propertyId || null, category, title: text(body.title, 'Title'), status: text(body.status, 'Status', 40), details: body.details, archived: body.archived === true, updated_at: new Date().toISOString() };
      if (body.id) {
        const saved = unwrap(await db.from('workspace_records').update(value).eq('id', uuid(body.id)).eq('owner_id', user.id).select('*').maybeSingle());
        check(saved, 'Record not found.', 404);
        return saved;
      }
      return unwrap(await db.from('workspace_records').insert({ ...value, owner_id: user.id }).select('*').single());
    }
  }
  if (path === '/api/auth/logout' && req.method === 'POST') {
    const token = req.headers.get('Authorization')!.slice(7);
    unwrap(await db.from('app_sessions').delete().eq('token_hash', await digest(token)));
    return { success: true };
  }
  if (path === '/api/properties/mine' && req.method === 'GET') {
    check(user.role === 'owner', 'Owner access required.', 403);
    return unwrap(await db.from('properties').select('*').eq('owner_id', user.id).order('created_at'));
  }
  if (path === '/api/properties' && req.method === 'POST') {
    check(user.role === 'owner', 'Owner access required.', 403);
    const ownershipMode=body.ownershipMode==='agency'?'agency':'individual';
    if(ownershipMode==='agency')check(typeof body.agencyName==='string'&&body.agencyName.trim().length>1,'Enter the managing agency name.');
    if(ownershipMode==='individual')check(typeof body.landlordName==='string'&&body.landlordName.trim().length>1,'Enter the property owner name.');
    return unwrap(await db.from('properties').insert({
      owner_id:user.id,name:text(body.name,'Property name'),address:body.address?text(body.address,'Address'):null,
      property_email:body.propertyEmail?text(body.propertyEmail,'Property email'):null,ownership_mode:ownershipMode,
      landlord_name:body.landlordName?text(body.landlordName,'Owner name'):null,landlord_email:body.landlordEmail?text(body.landlordEmail,'Owner email'):null,
      agency_name:body.agencyName?text(body.agencyName,'Agency name'):null,agency_email:body.agencyEmail?text(body.agencyEmail,'Agency email'):null,
      agency_phone:body.agencyPhone?text(body.agencyPhone,'Agency phone'):null,setup_complete:true,
    }).select('*').single());
  }
  if(path==='/api/properties/profile'&&req.method==='PATCH'){
    check(user.role==='owner','Only the property owner can edit its profile.',403);
    const property=await ownedProperty(user,body.propertyId),ownershipMode=body.ownershipMode==='agency'?'agency':'individual';
    if(ownershipMode==='agency')check(typeof body.agencyName==='string'&&body.agencyName.trim().length>1,'Enter the managing agency name.');
    if(ownershipMode==='individual')check(typeof body.landlordName==='string'&&body.landlordName.trim().length>1,'Enter the property owner name.');
    return unwrap(await db.from('properties').update({
      name:text(body.name,'Property name'),address:body.address?text(body.address,'Address'):null,
      property_email:body.propertyEmail?text(body.propertyEmail,'Property email'):null,ownership_mode:ownershipMode,
      landlord_name:body.landlordName?text(body.landlordName,'Owner name'):null,landlord_email:body.landlordEmail?text(body.landlordEmail,'Owner email'):null,
      agency_name:body.agencyName?text(body.agencyName,'Agency name'):null,agency_email:body.agencyEmail?text(body.agencyEmail,'Agency email'):null,
      agency_phone:body.agencyPhone?text(body.agencyPhone,'Agency phone'):null,setup_complete:true,
    }).eq('id',property.id).select('*').single());
  }
  if (path === '/api/users') {
    if (req.method === 'DELETE') {
      check(user.role === 'owner', 'Only the property owner can remove staff.', 403);
      const propertyId = uuid(body.propertyId);
      await ownedProperty(user, propertyId);
      const staffId = uuid(body.userId);
      return unwrap(await db.rpc('remove_property_staff', {
        p_owner: user.id,
        p_property: propertyId,
        p_staff: staffId,
      }));
    }
    check(['owner','manager'].includes(user.role), 'Owner or reception access required.', 403);
    const propertyId = user.role === 'manager' ? user.property_id : req.method === 'GET' ? url.searchParams.get('propertyId') : body.propertyId;
    if (req.method === 'GET' && !propertyId) return [];
    await ownedProperty(user, propertyId);
    if (req.method === 'GET') return (unwrap(await db.from('users').select('id,full_name,email,role,property_id,removed_at').eq('property_id', propertyId).is('removed_at', null)) || []).map(publicUser);
    if (req.method === 'POST') {
      check(['tenant','manager','maintenance'].includes(String(body.role)), 'Choose a tenant, reception or maintenance role.');
      check(user.role === 'owner' || body.role === 'tenant', 'Reception can create tenant accounts only.', 403);
      const initialPassword=password(body.password);
      check(initialPassword.length>=8,'Use at least eight characters.');
      if (body.unitId) {
        check(user.role === 'owner' && body.role === 'tenant', 'Only an owner can create a tenant with a unit assignment.', 403);
        const terms = tenancyTerms(body);
        const created = unwrap(await db.rpc('create_tenant_with_unit', {
          p_owner: user.id, p_property: propertyId, p_name: text(body.fullName,'Full name'),
          p_email: email(body.email), p_password_hash: await bcrypt.hash(initialPassword, 10),
          p_unit: uuid(body.unitId), ...terms,
        }));
        return publicUser(created);
      }
      const created = unwrap(await db.from('users').insert({ full_name: text(body.fullName,'Full name'), email: email(body.email), password_hash: await bcrypt.hash(initialPassword, 10), role: body.role, property_id: propertyId, unit_label: body.role === 'tenant' && body.unitLabel ? text(body.unitLabel,'Unit label') : null }).select('*').single());
      return publicUser(created);
    }
  }
  throw new HttpError(404, 'Endpoint not found.');
}

Deno.serve(async req => {
  const origin = req.headers.get('Origin') || '';
  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin' });
  if (origins.has(origin)) headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Allow-Headers', 'authorization,content-type,apikey,x-client-info');
  headers.set('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
  if (origin && !origins.has(origin)) return new Response(JSON.stringify({ error: 'Origin not allowed.' }), { status: 403, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  try { return new Response(JSON.stringify(await handle(req)), { headers }); }
  catch (error) {
    const known = error instanceof HttpError;
    if (!known) console.error('Unexpected API error', error instanceof Error ? error.name : 'unknown');
    return new Response(JSON.stringify({ error: known ? error.message : 'Something went wrong. Please try again.' }), { status: known ? error.status : 500, headers });
  }
});
