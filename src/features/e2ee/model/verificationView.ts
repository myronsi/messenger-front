import { Qr, QrState, Sas, VerificationMethod, VerificationRequestPhase } from '@matrix-org/matrix-sdk-crypto-wasm';
import type { VerificationRequest } from '@matrix-org/matrix-sdk-crypto-wasm';

export type VerificationStage = 'requested' | 'ready' | 'emoji' | 'qr-show' | 'qr-confirm' | 'qr-scanned' | 'confirmed' | 'done' | 'cancelled';

export interface VerificationView {
  id: string;
  userId: string;
  deviceId: string | null;
  own: boolean;
  weStarted: boolean;
  stage: VerificationStage;
  emoji: { symbol: string; description: string }[] | null;
  qrCode: string | null;
  canShowQr: boolean;
  canScanQr: boolean;
  cancelCode: string | null;
  cancelledByUs: boolean;
}

export const SAS_ONLY = [VerificationMethod.SasV1];
export const SAS_AND_QR = [VerificationMethod.SasV1, VerificationMethod.QrCodeShowV1, VerificationMethod.QrCodeScanV1, VerificationMethod.ReciprocateV1];

export const idOf = (request: VerificationRequest) => `${request.otherUserId.toString()}|${request.flowId}`;

export const sasOf = (request: VerificationRequest) => {
  const verification = request.getVerification();
  return verification instanceof Sas ? verification : null;
};

export const qrOf = (request: VerificationRequest) => {
  const verification = request.getVerification();
  return verification instanceof Qr ? verification : null;
};

export const waiting = (request: VerificationRequest) => [VerificationRequestPhase.Created, VerificationRequestPhase.Requested].includes(request.phase());

const QR_STAGES: Record<QrState, VerificationStage> = {
  [QrState.Created]: 'qr-show',
  [QrState.Scanned]: 'qr-confirm',
  [QrState.Reciprocated]: 'qr-scanned',
  [QrState.Confirmed]: 'confirmed',
  [QrState.Done]: 'done',
  [QrState.Cancelled]: 'cancelled',
};

const stageOf = (request: VerificationRequest, sas: Sas | null, qr: Qr | null): VerificationStage => {
  if (request.isCancelled() || sas?.isCancelled() || qr?.isCancelled()) return 'cancelled';
  if (request.isDone() || sas?.isDone() || qr?.isDone()) return 'done';
  if (qr) return QR_STAGES[qr.state()];
  if (sas?.haveWeConfirmed()) return 'confirmed';
  if (sas?.canBePresented()) return 'emoji';
  return waiting(request) ? 'requested' : 'ready';
};

const offers = (methods: VerificationMethod[] | undefined, method: VerificationMethod) => !!methods?.includes(method);

const modulesOf = (qr: Qr) => {
  const code = qr.toQrCode();
  try {
    return Array.from(code.renderIntoBuffer(), (module) => (module ? '1' : '0')).join('');
  } finally {
    code.free();
  }
};

export const viewOf = (request: VerificationRequest): VerificationView => {
  const sas = sasOf(request);
  const qr = qrOf(request);
  const stage = stageOf(request, sas, qr);
  const ours = request.ourSupportedMethods;
  const theirs = request.theirSupportedMethods;
  const own = request.isSelfVerification();
  const cancel = request.cancelInfo ?? sas?.cancelInfo() ?? qr?.cancelInfo();
  return {
    id: idOf(request),
    userId: request.otherUserId.toString(),
    deviceId: request.otherDeviceId?.toString() ?? null,
    own,
    weStarted: request.weStarted(),
    stage,
    emoji: stage === 'emoji' ? sas?.emoji()?.map((item) => ({ symbol: item.symbol, description: item.description })) ?? null : null,
    qrCode: stage === 'qr-show' && qr ? modulesOf(qr) : null,
    canShowQr: own && offers(ours, VerificationMethod.QrCodeShowV1) && offers(theirs, VerificationMethod.QrCodeScanV1),
    canScanQr: own && offers(ours, VerificationMethod.QrCodeScanV1) && offers(theirs, VerificationMethod.QrCodeShowV1),
    cancelCode: cancel?.cancelCode() ?? null,
    cancelledByUs: !!cancel?.cancelledbyUs(),
  };
};
