/* js/systems/radioRefresh.js — radio-browser refresh by UUID
   with downgrade guard (split from carRadio.js Rev 18). */
/* Exported: carRadio.js countClick() also hits the first mirror.
   Rev 18 split bug: this stayed module-private while carRadio kept
   referencing the bare name -> uncaught ReferenceError on the first
   station select in-game (tests all passed countClicks:false). */
export const API_MIRRORS = ['de1', 'de2', 'nl1'];
const CACHE_KEY = 'fk-radio-stations-v2'; // v1 cache may hold downgraded URLs
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
// Refresh curated stations by UUID (1 request, cached 24 h): updates
// url_resolved/favicon/bitrate if a station moved. Lineup itself never
// changes under the player. Any failure keeps the baked fallback.
export async function refreshStationsFromApi(stations,fetchImpl,mergeRefresh) {
  try {
    const cached = JSON.parse(globalThis.localStorage?.getItem(CACHE_KEY) || 'null');
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      mergeRefresh(cached.rows); return { source: 'cache', count: cached.rows.length };
    }
  } catch { /* cache is optional */ }
  const uuids = stations.map((s) => s.id).filter(Boolean).join(',');
  for (const mirror of API_MIRRORS) {
    try {
      const res = await fetchImpl(
        `https://${mirror}.api.radio-browser.info/json/stations/byuuid?uuids=${uuids}`);
      if (!res.ok) continue;
      const rows = await res.json();
      mergeRefresh(rows);
      try {
        globalThis.localStorage?.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), rows }));
      } catch { /* private mode etc. */ }
      return { source: mirror, count: rows.length };
    } catch { /* try next mirror */ }
  }
  return { source: 'fallback', count: 0 };
}

export function mergeRefreshRows(stations,rows) {
  const byId = new Map((rows || []).map((r) => [r.stationuuid, r]));
  return stations.map((s) => {
    const r = byId.get(s.id);
    if (!r) return s;
    // The baked URLs are stream-verified; a refresh must never downgrade
    // one. Observed live 2026-12-08: radio-browser wanted Megarock on
    // https://…:80/ and REYFM LoFi swapped 320k MP3 -> 64k AAC — exactly
    // the kind of silent breakage behind "some stations fail to load".
    // Accept a refreshed URL only if it is https, same codec family, and
    // not a big bitrate drop; otherwise keep the baked URL.
    const codecFamily = (c) => (/aac/i.test(c || '') ? 'aac' : /mp3|mpeg/i.test(c || '') ? 'mp3' : (c || '').toLowerCase());
    const urlOk = r.url_resolved?.startsWith('https://') &&
      codecFamily(r.codec) === codecFamily(s.codec) &&
      (!r.bitrate || !s.bitrate || r.bitrate >= s.bitrate * 0.5);
    return {
      ...s,
      url: urlOk ? r.url_resolved : s.url,
      favicon: r.favicon?.startsWith('https://') ? r.favicon : s.favicon,
      bitrate: urlOk && r.bitrate ? r.bitrate : s.bitrate,
      codec: urlOk && r.codec ? r.codec : s.codec,
    };
  });
}

