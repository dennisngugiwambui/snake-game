'use client';
import { useState } from 'react';
import { Plus, Star, Pencil, Trash2, PlugZap, Eye, EyeOff, Copy, Building2, Smartphone, Landmark, AlertCircle, CheckCircle2 } from 'lucide-react';
import { api } from '../api';
import { Button, Modal, Empty, useToast } from '../ui';

const KINDS = { paybill: ['Paybill', 'Safaricom Daraja', Building2], till: ['Till (Buy Goods)', 'Safaricom Daraja', Smartphone], kcb: ['KCB Buni', 'KCB till or account', Landmark] };
const LABELS = { appUrl: 'public address', consumerKey: 'consumer key', consumerSecret: 'consumer secret', shortcode: 'short code', passkey: 'passkey', till: 'till number', account: 'KCB account', kcbBase: 'KCB live address' };
const SECRET_NAMES = { consumerKey: 'Consumer key', consumerSecret: 'Consumer secret', passkey: 'Passkey' };
const needed = (keys) => keys.map((k) => LABELS[k]).join(', ');

/** A saved credential: hidden until asked for, then readable and copyable. */
function Secret({ name, label, saved, value, onChange, onReveal }) {
  const [show, setShow] = useState(false), toast = useToast();
  const reveal = async () => { if (!show && !value && saved) await onReveal(); setShow(!show); };
  return (
    <label>{label}
      <span className="secret">
        <input name={name} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="new-password" spellCheck="false" placeholder={saved ? '••••••••••••  saved' : ''} />
        <button type="button" className="icon-btn" aria-label={`${show ? 'Hide' : 'Show'} ${label}`} onClick={reveal}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
        <button type="button" className="icon-btn" aria-label={`Copy ${label}`} disabled={!value} onClick={() => navigator.clipboard.writeText(value).then(() => toast(`${label} copied`))}><Copy size={16} /></button>
      </span>
    </label>
  );
}

function Editor({ method, wentLive, save, onClose }) {
  const m = method ?? { provider: 'till', env: wentLive ? 'live' : 'sandbox', saved: [], kcbShared: 'yes', enabled: true };
  const [provider, setProvider] = useState(m.provider), [env, setEnv] = useState(m.env), [shared, setShared] = useState(m.kcbShared || 'yes'), [on, setOn] = useState(m.enabled);
  const [secrets, setSecrets] = useState({ consumerKey: '', consumerSecret: '', passkey: '' }), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const kcb = provider === 'kcb';
  const reveal = async () => { try { const r = await api('admin/method/secrets', { id: m.id }); setSecrets(r.secrets); } catch (e) { setError(e.message); } };
  const field = (name, label, help, type = 'text') => <label key={name}>{label}<input name={name} type={type} defaultValue={m[name] ?? ''} autoComplete="off" />{help && <span className="hint">{help}</span>}</label>;
  const secret = (name) => <Secret key={name} name={name} label={SECRET_NAMES[name]} saved={m.saved.includes(name)} value={secrets[name]} onReveal={reveal} onChange={(v) => setSecrets((s) => ({ ...s, [name]: v }))} />;
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    const f = Object.fromEntries(new FormData(e.target));
    const failed = await save('admin/method', { ...f, id: m.id, provider, env, kcbShared: shared, enabled: on }, `${f.label} saved`);
    setBusy(false);
    if (failed) setError(failed); else onClose();
  };
  return (
    <Modal wide title={method ? `Edit ${m.label}` : 'Add payment method'} subtitle="How players pay into their wallet by M-Pesa." onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="options three" role="radiogroup" aria-label="Provider">
          {Object.entries(KINDS).map(([k, [name, sub, Icon]]) => <button type="button" role="radio" aria-checked={provider === k} key={k} onClick={() => setProvider(k)}><Icon size={18} /><b>{name}</b><small>{sub}</small></button>)}
        </div>
        <div className="grid2">
        <label>Name players see<input name="label" defaultValue={m.label ?? ''} placeholder="e.g. M-Pesa till" minLength={2} maxLength={30} required /></label>
        <fieldset><legend>Mode</legend><div className="seg">{[['sandbox', 'Sandbox'], ['live', 'Live money']].map(([k, l]) => <button type="button" key={k} aria-pressed={env === k} onClick={() => setEnv(k)}>{l}</button>)}</div></fieldset>
        <div className="span2">{field('appUrl', 'Public address of this site', 'https and reachable from the internet, so payment results can arrive', 'url')}</div>
        {secret('consumerKey')}{secret('consumerSecret')}
        {kcb && <>
          {field('account', 'KCB till or account number', 'Start of each invoice number. Confirm with KCB that it credits your till')}
          <label>Short code<select value={shared} onChange={(e) => setShared(e.target.value)}><option value="yes">KCB shared (522522)</option><option value="no">Our own</option></select></label>
          {env === 'live' && field('kcbBase', 'KCB live API address', 'KCB gives you this at go-live', 'url')}
        </>}
        {provider === 'paybill' && field('shortcode', 'Paybill number')}
        {provider === 'till' && <>{field('shortcode', 'Store number (head office)')}{field('till', 'Till number')}</>}
        {kcb && shared === 'no' && field('shortcode', 'Your short code')}
        {(!kcb || shared === 'no') && secret('passkey')}
        </div>
        <label className="switch"><input type="checkbox" role="switch" checked={on} onChange={(e) => setOn(e.target.checked)} /><span>Offer this to players</span></label>
        {on && env === 'live' && !wentLive && <label className="check danger-check"><input type="checkbox" name="reset" required /> Going live clears all test money: real balances go to zero, test withdrawals are cancelled and sandbox methods are switched off. This cannot be undone.</label>}
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="sheet-foot"><button type="button" className="btn" onClick={onClose}>Cancel</button><Button busy={busy} className="btn primary">Save payment method</Button></div>
      </form>
    </Modal>
  );
}

export default function Methods({ d, save }) {
  const [editing, setEditing] = useState(undefined), [removing, setRemoving] = useState(null), [testing, setTesting] = useState(0), toast = useToast();
  const test = async (m) => {
    setTesting(m.id);
    try { await api('admin/method/test', { id: m.id }); toast(`${m.label}: keys accepted by the payment API`); } catch (e) { toast(`${m.label}: ${e.message}`, 'error'); }
    setTesting(0);
  };
  return (
    <>
      <div className="page-head">
        <p className="muted">Enabled methods appear at deposit. The default is preselected.</p>
        <button className="btn primary" onClick={() => setEditing(null)}><Plus size={16} /> Add method</button>
      </div>
      {!d.methods.length && <section className="card"><Empty icon={Smartphone} title="No payment methods yet">{d.wentLive ? 'Nobody can deposit until you add one.' : 'Players cannot deposit until you add a live method. Sandbox methods work for admins only.'}<br /><button className="btn primary" onClick={() => setEditing(null)}><Plus size={16} /> Add your till or paybill</button></Empty></section>}
      <div className="methods">
        {d.methods.map((m) => { const [kind, , Icon] = KINDS[m.provider]; const number = m.provider === 'till' ? m.till : m.provider === 'paybill' ? m.shortcode : m.account; return (
          <article key={m.id} className={`card method ${m.isDefault ? 'is-default' : ''}`}>
            <div className="method-head"><span className="method-icon"><Icon size={20} /></span><div className="grow"><h2>{m.label}</h2><p className="muted">{kind} · {number || 'no number yet'}</p></div>
              <label className="switch"><input type="checkbox" role="switch" aria-label={`Offer ${m.label}`} checked={m.enabled} onChange={(e) => (e.target.checked && m.env === 'live' && !d.wentLive ? setEditing({ ...m, enabled: true }) // going live needs the confirmation in the dialog
                : save('admin/method', { id: m.id, enabled: e.target.checked }, `${m.label} ${e.target.checked ? 'switched on' : 'switched off'}`))} /><span /></label></div>
            <div className="method-tags">{m.isDefault && <span className="tag paid"><Star size={11} /> Default</span>}<span className={`tag ${m.env === 'live' ? 'active' : 'pending'}`}>{m.env}</span><span className={`tag ${m.enabled ? 'demo' : ''}`}>{m.enabled ? 'On' : 'Off'}</span></div>
            {m.missing.length ? <p className="method-state warn"><AlertCircle size={15} /> Add: {needed(m.missing)}</p> : <p className="method-state ok"><CheckCircle2 size={15} /> Details complete</p>}
            <div className="method-actions">
              {m.enabled && !m.isDefault && <button className="btn sm" onClick={() => save('admin/method/default', { id: m.id }, `${m.label} is now the default`)}><Star size={14} /> Make default</button>}
              <Button busy={testing === m.id} className="btn sm" onClick={() => test(m)}><PlugZap size={14} /> Test</Button>
              <span className="grow" />
              <button className="icon-btn" aria-label={`Edit ${m.label}`} onClick={() => setEditing(m)}><Pencil size={15} /></button>
              <button className="icon-btn" aria-label={`Remove ${m.label}`} onClick={() => setRemoving(m)}><Trash2 size={15} /></button>
            </div>
          </article>); })}
      </div>
      {editing !== undefined && <Editor method={editing} wentLive={d.wentLive} save={save} onClose={() => setEditing(undefined)} />}
      {removing && (
        <Modal title={`Remove ${removing.label}`} onClose={() => setRemoving(null)}>
          <p className="muted">Players will no longer be able to pay with it. Its saved keys leave this list.</p>
          <div className="row"><button className="btn lg" onClick={() => setRemoving(null)}>Keep it</button><button className="btn lg danger" onClick={async () => { await save('admin/method/delete', { id: removing.id }, `${removing.label} removed`); setRemoving(null); }}>Remove method</button></div>
        </Modal>
      )}
    </>
  );
}
