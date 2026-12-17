import type { DriverDocumentType } from "./driver-onboarding.js";

export interface PrivateDocumentUploadIntent {
  objectKey: string;
  uploadUrl: string;
  expiresAt: Date;
}

export interface VerifiedPrivateDocument {
  objectKey: string;
  sha256: string;
  contentType: string;
  sizeBytes: number;
}

export interface PrivateDocumentStorageProvider {
  createUploadIntent(input: {
    ownerUserId: string;
    documentType: DriverDocumentType;
    contentType: string;
    sizeBytes: number;
  }): Promise<PrivateDocumentUploadIntent>;

  verifyUploadedObject(input: {
    ownerUserId: string;
    objectKey: string;
  }): Promise<VerifiedPrivateDocument>;
}
