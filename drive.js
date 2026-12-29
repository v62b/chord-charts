// Gets chart PDFs out of a Google Drive folder or file that is shared with "anyone with the link".
// Google only answers apps that send a key. The player makes a free one, and it stays on this device.
const API = 'https://www.googleapis.com/drive/v3/files', FOLDER = 'application/vnd.google-apps.folder', SHORTCUT = 'application/vnd.google-apps.shortcut';
export class DriveError extends Error { constructor(message, badKey) { super(message); this.badKey = !!badKey; } }

// The id, and the extra key some older links carry, out of anything Drive's Copy link gives.
export function driveId(text) {
  const link = String(text).trim().match(/https?:\/\/\S+/)?.[0]; let u;
  try { u = new URL(link); } catch { return null; }
  if (!/^(drive|docs)\.google\.com$/.test(u.hostname)) return null;
  const id = u.pathname.match(/\/(?:folders|d)\/([\w-]{10,})/)?.[1] || u.searchParams.get('id');
  return id && /^[\w-]{10,}$/.test(id) ? { id, rk: u.searchParams.get('resourcekey') || '' } : null;
}
export const driveKeyIn = text => String(text).match(/AIza[\w-]{35}/)?.[0] || String(text).trim().match(/^[\w.-]{30,200}$/)?.[0] || '';

async function ask(path, params, key, item, signal) {
  const url = `${API}${path}?${new URLSearchParams({ ...params, supportsAllDrives: 'true', key })}`;
  for (let go = 0; ; go++) {
    let r;
    try { r = await fetch(url, { signal, credentials: 'omit', headers: item?.rk ? { 'X-Goog-Drive-Resource-Keys': `${item.id}/${item.rk}` } : {} }); }
    catch (e) { if (e.name === 'AbortError') throw e; throw new DriveError("Google Drive couldn't be reached. Check your internet connection and try again."); }
    if (r.ok) return r;
    const err = (await r.json().catch(() => null))?.error, why = JSON.stringify(err || '');
    const busy = r.status === 429 || r.status >= 500 || /rateLimitExceeded/i.test(why);
    if (busy && go < 3) { await new Promise(k => setTimeout(k, 1000 * 2 ** go)); signal?.throwIfAborted(); continue; }
    if (busy) throw new DriveError('Google Drive is busy right now. Wait a minute and try again.');
    if (/API_KEY_INVALID|API key not valid|keyInvalid|API key expired/i.test(why)) throw new DriveError("Google doesn't recognize that key. Copy it again from the Google page.", true);
    if (/SERVICE_DISABLED|accessNotConfigured/.test(why)) throw new DriveError('The Google Drive API isn\'t turned on for that key yet. Turn it on in the key steps, wait a few minutes, and try again.', true);
    if (/REFERRER_BLOCKED|referer/i.test(why)) throw new DriveError(`That key is limited to other websites. In its settings, allow ${location.origin}/*`, true);
    if (/API_KEY_SERVICE_BLOCKED/.test(why)) throw new DriveError("That key isn't allowed to use Google Drive. In its settings, add the Google Drive API.", true);
    if (r.status === 404 || r.status === 403) throw new DriveError("That link isn't open to everyone. In Google Drive, tap Share and set General access to \"Anyone with the link\".");
    throw new DriveError('Google Drive sent back an error. Try again in a minute.');
  }
}

const FIELDS = 'id,name,mimeType,md5Checksum,resourceKey,shortcutDetails';
const isPdf = f => f.mimeType === 'application/pdf' || (/\.pdf$/i.test(f.name) && !/^application\/vnd\.google-apps/.test(f.mimeType));
// Everything behind a link: { name, pdfs: [{ id, rk, name, source }], others }, where others counts files that aren't PDFs.
export async function listDrive(start, key, signal) {
  const info = async i => (await ask(`/${i.id}`, { fields: FIELDS }, key, i, signal)).json();
  const pdfs = new Map(), seen = new Set(); let others = 0;
  const take = async (f, depth) => {
    if (f.mimeType === SHORTCUT) {
      const d = f.shortcutDetails; if (!d?.targetId) { others++; return; }
      try { f = await info({ id: d.targetId, rk: d.targetResourceKey }); } catch (e) { if (e.name === 'AbortError' || e.badKey) throw e; others++; return; }
    }
    if (f.mimeType === FOLDER) return depth < 8 ? walk({ id: f.id, rk: f.resourceKey }, depth + 1) : undefined;
    if (isPdf(f)) pdfs.set(f.id, { id: f.id, rk: f.resourceKey || '', name: f.name, source: `drive:${f.id}:${f.md5Checksum || ''}` }); else others++;
  };
  const walk = async (folder, depth) => {
    if (seen.has(folder.id)) return; seen.add(folder.id);
    let page = '';
    do {
      const r = await (await ask('', { q: `'${folder.id}' in parents and trashed = false`, orderBy: 'name_natural', pageSize: '1000', includeItemsFromAllDrives: 'true', fields: `nextPageToken,files(${FIELDS})`, ...(page ? { pageToken: page } : {}) }, key, folder, signal)).json();
      for (const f of r.files || []) await take(f, depth);
      page = r.nextPageToken || '';
    } while (page);
  };
  const first = await info(start);
  await take({ ...first, resourceKey: first.resourceKey || start.rk }, 0);
  return { name: first.name, pdfs: [...pdfs.values()], others };
}
export const getDrive = async (f, key, signal) => (await ask(`/${f.id}`, { alt: 'media' }, key, f, signal)).arrayBuffer();
