import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTrainingUploadRequest, TRAINING_CONSENT_VERSION, MAX_TRAINING_VIDEO_BYTES } from "./training-dataset.js";

const valid = { trainingConsent: true, consentVersion: TRAINING_CONSENT_VERSION, rightsConfirmed: true, contentType: "video/mp4", sizeBytes: 1024 };

test("training intake requires a separate, versioned opt-in", () => {
  assert.throws(() => normalizeTrainingUploadRequest({ ...valid, trainingConsent: false }), /الموافقة/);
  assert.throws(() => normalizeTrainingUploadRequest({ ...valid, consentVersion: "old" }), /الموافقة/);
});
test("training intake requires rights confirmation", () => {
  assert.throws(() => normalizeTrainingUploadRequest({ ...valid, rightsConfirmed: false }), /حقوق/);
});
test("training intake validates media type and bounded size", () => {
  assert.equal(normalizeTrainingUploadRequest(valid).sizeBytes, 1024);
  assert.throws(() => normalizeTrainingUploadRequest({ ...valid, contentType: "application/octet-stream" }), /نوع الفيديو/);
  assert.throws(() => normalizeTrainingUploadRequest({ ...valid, sizeBytes: MAX_TRAINING_VIDEO_BYTES + 1 }), /250/);
});
