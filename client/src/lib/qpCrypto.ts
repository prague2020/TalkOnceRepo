// QP Wallet WebCrypto helpers for Ed25519 + AES-GCM + PBKDF2
// Ported from wallet/src/crypto.js for use in TalkOnce

const te = new TextEncoder();
const td = new TextDecoder();

export const enc = {
  hexToBytes(hex: string): Uint8Array {
    if (!hex) return new Uint8Array();
    if (hex.startsWith('0x')) hex = hex.slice(2);
    if (hex.length % 2) throw new Error('bad hex');
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  },
  bytesToHex(b: Uint8Array): string {
    return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  },
  b64(b: ArrayBuffer | Uint8Array): string {
    const arr = b instanceof Uint8Array ? b : new Uint8Array(b);
    return btoa(String.fromCharCode.apply(null, Array.from(arr)));
  },
  ub64(s: string): ArrayBuffer {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
};

// ---- Hash ----
export async function sha256Bytes(bytes: Uint8Array): Promise<Uint8Array> {
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return new Uint8Array(buf);
}

// ---- Ed25519 keypair ----
// Note: Chrome/Edge support Ed25519 in WebCrypto.
// Private key export is PKCS8 DER; public key export is raw 32 bytes.
export interface Ed25519KeyPair {
  publicKeyRaw: Uint8Array;
  privateKeyPkcs8: Uint8Array;
  keyPair: CryptoKeyPair;
}

export async function ed25519Generate(): Promise<Ed25519KeyPair> {
  const kp = await crypto.subtle.generateKey(
    { name: 'Ed25519', namedCurve: 'Ed25519' } as any,
    true,
    ['sign', 'verify']
  );
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));   // 32B
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey)); // DER
  return { publicKeyRaw: pubRaw, privateKeyPkcs8: pkcs8, keyPair: kp };
}

export interface ImportedKeyPair {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
}

export async function ed25519ImportFromPkcs8(pkcs8Bytes: Uint8Array, pubRawBytes: Uint8Array): Promise<ImportedKeyPair> {
  const priv = await crypto.subtle.importKey(
    'pkcs8',
    pkcs8Bytes,
    { name: 'Ed25519', namedCurve: 'Ed25519' } as any,
    false,
    ['sign']
  );
  const pub = await crypto.subtle.importKey(
    'raw',
    pubRawBytes,
    { name: 'Ed25519', namedCurve: 'Ed25519' } as any,
    false,
    ['verify']
  );
  return { privateKey: priv, publicKey: pub };
}

// Sign an arbitrary message (we pass a SHA-256 digest as message to match node expectations)
export async function ed25519Sign(privateKey: CryptoKey, messageBytes: Uint8Array): Promise<Uint8Array> {
  const sig = await crypto.subtle.sign({ name: 'Ed25519' } as any, privateKey, messageBytes);
  return new Uint8Array(sig); // 64B
}

// ---- Vault (AES-GCM + PBKDF2) ----
async function deriveKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    te.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 250000, salt },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export interface VaultBundle {
  salt: string;
  iv: string;
  ct: string;
}

export async function vaultEncrypt(password: string, obj: any): Promise<VaultBundle> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const data = te.encode(JSON.stringify(obj));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
  return {
    salt: enc.b64(salt),
    iv: enc.b64(iv),
    ct: enc.b64(ct)
  };
}

export async function vaultDecrypt(password: string, bundle: VaultBundle): Promise<any> {
  const salt = new Uint8Array(enc.ub64(bundle.salt));
  const iv = new Uint8Array(enc.ub64(bundle.iv));
  const ct = enc.ub64(bundle.ct);
  const key = await deriveKey(password, salt);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return JSON.parse(td.decode(new Uint8Array(pt)));
}

// ---- Transaction signing ----
export function canonicalTxString(tx: { From: string; To: string; Amount: number; Nonce: number; Data?: string }): string {
  return `${tx.From}|${tx.To}|${tx.Amount}|${tx.Nonce}|${tx.Data || ''}`;
}

export async function signTransaction(
  privateKey: CryptoKey,
  tx: { From: string; To: string; Amount: number; Nonce: number; Data?: string }
): Promise<string> {
  const msg = canonicalTxString(tx);
  const digest = await sha256Bytes(te.encode(msg));
  const sig = await ed25519Sign(privateKey, digest);
  return enc.bytesToHex(sig);
}
