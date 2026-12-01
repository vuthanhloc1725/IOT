const crypto = require('node:crypto');
const { LeafAnalysis } = require('../models');
const ApiError = require('../utils/apiError');
const socket = require('./socket.service');
const audit = require('./audit.service');
const aiPrediction = require('./ai-prediction.service');
const imageStorage = require('./analysis-image.storage');
const env = require('../config/env');

const cloudinaryEnabled = () => Boolean(env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret);
exports.cloudinaryEnabled = cloudinaryEnabled;

// Lưu ảnh đã nhận diện: Cloudinary nếu đã cấu hình, ngược lại lưu đĩa (AI_IMAGE_STORAGE_DIR).
async function storeImage({ buffer, mimeType, cameraId, eventId }) {
  if (cloudinaryEnabled()) {
    const cloudinary = require('./cloudinary.service');
    const uploaded = await cloudinary.uploadImage({ buffer, mimeType, cameraId, eventId });
    return {
      fields: { imageUrl: uploaded.url, cloudinaryPublicId: uploaded.publicId, imagePath: null },
      ref: uploaded.publicId,
      cleanup: () => cloudinary.deleteImage(uploaded.publicId),
    };
  }
  const filename = await imageStorage.save(buffer, mimeType);
  return {
    fields: { imageUrl: null, cloudinaryPublicId: null, imagePath: filename },
    ref: filename,
    cleanup: () => imageStorage.remove(filename),
  };
}

exports.fullInclude = [
  { association: 'device', attributes: ['id', 'deviceCode', 'name', 'location'] },
];

// Luồng Camera: ảnh từ Camera -> gọi AI -> lưu ảnh (Cloudinary hoặc đĩa) -> lưu kết quả AI trong leafAnalyses.
exports.processCameraImage = async ({ camera, eventId, capturedAt: capturedAtInput, image }) => {
  if (!camera || camera.type !== 'CAMERA') throw ApiError.forbidden('Thiết bị gửi dữ liệu không phải CAMERA');

  const existing = await LeafAnalysis.findOne({ where: { eventId } });
  if (existing) {
    if (Number(existing.deviceId) !== Number(camera.id)) {
      throw ApiError.conflict('eventId đã được sử dụng bởi Camera khác');
    }
    const analysis = await LeafAnalysis.findByPk(existing.id, { include: exports.fullInclude });
    return { analysis, duplicate: true, aiResult: null };
  }

  const capturedAt = capturedAtInput ? new Date(capturedAtInput) : new Date();
  if (Number.isNaN(capturedAt.getTime()) || capturedAt.getTime() > Date.now() + 5 * 60 * 1000) {
    throw ApiError.badRequest('metadata.capturedAt không hợp lệ');
  }

  const { actualMime, result: aiResult } = await aiPrediction.predictImage(image);

  const label = aiResult.label;
  const labelVi = aiResult.label_vi;
  const confidence = aiResult.confidence;
  const predictions = aiResult.predictions;

  const diseaseName = labelVi.trim() || label.trim();

  const imageSha256 = crypto.createHash('sha256').update(image.buffer).digest('hex');
  const stored = await storeImage({
    buffer: image.buffer, mimeType: actualMime, cameraId: camera.deviceCode, eventId,
  });

  let analysis;
  try {
    analysis = await LeafAnalysis.create({
      eventId,
      deviceId: camera.id,
      capturedAt,
      diseaseName,
      modelLabel: label.trim(),
      confidence,
      predictions,
      aiResult: {
        label: label.trim(),
        label_vi: labelVi.trim(),
        confidence,
        predictions,
        inference_ms: Number.isFinite(aiResult.inference_ms) ? Math.round(aiResult.inference_ms) : null,
        model_version: typeof aiResult.model_version === 'string' ? aiResult.model_version.slice(0, 50) : null,
      },
      boundingBoxes: null,
      ...stored.fields,
      imageSha256,
      modelVersion: 'external-ai-api',
      inferenceMs: Number.isFinite(aiResult.inference_ms) ? Math.round(aiResult.inference_ms) : null,
    });
  } catch (error) {
    await Promise.resolve().then(stored.cleanup).catch((cleanupError) => {
      console.error('[analysis] image cleanup failed:', cleanupError.message);
    });
    if (error.name === 'SequelizeUniqueConstraintError') {
      const raced = await LeafAnalysis.findOne({ where: { eventId } });
      if (raced && Number(raced.deviceId) === Number(camera.id)) {
        const duplicateAnalysis = await LeafAnalysis.findByPk(raced.id, { include: exports.fullInclude });
        return { analysis: duplicateAnalysis, duplicate: true, aiResult: null };
      }
    }
    throw error;
  }

  const full = await LeafAnalysis.findByPk(analysis.id, { include: exports.fullInclude });
  socket.emitAuthenticated('analysis:new', full);
  await audit.log(null, {
    action: 'analysis.camera_received',
    entityType: 'leafAnalysis',
    entityId: analysis.id,
    detail: {
      cameraId: camera.deviceCode, eventId, imageSha256,
      imageRef: stored.ref, diseaseName,
      confidence, inferenceMs: aiResult.inference_ms,
    },
  });
  return { analysis: full, aiResult, duplicate: false };
};
