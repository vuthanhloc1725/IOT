// Xóa hẳn thiết bị đã Ngừng sử dụng (DECOMMISSIONED).
// Khóa ngoại trong DB tự xử lý: sensorReadings, deviceCommands, userDevices, cameraTokens,
// leafAnalyses bị xóa theo (CASCADE); alerts giữ lại với deviceId = NULL.
// Phần DB không tự làm: camera_media (liên kết bằng deviceCode, không có FK) và file ảnh trên đĩa / Cloudinary.
const { sequelize, Device, LeafAnalysis, CameraMedia } = require('../models');
const ApiError = require('../utils/apiError');
const cameraMediaStorage = require('./camera-media.storage');
const analysisImageStorage = require('./analysis-image.storage');

exports.purge = async (device) => {
    if (device.lifecycle !== 'DECOMMISSIONED') {
        throw ApiError.conflict('Chỉ xóa được thiết bị ở trạng thái Ngừng sử dụng');
    }
    const [analyses, media] = await Promise.all([
        LeafAnalysis.findAll({ where: { deviceId: device.id }, attributes: ['imagePath', 'cloudinaryPublicId'] }),
        device.type === 'CAMERA'
            ? CameraMedia.findAll({ where: { cameraId: device.deviceCode }, attributes: ['filename'] })
            : [],
    ]);

    await sequelize.transaction(async (transaction) => {
        if (device.type === 'CAMERA') {
            await CameraMedia.destroy({ where: { cameraId: device.deviceCode }, transaction });
        }
        await Device.destroy({ where: { id: device.id }, transaction });
    });

    // Dọn file sau khi DB đã commit; lỗi dọn file không làm hỏng thao tác xóa.
    const cloudIds = analyses.map((a) => a.cloudinaryPublicId).filter(Boolean);
    const cloudinary = cloudIds.length ? require('./cloudinary.service') : null;
    const results = await Promise.allSettled([
        ...media.map((m) => cameraMediaStorage.remove(m.filename)),
        ...analyses.filter((a) => a.imagePath).map((a) => analysisImageStorage.remove(a.imagePath)),
        ...cloudIds.map((id) => cloudinary.deleteImage(id)),
    ]);
    const fileErrors = results.filter((r) => r.status === 'rejected').length;
    if (fileErrors) console.warn(`[device-purge] ${device.deviceCode}: ${fileErrors} file không xóa được`);

    return { id: device.id, deviceCode: device.deviceCode, analyses: analyses.length, media: media.length, fileErrors };
};
