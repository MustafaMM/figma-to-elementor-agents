import path from "node:path";
import { z } from "zod";

const EnvironmentSchema = z.object({
  FIGMA_ACCESS_TOKEN: z.string().min(1).optional(),
  WP_SITE_URL: z.string().url().optional(),
  WP_USERNAME: z.string().min(1).optional(),
  WP_APPLICATION_PASSWORD: z.string().min(1).optional(),
  FTE_RUNS_DIR: z.string().min(1).default(".fte/runs"),
  FTE_CACHE_DIR: z.string().min(1).default(".fte/cache")
});

export interface AppConfig {
  figmaAccessToken?: string;
  wordpress?: {
    siteUrl: string;
    username: string;
    applicationPassword: string;
  };
  runsDirectory: string;
  cacheDirectory: string;
}

export function loadConfig(): AppConfig {
  const env = EnvironmentSchema.parse(process.env);
  const wordpress = env.WP_SITE_URL && env.WP_USERNAME && env.WP_APPLICATION_PASSWORD
    ? {
        siteUrl: env.WP_SITE_URL,
        username: env.WP_USERNAME,
        applicationPassword: env.WP_APPLICATION_PASSWORD
      }
    : undefined;
  return {
    ...(env.FIGMA_ACCESS_TOKEN ? { figmaAccessToken: env.FIGMA_ACCESS_TOKEN } : {}),
    ...(wordpress ? { wordpress } : {}),
    runsDirectory: path.resolve(env.FTE_RUNS_DIR),
    cacheDirectory: path.resolve(env.FTE_CACHE_DIR)
  };
}

export function requireFigma(config: AppConfig): string {
  if (!config.figmaAccessToken) throw new Error("FIGMA_ACCESS_TOKEN is required.");
  return config.figmaAccessToken;
}

export function requireWordPress(config: AppConfig): NonNullable<AppConfig["wordpress"]> {
  if (!config.wordpress) {
    throw new Error("WP_SITE_URL, WP_USERNAME, and WP_APPLICATION_PASSWORD are required.");
  }
  return config.wordpress;
}
