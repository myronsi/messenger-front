export interface SignupPasskey {
  credentialId: string;
  salt: Uint8Array<ArrayBuffer>;
  prfEnabled: boolean;
  output: Uint8Array<ArrayBuffer> | null;
}

export interface SignupProtection {
  start(key: Uint8Array<ArrayBuffer>): Promise<boolean>;
  passkeySalt(): Uint8Array<ArrayBuffer>;
  addPasskey(passkey: SignupPasskey): Promise<boolean>;
}
