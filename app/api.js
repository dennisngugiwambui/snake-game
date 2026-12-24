export async function api(route, body) {
  let res;
  try {
    res = await fetch(`/api/${route}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  } catch { throw new Error('No connection. Check your internet and try again'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status });
  return data;
}
export const ksh = (cents) => `KSh ${(cents / 100).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Short form for tight places: KSh 10,000 */
export const kshShort = (cents) => `KSh ${(cents / 100).toLocaleString('en-KE', { maximumFractionDigits: 2 })}`;
export const when = (t) => (t ? new Date(t).toLocaleString('en-KE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const day = (t) => (t ? new Date(t).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
