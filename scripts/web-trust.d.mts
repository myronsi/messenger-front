export interface FileHash {
  path: string;
  sha256: string;
}

export interface HashesHeader {
  tag: string;
  commit: string;
  node: string;
  npm: string;
  env: Record<string, string>;
}

export interface IntegrityTarget {
  tag: string;
  url: string;
  integrity: string | null;
}

export declare const CRYPTO_WASM_FILE: string;
export declare const HASHES_TITLE: string;
export declare const sha256Hex: (data: Uint8Array | string) => string;
export declare const holdsOriginal: (file: string, data: Uint8Array, files: readonly FileHash[]) => boolean;
export declare const sriSha384: (data: Uint8Array | string) => string;
export declare const PUSH_BUNDLE_GLOB: string;
export declare const pushBundleFile: (code: Uint8Array | string) => string;
export declare const importPushBundleFirst: (importScripts: readonly string[], url: string | undefined) => string[];
export declare const integrityTargets: (html: string) => IntegrityTarget[];
export declare const addHtmlIntegrity: (html: string, readAsset: (url: string) => Uint8Array | null) => string;
export declare const byCodeUnit: (a: string, b: string) => number;
export declare const listFiles: (root: string) => string[];
export declare const hashDist: (root: string) => FileHash[];
export declare const listHash: (files: readonly FileHash[]) => string;
export declare const publicEnv: (env: Record<string, string | undefined>) => Record<string, string>;
export declare const formatHashesFile: (header: HashesHeader, files: readonly FileHash[]) => string;
export declare const parseHashesFile: (text: string) => HashesHeader & { files: FileHash[] };
export declare const compareHashes: (expected: readonly FileHash[], actual: readonly FileHash[]) => string[];
export declare const npmVersion: (env?: Record<string, string | undefined>, nodePath?: string) => string;
