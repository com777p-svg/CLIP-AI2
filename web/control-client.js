/**
 * Firebase-backed account client.
 * Wallet writes are intentionally server-only; the browser can never mint coins.
 */
export {
  controlHealth,
  controlSignUp,
  controlSignIn,
  controlSignInWithGoogle,
  controlGetMe,
  controlSignOut,
  controlAnalyzeWithAI,
  controlSubmitCollectiveEditorialFeedback,
  controlGetCollectiveEditorialGuidance,
  controlWithdrawCollectiveEditorialParticipation,
  controlSubmitTrainingVideo,
  controlWithdrawTrainingVideo,
  controlPublishVideoViaUploadPost
} from './firebase-client.js';
