// Baixa as bases "lite" do DB-IP (país + provedor/ASN, CC BY 4.0) para
// data/geoip/. Usadas pela ficha técnica do lead (MmdbNetworkLookup): o IP
// é consultado no próprio servidor, nunca enviado a terceiros.
//   npm run geoip:download
// Tenta o mês atual e, se ainda não saiu, o anterior. Sem rede = avisa e sai 0
// (o sistema funciona sem a base; só não mostra país/provedor).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const DIR = process.env.GEOIP_DIR ?? join(process.cwd(), "data", "geoip");
const FILES = ["country", "asn"];

function months() {
  const now = new Date();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const fmt = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  return [fmt(now), fmt(prev)];
}

mkdirSync(DIR, { recursive: true });
for (const kind of FILES) {
  let done = false;
  for (const month of months()) {
    const url = `https://download.db-ip.com/free/dbip-${kind}-lite-${month}.mmdb.gz`;
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const body = gunzipSync(Buffer.from(await res.arrayBuffer()));
      writeFileSync(join(DIR, `dbip-${kind}-lite.mmdb`), body);
      console.log(`[geoip] ${kind} ${month}: ${(body.length / 1e6).toFixed(1)} MB`);
      done = true;
      break;
    } catch (error) {
      console.warn(`[geoip] ${url}: ${error.message}`);
    }
  }
  if (!done) console.warn(`[geoip] não baixou a base ${kind} — segue sem ela`);
}
