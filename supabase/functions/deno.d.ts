// Type definitions for Supabase Edge Functions (Deno runtime)
// This prevents VS Code / IDE TypeScript errors when Deno extension is not active.

declare namespace Deno {
  export interface Env {
    get(key: string): string | undefined;
    set(key: string, value: string): void;
    delete(key: string): void;
    toObject(): Record<string, string>;
  }

  export const env: Env;

  export interface ServeHandlerInfo {
    remoteAddr: {
      transport: "tcp" | "udp";
      hostname: string;
      port: number;
    };
  }

  export type ServeHandler = (
    request: Request,
    info?: ServeHandlerInfo,
  ) => Response | Promise<Response>;

  export interface ServeOptions {
    port?: number;
    hostname?: string;
    signal?: AbortSignal;
    onError?: (error: unknown) => Response | Promise<Response>;
    onListen?: (params: { hostname: string; port: number }) => void;
  }

  export function serve(handler: ServeHandler): void;
  export function serve(options: ServeOptions, handler: ServeHandler): void;
}

// Allow URL imports from esm.sh and other CDNs
declare module "https://*" {
  const content: any;
  export default content;
  export const createClient: any;
  export const serve: any;
  export [key: string]: any;
}
