import { existsSync, readFileSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { Reader, type AsnResponse, type CountryResponse } from "mmdb-lib";
import type { NetworkInfo, NetworkLookup } from "@/core/crm/lead-signal.entity";

/**
 * IP → country + provider (ASN) from the DB-IP "lite" databases (CC BY 4.0,
 * https://db-ip.com), read from disk once — the IP never leaves our server.
 * Only country and ASN: the city database is ~130 MB in memory. Files come
 * from `npm run geoip:download` (and the Dockerfile); missing files = only
 * private/local detection, never an error.
 */
const DIR = process.env.GEOIP_DIR ?? join(process.cwd(), "data", "geoip");

/** Hosting/cloud/VPN providers: a person at home or on 4G is not here. */
const DATACENTER =
  /amazon|aws|google|microsoft|azure|digitalocean|linode|akamai|ovh|hetzner|oracle|alibaba|tencent|vultr|contabo|cloudflare|scaleway|leaseweb|choopa|m247|datacamp|hostinger|godaddy|hostgator|locaweb|kinghost|magalu cloud|ionos|colocrossing|psychz|zenlayer|g-core|gcore|equinix|nordvpn|expressvpn|proton|mullvad|surfshark|private internet access|servers? ?com|host(ing)?\b|data ?cent(er|re)|cloud\b|vps\b/i;

const cache = globalThis as unknown as {
  geoipReaders?: { country: Reader<CountryResponse> | null; asn: Reader<AsnResponse> | null };
};

function open<T extends CountryResponse | AsnResponse>(file: string): Reader<T> | null {
  const path = join(DIR, file);
  if (!existsSync(path)) return null;
  try {
    return new Reader<T>(readFileSync(path));
  } catch (error) {
    console.warn(`[geoip] não abriu ${path}`, error);
    return null;
  }
}

function readers() {
  cache.geoipReaders ??= {
    country: open<CountryResponse>("dbip-country-lite.mmdb"),
    asn: open<AsnResponse>("dbip-asn-lite.mmdb"),
  };
  return cache.geoipReaders;
}

function isPrivate(ip: string): boolean {
  return (
    /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip) ||
    ip === "::1" ||
    /^f[cd]/i.test(ip) ||
    /^fe80/i.test(ip)
  );
}

export class MmdbNetworkLookup implements NetworkLookup {
  lookup(raw: string): NetworkInfo | null {
    const ip = raw.replace(/^::ffff:/, "");
    if (!isIP(ip)) return null;
    if (isPrivate(ip)) return { country: null, asn: null, org: null, kind: "LOCAL" };
    try {
      const { country, asn } = readers();
      const c = country?.get(ip) ?? null;
      const a = asn?.get(ip) ?? null;
      const org = a?.autonomous_system_organization ?? null;
      return {
        country: c?.country?.iso_code ?? null,
        asn: a?.autonomous_system_number ?? null,
        org,
        kind: org ? (DATACENTER.test(org) ? "DATACENTER" : "ISP") : "UNKNOWN",
      };
    } catch {
      return null;
    }
  }
}
