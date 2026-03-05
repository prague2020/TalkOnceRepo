import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import CryptoJS from 'crypto-js';

export interface KeyPair {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}

export class EncryptionService {
  private privateKey: Uint8Array | null = null;
  private publicKey: Uint8Array | null = null;
  private sharedSecrets: Map<string, Uint8Array> = new Map();

  generateKeyPair(): KeyPair {
    const keys = ml_kem768.keygen();
    
    this.publicKey = keys.publicKey;
    this.privateKey = keys.secretKey;
    
    return { 
      publicKey: keys.publicKey, 
      privateKey: keys.secretKey 
    };
  }

  setKeyPair(publicKey: Uint8Array, privateKey: Uint8Array) {
    this.publicKey = publicKey;
    this.privateKey = privateKey;
  }

  deriveSharedSecret(otherUserPublicKey: Uint8Array): Uint8Array {
    const pubKeyStr = this.uint8ArrayToBase64(otherUserPublicKey);
    
    if (this.sharedSecrets.has(pubKeyStr)) {
      return this.sharedSecrets.get(pubKeyStr)!;
    }

    try {
      const { cipherText, sharedSecret } = ml_kem768.encapsulate(otherUserPublicKey);
      
      this.sharedSecrets.set(pubKeyStr, sharedSecret);
      
      return sharedSecret;
    } catch (error) {
      console.error('Error encapsulating:', error);
      throw new Error('Failed to derive shared secret');
    }
  }

  decapsulateSharedSecret(ciphertext: Uint8Array): Uint8Array {
    if (!this.privateKey) {
      throw new Error('Private key not set');
    }

    try {
      const sharedSecret = ml_kem768.decapsulate(ciphertext, this.privateKey);
      return sharedSecret;
    } catch (error: any) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      console.error('Error decapsulating:', errorMsg, error);
      throw new Error(`Failed to decapsulate shared secret: ${errorMsg}`);
    }
  }

  encryptMessage(message: string, sharedSecret: Uint8Array): string {
    const secretBase64 = this.uint8ArrayToBase64(sharedSecret);
    const encrypted = CryptoJS.AES.encrypt(message, secretBase64).toString();
    return encrypted;
  }

  decryptMessage(encryptedMessage: string, sharedSecret: Uint8Array): string {
    try {
      const secretBase64 = this.uint8ArrayToBase64(sharedSecret);
      const decrypted = CryptoJS.AES.decrypt(encryptedMessage, secretBase64);
      const plaintext = decrypted.toString(CryptoJS.enc.Utf8);
      
      if (!plaintext) {
        throw new Error('Decryption failed - empty plaintext');
      }
      
      return plaintext;
    } catch (error: any) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      console.error('Decryption error:', errorMsg, error);
      return '[Encrypted message - unable to decrypt]';
    }
  }

  encryptForUser(message: string, recipientPublicKeyBase64: string): string {
    const recipientPublicKey = this.base64ToUint8Array(recipientPublicKeyBase64);
    const { cipherText, sharedSecret } = ml_kem768.encapsulate(recipientPublicKey);
    const encrypted = this.encryptMessage(message, sharedSecret);
    
    // Return format: "ciphertext:encrypted" - both base64 encoded
    const ciphertextBase64 = this.uint8ArrayToBase64(cipherText);
    return `${ciphertextBase64}:${encrypted}`;
  }

  decryptFromUser(encryptedData: string): string {
    try {
      // Parse format: "ciphertext:encrypted"
      const parts = encryptedData.split(':');
      if (parts.length !== 2) {
        throw new Error('Invalid encrypted message format');
      }

      const [ciphertextBase64, encrypted] = parts;
      const ciphertext = this.base64ToUint8Array(ciphertextBase64);
      const sharedSecret = this.decapsulateSharedSecret(ciphertext);
      return this.decryptMessage(encrypted, sharedSecret);
    } catch (error: any) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      console.error('Decryption error:', errorMsg, error);
      return '[Encrypted message - unable to decrypt]';
    }
  }

  clearSharedSecrets() {
    this.sharedSecrets.clear();
  }

  private uint8ArrayToBase64(buffer: Uint8Array): string {
    const binary = String.fromCharCode(...Array.from(buffer));
    return btoa(binary);
  }

  private base64ToUint8Array(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  storeKeyPair(keyPair: KeyPair) {
    const publicKeyBase64 = this.uint8ArrayToBase64(keyPair.publicKey);
    const privateKeyBase64 = this.uint8ArrayToBase64(keyPair.privateKey);
    
    localStorage.setItem('encryption_private_key', privateKeyBase64);
    localStorage.setItem('encryption_public_key', publicKeyBase64);
    
    this.publicKey = keyPair.publicKey;
    this.privateKey = keyPair.privateKey;
  }

  loadKeyPair(): KeyPair | null {
    const privateKeyBase64 = localStorage.getItem('encryption_private_key');
    const publicKeyBase64 = localStorage.getItem('encryption_public_key');
    
    if (privateKeyBase64 && publicKeyBase64) {
      const privateKey = this.base64ToUint8Array(privateKeyBase64);
      const publicKey = this.base64ToUint8Array(publicKeyBase64);
      
      this.privateKey = privateKey;
      this.publicKey = publicKey;
      
      return { privateKey, publicKey };
    }
    
    return null;
  }

  getPublicKey(): Uint8Array | null {
    return this.publicKey;
  }

  getPublicKeyBase64(): string | null {
    if (!this.publicKey) return null;
    return this.uint8ArrayToBase64(this.publicKey);
  }

  clearKeyPair() {
    localStorage.removeItem('encryption_private_key');
    localStorage.removeItem('encryption_public_key');
    this.privateKey = null;
    this.publicKey = null;
    this.clearSharedSecrets();
  }

  // ===== Group Key Exchange =====
  // Groups use a shared AES-256 key, itself encrypted per-member using ML-KEM-768.

  /** Generate a random 256-bit AES key for a group (base64 encoded). */
  generateGroupKey(): string {
    const keyBytes = new Uint8Array(32);
    crypto.getRandomValues(keyBytes);
    return this.uint8ArrayToBase64(keyBytes);
  }

  /**
   * Encrypt a group AES key for a specific member using their ML-KEM-768 public key.
   * Returns format: "ciphertext:encryptedAesKey" (both base64).
   */
  encryptGroupKeyForMember(groupKeyBase64: string, memberPublicKeyBase64: string): string {
    const memberPublicKey = this.base64ToUint8Array(memberPublicKeyBase64);
    const { cipherText, sharedSecret } = ml_kem768.encapsulate(memberPublicKey);
    const secretBase64 = this.uint8ArrayToBase64(sharedSecret);
    const encryptedAesKey = CryptoJS.AES.encrypt(groupKeyBase64, secretBase64).toString();
    const ciphertextBase64 = this.uint8ArrayToBase64(cipherText);
    return `${ciphertextBase64}:${encryptedAesKey}`;
  }

  /**
   * Decrypt a group AES key encrypted for the current user.
   * Input format: "ciphertext:encryptedAesKey" (both base64).
   * Returns the group AES key as base64.
   */
  decryptGroupKey(encryptedGroupKey: string): string {
    if (!this.privateKey) throw new Error('Private key not set');
    const [ciphertextBase64, encryptedAesKey] = encryptedGroupKey.split(':');
    if (!ciphertextBase64 || !encryptedAesKey) throw new Error('Invalid group key format');
    const ciphertext = this.base64ToUint8Array(ciphertextBase64);
    const sharedSecret = ml_kem768.decapsulate(ciphertext, this.privateKey);
    const secretBase64 = this.uint8ArrayToBase64(sharedSecret);
    const decrypted = CryptoJS.AES.decrypt(encryptedAesKey, secretBase64);
    const groupKeyBase64 = decrypted.toString(CryptoJS.enc.Utf8);
    if (!groupKeyBase64) throw new Error('Failed to decrypt group key');
    return groupKeyBase64;
  }

  /** Encrypt a group message using the group's shared AES key. */
  encryptGroupMessage(message: string, groupKeyBase64: string): string {
    return CryptoJS.AES.encrypt(message, groupKeyBase64).toString();
  }

  /** Decrypt a group message using the group's shared AES key. */
  decryptGroupMessage(encrypted: string, groupKeyBase64: string): string {
    try {
      const decrypted = CryptoJS.AES.decrypt(encrypted, groupKeyBase64);
      const plaintext = decrypted.toString(CryptoJS.enc.Utf8);
      if (!plaintext) throw new Error('Decryption failed');
      return plaintext;
    } catch {
      return '[Encrypted group message - unable to decrypt]';
    }
  }

  /** Store the decrypted group key in session memory (not localStorage, for security). */
  private groupKeys: Map<string, string> = new Map();

  cacheGroupKey(groupId: string, groupKeyBase64: string): void {
    this.groupKeys.set(groupId, groupKeyBase64);
  }

  getCachedGroupKey(groupId: string): string | null {
    return this.groupKeys.get(groupId) || null;
  }

  clearGroupKeys(): void {
    this.groupKeys.clear();
  }
}

export const encryptionService = new EncryptionService();
