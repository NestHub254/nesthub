import {useEffect,useState} from 'react';
import {Link2,Smartphone,Landmark,Mail,ShieldAlert,LockKeyhole} from 'lucide-react';
import {Field} from './ActionForm.jsx';
import {emptyPaymentDetails,parsePaymentDetails,serializePaymentDetails,visiblePaymentMethods} from './paymentIntegrations.js';

export default function IntegrationsView({property,doAction,busy,api}){
 const [form,setForm]=useState(()=>parsePaymentDetails(property?.payment_instructions||''));
 const [error,setError]=useState(''),[integrationError,setIntegrationError]=useState(''),[integrationMessage,setIntegrationMessage]=useState(''),[integrationStatus,setIntegrationStatus]=useState(null),[savingIntegration,setSavingIntegration]=useState(false);
 const [mpesa,setMpesa]=useState({consumerKey:'',consumerSecret:'',shortcode:'',passkey:'',environment:'sandbox',transactionType:'CustomerPayBillOnline',enabled:false});
 useEffect(()=>{setForm(parsePaymentDetails(property?.payment_instructions||''));},[property?.id,property?.payment_instructions]);
 useEffect(()=>{let active=true;if(property?.id)api('/api/integrations/mpesa?propertyId='+encodeURIComponent(property.id)).then(s=>{if(active)setIntegrationStatus(s);}).catch(()=>{if(active)setIntegrationStatus(null);});return()=>{active=false;};},[property?.id]);
 const set=(key,value)=>setForm(current=>({...current,[key]:value}));
 const toggle=key=>setForm(current=>({...current,show:{...current.show,[key]:!current.show[key]}}));
 async function save(e){
  e.preventDefault();setError('');
  const text=serializePaymentDetails(form);
  if(!text.trim()){setError('Add at least one payment method or a note before saving.');return;}
  const ok=await doAction('instructions',{instructions:text});
  if(!ok)setError('Could not save payment details.');
 }
 if(!property)return null;
 return <form className="op-integrations" onSubmit={save}>
  <div className="op-money-intro"><Link2 size={32}/><div><h2>Property integrations</h2><p>Configure the payment details and collection options for this property. M-Pesa credentials are sent to NestHub’s server and stored encrypted in Supabase Vault.</p></div></div>
  <section className="op-panel"><header><h2><Mail size={16}/> Property contact</h2></header><div className="op-integrations-body">
   <Field label="Property email"><input value={form.email} onChange={e=>set('email',e.target.value)} type="email" maxLength={255} placeholder="accounts@yourbuilding.co.ke"/></Field>
  </div></section>
  <section className="op-panel"><header><h2><Smartphone size={16}/> M-Pesa details to display</h2><span>Shown only if enabled</span></header><div className="op-integrations-body">
   <label className="op-confirm"><input type="checkbox" checked={form.show.paybill} onChange={()=>toggle('paybill')}/> Show Paybill on the tenant portal</label>
   <div className="op-form-grid"><Field label="Paybill number"><input value={form.paybill} onChange={e=>set('paybill',e.target.value)} inputMode="numeric" maxLength={20}/></Field><Field label="Account / reference format"><input value={form.paybillAccount} onChange={e=>set('paybillAccount',e.target.value)} maxLength={80} placeholder="e.g. House number"/></Field></div>
   <label className="op-confirm"><input type="checkbox" checked={form.show.till} onChange={()=>toggle('till')}/> Show Till</label>
   <Field label="Till number"><input value={form.till} onChange={e=>set('till',e.target.value)} inputMode="numeric" maxLength={20}/></Field>
   <label className="op-confirm"><input type="checkbox" checked={form.show.pochi} onChange={()=>toggle('pochi')}/> Show Pochi la Biashara</label>
   <Field label="Pochi number"><input value={form.pochi} onChange={e=>set('pochi',e.target.value)} maxLength={30}/></Field>
   <label className="op-confirm"><input type="checkbox" checked={form.show.send} onChange={()=>toggle('send')}/> Show send-money number</label>
   <Field label="Send money (phone)"><input value={form.send} onChange={e=>set('send',e.target.value)} maxLength={30} placeholder="07xx"/></Field>
  </div></section>
  <section className="op-panel"><header><h2><Landmark size={16}/> Bank details to display</h2></header><div className="op-integrations-body">
   <label className="op-confirm"><input type="checkbox" checked={form.show.bank} onChange={()=>toggle('bank')}/> Show bank details on the tenant portal</label>
   <div className="op-form-grid"><Field label="Bank name"><input value={form.bankName} onChange={e=>set('bankName',e.target.value)} maxLength={80}/></Field><Field label="Branch"><input value={form.bankBranch} onChange={e=>set('bankBranch',e.target.value)} maxLength={80}/></Field><Field label="Account name"><input value={form.bankAccountName} onChange={e=>set('bankAccountName',e.target.value)} maxLength={120}/></Field><Field label="Account number"><input value={form.bankAccountNumber} onChange={e=>set('bankAccountNumber',e.target.value)} maxLength={40}/></Field></div>
   <Field label="Extra notes for tenants"><textarea rows={4} maxLength={800} value={form.notes} onChange={e=>set('notes',e.target.value)} placeholder="e.g. Use your unit number as the reference."/></Field>
  </div></section>
  <section className="op-panel"><header><h2><LockKeyhole size={16}/> Safaricom Daraja · STK Push</h2><span>{integrationStatus?.enabled?'Live collection enabled':integrationStatus?.configured?'Credentials saved':'Not configured'}</span></header><div className="op-integrations-body">
   <p className="op-help">Enter the Daraja app’s Consumer Key, Consumer Secret, shortcode, and Lipa Na M-Pesa passkey. Secrets are stored server-side and never sent back to this page. Sandbox prompts do not move real money. Live collection requires a Safaricom-approved production app and the callback URL below registered in Daraja.</p>
   <div className="op-form-grid"><Field label="Environment"><select value={mpesa.environment} onChange={e=>setMpesa({...mpesa,environment:e.target.value})}><option value="sandbox">Sandbox</option><option value="live">Live</option></select></Field><Field label="Shortcode type"><select value={mpesa.transactionType} onChange={e=>setMpesa({...mpesa,transactionType:e.target.value})}><option value="CustomerPayBillOnline">Paybill</option><option value="CustomerBuyGoodsOnline">Buy Goods / Till</option></select></Field><Field label="Shortcode"><input inputMode="numeric" autoComplete="off" value={mpesa.shortcode} onChange={e=>setMpesa({...mpesa,shortcode:e.target.value})} placeholder={integrationStatus?.configured?'Saved · enter again to replace':''}/></Field><Field label="Consumer key"><input autoComplete="off" value={mpesa.consumerKey} onChange={e=>setMpesa({...mpesa,consumerKey:e.target.value})}/></Field><Field label="Consumer secret"><input type="password" autoComplete="new-password" value={mpesa.consumerSecret} onChange={e=>setMpesa({...mpesa,consumerSecret:e.target.value})}/></Field><Field label="Lipa Na M-Pesa passkey"><input type="password" autoComplete="new-password" value={mpesa.passkey} onChange={e=>setMpesa({...mpesa,passkey:e.target.value})}/></Field></div>
   {integrationStatus?.callbackUrl&&<Field label="Register this callback URL in Daraja"><input readOnly value={integrationStatus.callbackUrl} onFocus={e=>e.target.select()}/></Field>}
   <label className="op-confirm"><input type="checkbox" checked={mpesa.enabled} onChange={e=>setMpesa({...mpesa,enabled:e.target.checked})}/> Enable live STK collection for this property</label>
   {integrationError&&<p className="op-error" role="alert">{integrationError}</p>}{integrationMessage&&<p className="op-notice" role="status">{integrationMessage}</p>}
   <button type="button" className="op-btn primary" disabled={savingIntegration||busy} onClick={async()=>{setIntegrationError('');setIntegrationMessage('');setSavingIntegration(true);try{if(!mpesa.consumerKey||!mpesa.consumerSecret||!mpesa.shortcode||!mpesa.passkey)throw new Error('Enter all four Daraja credentials to save or replace them.');const result=await api('/api/integrations/mpesa',{method:'POST',body:JSON.stringify({propertyId:property.id,credentials:mpesa,environment:mpesa.environment,transactionType:mpesa.transactionType,enabled:mpesa.enabled})});setIntegrationMessage(result.message);setMpesa({...mpesa,consumerKey:'',consumerSecret:'',shortcode:'',passkey:''});setIntegrationStatus(await api('/api/integrations/mpesa?propertyId='+encodeURIComponent(property.id)));}catch(e){setIntegrationError(e.message);}finally{setSavingIntegration(false);}}}>{savingIntegration?'Saving encrypted credentials…':'Save Daraja integration'}</button>
  </div></section>
  {error&&<p className="op-error" role="alert">{error}</p>}
  <div className="op-section-actions"><button className="op-btn primary" disabled={busy}>{busy?'Saving…':'Save tenant payment methods'}</button><button className="op-btn" type="button" disabled={busy} onClick={()=>setForm(parsePaymentDetails(property.payment_instructions||'')||emptyPaymentDetails)}>Reset</button></div>
 </form>;
}

export function PaymentMethodCards({property}){
 const {cards,fallback,details}=visiblePaymentMethods(property);
 if(fallback&&!details.notes&&!property?.payment_instructions)return <div className="op-instructions"><h3>Where to pay</h3><p>Your owner has not added payment details yet. Contact your property team before paying.</p></div>;
 return <div className="op-pay-methods">{cards.map(card=><article key={card.id}><h3>{card.title}</h3>{card.lines.map(line=><p key={line}>{line}</p>)}</article>)}</div>;
}
