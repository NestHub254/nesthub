import {money} from './helpers.js';

const pdfSafe=value=>String(value??'').normalize('NFKD').replace(/[^\x20-\x7E]/g,'?').replace(/[\\()]/g,'\\$&');

function makePdf(lines){
 const wrapped=lines.flatMap(([text,size,bold])=>{
  if(!text)return [[text,size,bold]];
  const limit=size>=20?48:size>=15?64:size>=11?78:100,words=String(text).split(/\s+/),out=[];let line='';
  for(const word of words){if(line&&`${line} ${word}`.length>limit){out.push([line,size,bold]);line=word;}else line=line?`${line} ${word}`:word;}
  if(line)out.push([line,size,bold]);return out;
 });
 const commands=['BT'];let y=738;
 for(const [text,size,bold] of wrapped){
  commands.push(`/F${bold?2:1} ${size} Tf`);
  commands.push(`1 0 0 1 54 ${y} Tm (${pdfSafe(text)}) Tj`);y-=size>=20?38:26;
 }
 commands.push('ET');
 const stream=commands.join('\n');
 const objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
 ];
 let pdf='%PDF-1.4\n%NestHub\n';const offsets=[0];
 objects.forEach((object,index)=>{offsets.push(pdf.length);pdf+=`${index+1} 0 obj\n${object}\nendobj\n`;});
 const xref=pdf.length;pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
 for(const offset of offsets.slice(1))pdf+=`${String(offset).padStart(10,'0')} 00000 n \n`;
 pdf+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
 return pdf;
}

export function downloadReceipt(payment,property,tenantName,description){
 const confirmed=payment.status==='Confirmed';
 const title=confirmed?'Payment receipt':'Payment submission acknowledgement';
 const lines=[
  ['NestHub',24,true],
  [title,18,true],
  [money(payment.amount),24,true],
  [confirmed?'CONFIRMED BY PROPERTY MANAGEMENT':'PENDING MANAGEMENT CONFIRMATION - NOT PROOF OF PAYMENT',11,true],
  ['',10,false],
  [`${confirmed?'Receipt':'Submission'}: NH-${String(payment.id).toUpperCase()}`,11,false],
  [`Property: ${property.name}`,11,false],
  [`Tenant: ${tenantName}`,11,false],
  [`For: ${description}`,11,false],
  [`Payment method: ${payment.method}`,11,false],
  [`Transaction reference: ${payment.reference}`,11,false],
  [`Paid on: ${payment.paid_on}`,11,false],
  ['',10,false],
  [confirmed?'This receipt acknowledges a payment recorded and confirmed by your property team. It is not a tax invoice.':'This acknowledges a submitted reference only. NestHub did not collect money; your balance is unchanged until management confirms payment.',9,false]
 ];
 const blob=new Blob([makePdf(lines)],{type:'application/pdf'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=`NestHub-${confirmed?'receipt':'pending-submission'}-${String(payment.id).slice(0,8)}.pdf`;a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
