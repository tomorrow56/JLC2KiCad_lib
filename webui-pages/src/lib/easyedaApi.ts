/**
 * EasyEDA API client for browser environment
 * Uses CORS proxies to bypass CORS restrictions
 */

export interface EasyEDASvgResult {
  component_uuid: string;
  updateTime: number;
  svg: string;
  docType: number;
  bbox: { x: number; y: number; width: number; height: number };
  png: string;
}

export interface EasyEDAComponentData {
  uuid: string;
  title: string;
  description: string;
  docType: number;
  type: number;
  lcsc?: { id?: number; number?: string; url?: string };
  szlcsc?: { id?: number; number?: string; url?: string };
  dataStr: {
    head: {
      x: number;
      y: number;
      c_para?: {
        link?: string;
        pre?: string;
        [key: string]: string | undefined;
      };
    };
    shape: string[];
    canvas?: string;
    BBox?: { x: number; y: number; width: number; height: number };
  };
  packageDetail?: {
    uuid: string;
    title: string;
    docType: number;
    dataStr: {
      head: { x: number; y: number; c_para?: Record<string, string> };
      shape: string[];
    };
  };
}

// CORS proxy list (tried in order)
// Public CORS proxies come and go; the first one (cors.raghu.workers.dev)
// is currently functional as of 2026-09-16. If it stops working, replace it
// with another public proxy or run your own (e.g. Cloudflare Workers).
const CORS_PROXIES = [
  (url: string) =>
    `https://jlc2kicad-proxy.tomorrow56.workers.dev${new URL(url).pathname}`,
  (url: string) => `https://cors.raghu.workers.dev/?url=${encodeURIComponent(url)}`,
  (url: string) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url: string) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
];

async function fetchWithProxy(url: string, binary = false): Promise<Response> {
  const errors: string[] = [];

  for (const proxyFn of CORS_PROXIES) {
    const proxyUrl = proxyFn(url);
    try {
      const resp = await fetch(proxyUrl, {
        headers: {
          "Accept": binary ? "application/octet-stream" : "application/json",
        },
        signal: AbortSignal.timeout(30000),
      });
      if (resp.ok) return resp;
      errors.push(`${new URL(proxyUrl).hostname}: HTTP ${resp.status}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      errors.push(`${new URL(proxyUrl).hostname}: ${message}`);
    }
  }

  throw new Error(`All CORS proxies failed: ${errors.join("; ")}`);
}

/** Fetch symbol + footprint UUIDs for a JLCPCB part number */
export async function fetchComponentUUIDs(
  componentId: string
): Promise<{ symbolUuid: string; footprintUuid: string } | null> {
  const url = `https://easyeda.com/api/products/${componentId}/svgs`;
  const resp = await fetchWithProxy(url);
  const data = await resp.json() as { success: boolean; result: EasyEDASvgResult[] };

  if (!data.success || !Array.isArray(data.result) || data.result.length === 0) {
    return null;
  }
  // docType 2 = symbol, docType 4 = footprint
  const symbolItem = data.result.find((r) => r.docType === 2);
  const footprintItem = data.result.find((r) => r.docType === 4);
  if (!symbolItem || !footprintItem) {
    const first = data.result[0];
    return { symbolUuid: first.component_uuid, footprintUuid: first.component_uuid };
  }
  return {
    symbolUuid: symbolItem.component_uuid,
    footprintUuid: footprintItem.component_uuid,
  };
}

/** Fetch full component data by UUID */
export async function fetchComponentData(uuid: string): Promise<EasyEDAComponentData | null> {
  const url = `https://easyeda.com/api/components/${uuid}`;
  const resp = await fetchWithProxy(url);
  const data = await resp.json() as { success: boolean; result: EasyEDAComponentData };
  if (!data.success || !data.result) return null;
  return data.result;
}

/**
 * modules.easyeda.com returns `access-control-allow-origin: *`,
 * so we can fetch directly without a CORS proxy.
 */
async function fetchModulesDirect(url: string): Promise<Response> {
  const resp = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} from ${url}`);
  return resp;
}

/** Fetch 3D model OBJ text (direct – no CORS proxy needed) */
export async function fetch3DModelObj(uuid: string): Promise<string | null> {
  const url = `https://modules.easyeda.com/qAxj6KHrDKw4blvCG8QJPs7Y/${uuid}`;
  try {
    const resp = await fetchModulesDirect(url);
    const text = await resp.text();
    if (text && text.length > 10) return text;
  } catch {
    // ignore
  }
  return null;
}

/**
 * Fetch STEP model as ArrayBuffer (direct – no CORS proxy needed)
 * URL: https://modules.easyeda.com/qAxj6KHrDKw4blvCG8QJPs7Y/{svgnode_uuid}
 */
export async function fetchStepModel(uuid: string ): Promise<ArrayBuffer | null> {
  const url = `https://modules.easyeda.com/qAxj6KHrDKw4blvCG8QJPs7Y/${uuid}`;
  try {
    const resp = await fetchModulesDirect(url);
    const buf = await resp.arrayBuffer();
    if (buf.byteLength > 100) return buf;
  } catch {
    // ignore
  }
  return null;
}
