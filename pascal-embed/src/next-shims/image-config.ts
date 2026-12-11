export interface ImageConfigComplete {
  domains: string[];
  remotePatterns: unknown[];
}
export const imageConfigDefault: ImageConfigComplete = { domains: [], remotePatterns: [] };
