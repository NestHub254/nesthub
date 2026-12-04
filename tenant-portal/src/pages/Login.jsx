import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api, saveSession } from '../api/client.js';

export default function Login() {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mode,setMode]=useState('password');
  const [phone,setPhone]=useState('');
  const [otp,setOtp]=useState('');
  const [codeSent,setCodeSent]=useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setLoading(true);
    const values = Object.fromEntries(new FormData(event.target));
    try {
      const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ ...values, portal: 'tenant' }) });
      if (result.role !== 'tenant') {
        throw new Error('This portal is for tenant accounts only.');
      }
      saveSession(result);
      navigate('/app');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function requestCode(event){
    event.preventDefault();setError('');setLoading(true);
    try{const result=await api('/api/auth/tenant-otp/request',{method:'POST',body:JSON.stringify({phone})});setCodeSent(true);setError(result.message);}
    catch(err){setError(err.message);}
    finally{setLoading(false);}
  }

  async function verifyCode(event){
    event.preventDefault();setError('');setLoading(true);
    try{const result=await api('/api/auth/tenant-otp/verify',{method:'POST',body:JSON.stringify({phone,otp})});if(result.role!=='tenant')throw new Error('This portal is for tenant accounts only.');saveSession(result);navigate('/app');}
    catch(err){setError(err.message);}
    finally{setLoading(false);}
  }

  return (
    <div className="tp-page">
      <div className="tp-card">
        <div className="tp-form-side">
          <span className="tp-brand"><img src={`${import.meta.env.BASE_URL}brand/tenant-mark.svg`} alt="" width="36" height="36" style={{display:'block',flexShrink:0,borderRadius:9}}/>NestHub</span>
          <a className="tp-link tp-back-home" href="https://nesthub.sionaglobal.com/">Back to the NestHub home page</a>
          <p className="tp-eyebrow">Tenant Portal</p>
          <h1>Welcome back.</h1>
          <p className="tp-sub">Log in with the account your building's reception team set up for you.</p>

          <div className="tp-row" role="tablist" aria-label="Tenant sign-in method"><button type="button" className="tp-link" aria-selected={mode==='password'} onClick={()=>{setMode('password');setError('');}}>Email and password</button><button type="button" className="tp-link" aria-selected={mode==='phone'} onClick={()=>{setMode('phone');setError('');}}>Phone code</button></div>
          {mode==='password'?<form onSubmit={handleSubmit}>
            <label>Email
              <input type="email" name="email" required autoFocus />
            </label>
            <label>Password
              <input type="password" name="password" required minLength={6} />
            </label>
            <div className="tp-row">
              <Link className="tp-link" to="/forgot-password">Forgot password?</Link>
            </div>
            {error && <p className="tp-error">{error}</p>}
            <button className="tp-btn" disabled={loading}>{loading ? 'Logging in…' : 'Log in'}</button>
          </form>:<form onSubmit={codeSent?verifyCode:requestCode}>
            <label>Kenyan phone number<input type="tel" inputMode="tel" autoComplete="tel" required value={phone} onChange={e=>setPhone(e.target.value)} placeholder="07xx xxx xxx" /></label>
            {codeSent&&<label>Six-digit code<input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,'').slice(0,6))} /></label>}
            {error&&<p className={codeSent&&error.startsWith('If this phone')?'tp-fine':'tp-error'} role="status">{error}</p>}
            <button className="tp-btn" disabled={loading}>{loading?'Please wait…':codeSent?'Verify and log in':'Send one-time code'}</button>
            {codeSent&&<button type="button" className="tp-link" disabled={loading} onClick={()=>{setCodeSent(false);setOtp('');setError('');}}>Use a different number</button>}
          </form>}

          <p className="tp-fine">Don't have a login yet? Ask your building's reception desk to create one for you.</p>
          <nav className="tp-legal-links" aria-label="Legal information"><a href="https://nesthub.sionaglobal.com/privacy/">Privacy</a><a href="https://nesthub.sionaglobal.com/terms/">Terms</a><a href="https://nesthub.sionaglobal.com/data-deletion/">Data deletion</a></nav>
        </div>

        <div className="tp-image-side">
          <img
            src="https://images.unsplash.com/photo-1757372429884-92e02350c5d9?fm=jpg&q=80&w=1400&auto=format&fit=crop"
            alt="Apartment building at dusk"
          />
          <div className="tp-quote">
            <p>"I can pay rent, check on a repair, and message reception without a single phone call."</p>
            <strong>Amina W.</strong>
            <span>Resident, sample tenant</span>
          </div>
        </div>
      </div>
    </div>
  );
}
