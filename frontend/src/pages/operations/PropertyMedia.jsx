import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, ImagePlus, Star, Trash2, X } from 'lucide-react';

async function compressPhoto(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1500 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not process this image.')), 'image/jpeg', .78));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export default function PropertyMedia({ items = [], property, unitId = null, unit = null, api, onRefresh, canManage = false, canSelectCover = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [viewingIndex, setViewingIndex] = useState(null);
  const viewerRef = useRef(null);
  const photos = useMemo(() => items.filter(x => (x.unit_id || null) === (unitId || null)), [items, unitId]);
  const coverPhotoId = unit?.details?.['Cover photo ID'] || photos[0]?.id || '';
  const viewingPhoto = viewingIndex === null ? null : photos[viewingIndex];

  useEffect(() => {
    if (viewingIndex !== null) viewerRef.current?.focus();
  }, [viewingIndex]);

  function moveViewer(direction) {
    setViewingIndex(index => (index + direction + photos.length) % photos.length);
  }

  async function upload(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = form.elements.photo.files?.[0];
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const image = await compressPhoto(file);
      await api('/api/properties/media', {
        method: 'POST',
        body: JSON.stringify({ propertyId: property.id, unitId: unitId || null, caption: form.elements.caption.value, image }),
      });
      form.reset();
      await onRefresh?.();
    } catch (e) {
      setError(e.message || 'Could not upload this photo.');
    } finally {
      setBusy(false);
    }
  }

  async function setCover(photo) {
    if (!unit || !canSelectCover) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/workspace/save', {
        method: 'POST',
        body: JSON.stringify({
          propertyId: property.id,
          id: unit.id,
          category: unit.category,
          title: unit.title,
          status: unit.status,
          details: { ...unit.details, 'Cover photo ID': photo.id },
        }),
      });
      await onRefresh?.();
    } catch (e) {
      setError(e.message || 'Could not set this unit cover photo.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(photo) {
    if (!window.confirm('Remove this property photo?')) return;
    setBusy(true);
    setError('');
    setViewingIndex(null);
    try {
      await api('/api/properties/media', {
        method: 'POST',
        body: JSON.stringify({ action: 'delete', propertyId: property.id, id: photo.id }),
      });
      if (unit && canSelectCover && coverPhotoId === photo.id) {
        const replacement = photos.find(item => item.id !== photo.id);
        await api('/api/workspace/save', {
          method: 'POST',
          body: JSON.stringify({
            propertyId: property.id,
            id: unit.id,
            category: unit.category,
            title: unit.title,
            status: unit.status,
            details: { ...unit.details, 'Cover photo ID': replacement?.id || '' },
          }),
        });
      }
      await onRefresh?.();
    } catch (e) {
      setError(e.message || 'Could not remove this photo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="op-property-media">
      <header>
        <div>
          <h3>{unitId ? 'Room photos' : 'Property photos'}</h3>
          <p>{unitId ? 'Show residents what this home looks like.' : 'A quick visual guide to the building.'}</p>
        </div>
        {canManage && <span><Camera size={15} /> Camera or gallery</span>}
      </header>

      {photos.length ? (
        <div className="op-property-gallery">
          {photos.map((photo, index) => (
            <figure key={photo.id}>
              <button type="button" className="op-property-photo-open" onClick={() => setViewingIndex(index)} aria-label={`View ${photo.caption || `photo ${index + 1}`} in gallery`}>
                <img src={photo.url} alt={photo.caption || 'Property photo'} loading="lazy" />
              </button>
              <figcaption>
                <span>{photo.caption || 'Property photo'}{photo.id === coverPhotoId && <small className="op-photo-cover-label">Unit cover</small>}</span>
                {canManage && <span className="op-photo-actions">
                  {unitId && canSelectCover && photo.id !== coverPhotoId && <button type="button" aria-label="Use as unit cover photo" title="Use as unit cover photo" disabled={busy} onClick={() => setCover(photo)}><Star size={14} /></button>}
                  {unitId && photo.id === coverPhotoId && <Star size={14} aria-label="Current unit cover photo" className="op-photo-cover-star" />}
                  <button type="button" aria-label="Remove photo" disabled={busy} onClick={() => remove(photo)}><Trash2 size={14} /></button>
                </span>}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : <p className="op-property-empty">{canManage ? 'Add photos so residents can preview the building and their home.' : 'Photos for this property will appear here.'}</p>}

      {canManage && <form className="op-property-photo-form" onSubmit={upload}>
        <label>Choose or take a photo<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required /></label>
        <label>Room / photo label<input name="caption" maxLength={120} placeholder={unitId ? 'Kitchen, bedroom, living room…' : 'Lobby, exterior, shared garden…'} /></label>
        <button className="op-btn" disabled={busy}><ImagePlus size={15} />{busy ? 'Saving photo…' : 'Add photo'}</button>
      </form>}

      {error && <p className="op-error" role="alert">{error}</p>}

      {viewingPhoto && <div
        className="op-media-viewer"
        role="dialog"
        aria-modal="true"
        aria-label={`Photo ${viewingIndex + 1} of ${photos.length}`}
        tabIndex={-1}
        ref={viewerRef}
        onKeyDown={event => {
          if (event.key === 'Escape') setViewingIndex(null);
          if (event.key === 'ArrowLeft') moveViewer(-1);
          if (event.key === 'ArrowRight') moveViewer(1);
        }}
        onClick={event => { if (event.target === event.currentTarget) setViewingIndex(null); }}
      >
        <button type="button" className="op-media-viewer-close" onClick={() => setViewingIndex(null)} aria-label="Close photo gallery"><X /></button>
        {photos.length > 1 && <button type="button" className="op-media-viewer-prev" onClick={() => moveViewer(-1)} aria-label="Previous photo"><ChevronLeft /></button>}
        <figure>
          <img src={viewingPhoto.url} alt={viewingPhoto.caption || `Photo ${viewingIndex + 1}`} />
          <figcaption>{viewingPhoto.caption || `Photo ${viewingIndex + 1}`} <span>{viewingIndex + 1} / {photos.length}</span></figcaption>
        </figure>
        {photos.length > 1 && <button type="button" className="op-media-viewer-next" onClick={() => moveViewer(1)} aria-label="Next photo"><ChevronRight /></button>}
      </div>}
    </section>
  );
}
