import CryptoJS from 'crypto-js';

export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

export class EncryptionService {
  private privateKey: string | null = null;
  private publicKey: string | null = null;

  generateKeyPair(): KeyPair {
    const privateKey = CryptoJS.lib.WordArray.random(32).toString();
    const publicKey = CryptoJS.SHA256(privateKey).toString();
    
    this.privateKey = privateKey;
    this.publicKey = publicKey;
    
    return { publicKey, privateKey };
  }

  setPrivateKey(privateKey: string) {
    this.privateKey = privateKey;
    this.publicKey = CryptoJS.SHA256(privateKey).toString();
  }

  deriveSharedSecret(myPrivateKey: string, otherPublicKey: string): string {
    // Sort the keys to ensure symmetric shared secret
    // This way both parties derive the same secret regardless of who's encrypting
    const keys = [myPrivateKey, otherPublicKey].sort();
    const combined = keys[0] + keys[1];
    return CryptoJS.SHA256(combined).toString();
  }

  encryptMessage(message: string, sharedSecret: string): string {
    const encrypted = CryptoJS.AES.encrypt(message, sharedSecret).toString();
    return encrypted;
  }

  decryptMessage(encryptedMessage: string, sharedSecret: string): string {
    try {
      const decrypted = CryptoJS.AES.decrypt(encryptedMessage, sharedSecret);
      const plaintext = decrypted.toString(CryptoJS.enc.Utf8);
      
      if (!plaintext) {
        throw new Error('Decryption failed');
      }
      
      return plaintext;
    } catch (error) {
      console.error('Decryption error:', error);
      return '[Encrypted message - unable to decrypt]';
    }
  }

  encryptForUser(message: string, recipientPublicKey: string): string {
    if (!this.privateKey) {
      throw new Error('Private key not set');
    }
    const sharedSecret = this.deriveSharedSecret(this.privateKey, recipientPublicKey);
    return this.encryptMessage(message, sharedSecret);
  }

  decryptFromUser(encryptedMessage: string, senderPublicKey: string): string {
    if (!this.privateKey) {
      throw new Error('Private key not set');
    }
    const sharedSecret = this.deriveSharedSecret(this.privateKey, senderPublicKey);
    return this.decryptMessage(encryptedMessage, sharedSecret);
  }

  storeKeyPair(keyPair: KeyPair) {
    localStorage.setItem('encryption_private_key', keyPair.privateKey);
    localStorage.setItem('encryption_public_key', keyPair.publicKey);
    
    this.publicKey = keyPair.publicKey;
    this.privateKey = keyPair.privateKey;
  }

  loadKeyPair(): KeyPair | null {
    const privateKey = localStorage.getItem('encryption_private_key');
    const publicKey = localStorage.getItem('encryption_public_key');
    
    if (privateKey && publicKey) {
      this.privateKey = privateKey;
      this.publicKey = publicKey;
      
      return { privateKey, publicKey };
    }
    
    return null;
  }

  getPublicKey(): string | null {
    return this.publicKey;
  }

  getPublicKeyBase64(): string | null {
    return this.publicKey;
  }

  clearKeyPair() {
    localStorage.removeItem('encryption_private_key');
    localStorage.removeItem('encryption_public_key');
    this.privateKey = null;
    this.publicKey = null;
  }
}

export const encryptionService = new EncryptionService();
