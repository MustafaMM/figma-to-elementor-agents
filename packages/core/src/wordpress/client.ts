import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  CapabilitiesSchema,
  type Capabilities,
  type ElementorOperationBatch
} from "@fte/contracts";
import type { FigmaAsset } from "../figma/types.js";
import { safeErrorMessage } from "../security/redact.js";

export interface WordPressClientOptions {
  siteUrl: string;
  username: string;
  applicationPassword: string;
}

export interface MediaUploadResult {
  attachmentId: number;
  url: string;
  deduplicated: boolean;
  sha256: string;
}

export interface DraftSnapshot {
  postId: number;
  status: "draft";
  title: string;
  documentVersion: number;
  sourceMap: Record<string, string>;
  elementCount: number;
  editUrl: string;
  previewUrl: string;
  lastRevisionId: number | null;
}

export interface CreateDraftInput {
  title: string;
  slug?: string;
  template: "canvas" | "full-width";
  batch: ElementorOperationBatch;
}

function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

export class WordPressClient {
  readonly #baseUrl: string;
  readonly #authorization: string;

  constructor(options: WordPressClientOptions) {
    const site = new URL(options.siteUrl);
    if (site.protocol !== "https:" && !isLocalHost(site.hostname)) {
      throw new Error("WordPress must use HTTPS unless it is localhost.");
    }
    if (!options.username.trim() || !options.applicationPassword.trim()) {
      throw new Error("WP_USERNAME and WP_APPLICATION_PASSWORD are required.");
    }
    this.#baseUrl = site.href.replace(/\/$/, "");
    this.#authorization = `Basic ${Buffer.from(`${options.username}:${options.applicationPassword}`).toString("base64")}`;
  }

  async #request<T>(route: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", this.#authorization);
    headers.set("Accept", "application/json");
    headers.set("Cache-Control", "no-cache");
    headers.set("Pragma", "no-cache");
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    let response: Response | null = null;
    let networkError: unknown;
    const requestUrl = new URL(`${this.#baseUrl}/wp-json/fte/v1${route}`);
    if (!init.method || init.method === "GET") requestUrl.searchParams.set("fte_client_ts", String(Date.now()));
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        response = await fetch(requestUrl, { ...init, headers });
        if (![429, 502, 503, 504].includes(response.status) || attempt === 2) break;
      } catch (error) {
        networkError = error;
        if (attempt === 2) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
    if (!response) throw networkError instanceof Error ? networkError : new Error("WordPress request failed before receiving a response.");
    const payload = await response.json().catch(() => ({ message: `HTTP ${response.status}` })) as unknown;
    if (!response.ok) {
      const message = payload && typeof payload === "object" && "message" in payload ? String(payload.message) : `HTTP ${response.status}`;
      throw new Error(`WordPress operation failed (${response.status}): ${safeErrorMessage(message)}`);
    }
    return payload as T;
  }

  async capabilities(): Promise<Capabilities> {
    return CapabilitiesSchema.parse(await this.#request("/capabilities"));
  }

  async uploadMedia(asset: FigmaAsset): Promise<MediaUploadResult> {
    const bytes = await readFile(asset.path);
    return await this.#request<MediaUploadResult>("/media", {
      method: "POST",
      body: JSON.stringify({
        filename: path.basename(asset.path),
        mimeType: asset.mimeType,
        contentBase64: bytes.toString("base64"),
        sha256: asset.sha256,
        alt: asset.name
      })
    });
  }

  async validateBatch(batch: ElementorOperationBatch): Promise<{ valid: true; operationCount: number }> {
    return await this.#request("/drafts/validate", { method: "POST", body: JSON.stringify({ batch }) });
  }

  async createDraft(input: CreateDraftInput): Promise<DraftSnapshot> {
    return await this.#request("/drafts", { method: "POST", body: JSON.stringify(input) });
  }

  async patchDraft(postId: number, batch: ElementorOperationBatch): Promise<DraftSnapshot> {
    return await this.#request(`/drafts/${postId}`, { method: "PATCH", body: JSON.stringify({ batch }) });
  }

  async snapshot(postId: number): Promise<DraftSnapshot> {
    return await this.#request(`/drafts/${postId}/snapshot`);
  }

  async rollback(postId: number, revisionId?: number): Promise<DraftSnapshot> {
    return await this.#request(`/drafts/${postId}/rollback`, {
      method: "POST",
      body: JSON.stringify(revisionId ? { revisionId } : {})
    });
  }

  async regenerate(postId: number): Promise<{ regenerated: true }> {
    return await this.#request(`/drafts/${postId}/regenerate`, { method: "POST", body: "{}" });
  }
}
