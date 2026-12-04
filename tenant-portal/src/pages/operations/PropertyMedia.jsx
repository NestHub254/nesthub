import {useMemo,useState} from 'react';
import {Camera,ImagePlus,Trash2} from 'lucide-react';

async function compressPhoto(file){
 const bitmap=await createImageBitmap(file),scale=Math.min(1,1500/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
 canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Could not process this image.')),'image/jpeg',.78));
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(blob);});
}

export default function PropertyMedia({items=[],property,unitId=null,api,onRefresh,canManage=false}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const photos=useMemo(()=>items.filter(x=>(x.unit_id||null)===(unitId||null)),[items,unitId]);
 async function upload(event){
  event.preventDefault();const form=event.currentTarget,file=form.elements.photo.files?.[0];if(!file)return;
  setBusy(true);setError('');try{const image=await compressPhoto(file);await api('/api/properties/media',{method:'POST',body:JSON.stringify({propertyId:property.id,unitId:unitId||null,caption:form.elements.caption.value,image})});form.reset();await onRefresh?.();}
  catch(e){setError(e.message||'Could not upload this photo.');}finally{setBusy(false);}
 }
 async function remove(photo){if(!window.confirm('Remove this property photo?'))return;setBusy(true);setError('');try{await api('/api/properties/media',{method:'POST',body:JSON.stringify({action:'delete',propertyId:property.id,id:photo.id})});await onRefresh?.();}catch(e){setError(e.message||'Could not remove this photo.');}finally{setBusy(false);}}
 return <section className="op-property-media"><header><div><h3>{unitId?'Room photos':'Property photos'}</h3><p>{unitId?'Show residents what this home looks like.':'A quick visual guide to the building.'}</p></div>{canManage&&<span><Camera size={15}/> Camera or gallery</span>}</header>
  {photos.length?<div className="op-property-gallery">{photos.map(photo=><figure key={photo.id}><a href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt={photo.caption||'Property photo'} loading="lazy"/></a><figcaption>{photo.caption||'Property photo'}{canManage&&<button type="button" aria-label="Remove photo" disabled={busy} onClick={()=>remove(photo)}><Trash2 size={14}/></button>}</figcaption></figure>)}</div>:<p className="op-property-empty">{canManage?'Add photos so residents can preview the building and their home.':'Photos for this property will appear here.'}</p>}
  {canManage&&<form className="op-property-photo-form" onSubmit={upload}><label>Choose or take a photo<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required/></label><label>Room / photo label<input name="caption" maxLength={120} placeholder={unitId?'Kitchen, bedroom, living room…':'Lobby, exterior, shared garden…'}/></label><button className="op-btn" disabled={busy}><ImagePlus size={15}/>{busy?'Saving photo…':'Add photo'}</button></form>}
  {error&&<p className="op-error" role="alert">{error}</p>}
 </section>;
}
