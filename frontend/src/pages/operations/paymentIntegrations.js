export const emptyPaymentDetails={
 email:'',paybill:'',paybillAccount:'',till:'',pochi:'',send:'',
 bankName:'',bankAccountName:'',bankAccountNumber:'',bankBranch:'',
 show:{paybill:true,till:true,pochi:true,send:true,bank:true},
 notes:''
};

const LABELS={
 email:'Property email',paybill:'Paybill',paybillAccount:'Paybill account',
 till:'Till',pochi:'Pochi la Biashara',send:'Send money',
 bankName:'Bank name',bankAccountName:'Bank account name',
 bankAccountNumber:'Bank account number',bankBranch:'Bank branch',notes:'Notes'
};

function lineValue(lines,label){
 const prefix=label.toLowerCase()+':';
 const found=lines.find(l=>l.trim().toLowerCase().startsWith(prefix));
 return found?found.trim().slice(label.length+1).trim():'';
}

export function parsePaymentDetails(text=''){
 const raw=String(text||'');
 if(!raw.trim())return {...emptyPaymentDetails,show:{paybill:false,till:false,pochi:false,send:false,bank:false}};
 const lines=raw.split(/\r?\n/);
 const labelled=lines.some(l=>/^(property email|paybill|till|pochi la biashara|send money|bank name):/i.test(l.trim()));
 if(!labelled)return {...emptyPaymentDetails,notes:raw,show:{paybill:true,till:true,pochi:true,send:true,bank:true}};
 const shown=lineValue(lines,'Show on tenant portal').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
 const show=shown.length?{paybill:shown.includes('paybill'),till:shown.includes('till'),pochi:shown.includes('pochi'),send:shown.includes('send'),bank:shown.includes('bank')}:{...emptyPaymentDetails.show};
 return {
  email:lineValue(lines,LABELS.email),
  paybill:lineValue(lines,LABELS.paybill),
  paybillAccount:lineValue(lines,LABELS.paybillAccount),
  till:lineValue(lines,LABELS.till),
  pochi:lineValue(lines,LABELS.pochi),
  send:lineValue(lines,LABELS.send),
  bankName:lineValue(lines,LABELS.bankName),
  bankAccountName:lineValue(lines,LABELS.bankAccountName),
  bankAccountNumber:lineValue(lines,LABELS.bankAccountNumber),
  bankBranch:lineValue(lines,LABELS.bankBranch),
  show,
  notes:lineValue(lines,LABELS.notes)
 };
}

export function serializePaymentDetails(d){
 const shown=Object.entries(d.show||{}).filter(([,on])=>on).map(([k])=>k).join(', ');
 const rows=[
  ['Property email',d.email],['Paybill',d.paybill],['Paybill account',d.paybillAccount],
  ['Till',d.till],['Pochi la Biashara',d.pochi],['Send money',d.send],
  ['Bank name',d.bankName],['Bank account name',d.bankAccountName],
  ['Bank account number',d.bankAccountNumber],['Bank branch',d.bankBranch],
  ['Show on tenant portal',shown],['Notes',d.notes]
 ].filter(([,v])=>String(v||'').trim());
 return rows.map(([k,v])=>`${k}: ${String(v).trim()}`).join('\n').slice(0,3000);
}

export function visiblePaymentMethods(property){
 const d=parsePaymentDetails(property?.payment_instructions||'');
 const cards=[];
 if(d.show.paybill&&d.paybill)cards.push({id:'paybill',method:'M-Pesa',title:'M-Pesa Paybill',lines:[`Paybill ${d.paybill}`,d.paybillAccount?`Account: ${d.paybillAccount}`:null].filter(Boolean)});
 if(d.show.till&&d.till)cards.push({id:'till',method:'M-Pesa',title:'M-Pesa Till',lines:[`Till ${d.till}`]});
 if(d.show.pochi&&d.pochi)cards.push({id:'pochi',method:'M-Pesa',title:'Pochi la Biashara',lines:[d.pochi]});
 if(d.show.send&&d.send)cards.push({id:'send',method:'M-Pesa',title:'Send money',lines:[d.send]});
 if(d.show.bank&&(d.bankAccountNumber||d.bankName))cards.push({id:'bank',method:'Bank transfer',title:d.bankName||'Bank transfer',lines:[d.bankAccountName,d.bankAccountNumber,d.bankBranch].filter(Boolean)});
 if(d.email)cards.push({id:'email',method:null,title:'Property email',lines:[d.email],displayOnly:true});
 if(!cards.filter(c=>c.method).length&&(d.notes||property?.payment_instructions))cards.push({id:'notes',method:'M-Pesa',title:'How to pay',lines:[d.notes||property.payment_instructions]});
 return {details:d,cards,fallback:!cards.filter(c=>c.method).length};
}

export function itemizedDue(charges,balance,creditTotal=()=>0){
 const groups={Rent:0,Water:0,Electricity:0,Garbage:0,Deposit:0,Other:0};
 for(const c of charges){
  const due=balance(c);
  if(due<=0)continue;
  const kind=c.kind==='Rent'||c.kind==='Water'||c.kind==='Electricity'||c.kind==='Deposit'?c.kind:/garbage|waste/i.test(c.description||'')?'Garbage':'Other';
  groups[kind]+=due;
 }
 const credits=charges.reduce((n,c)=>n+Number(creditTotal(c)||0),0);
 const rows=Object.entries(groups).filter(([,v])=>v>0).map(([label,amount])=>({label,amount}));
 const total=rows.reduce((n,r)=>n+r.amount,0);
 return {rows,credits,total};
}
