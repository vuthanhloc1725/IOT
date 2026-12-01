USE `iot`;

-- Model LeafAnalysis lưu thẳng tên bệnh (diseaseName) và nhãn gốc của model AI (modelLabel)
-- thay cho khóa ngoại diseaseId -> diseases (danh mục bệnh đã bị lược bỏ).

ALTER TABLE `leafAnalyses`
  ADD COLUMN IF NOT EXISTS `diseaseName` VARCHAR(180) NULL AFTER `capturedAt`,
  ADD COLUMN IF NOT EXISTS `modelLabel` VARCHAR(180) NULL AFTER `diseaseName`;

-- Chuyển dữ liệu cũ: lấy tên tiếng Việt và nhãn model từ bảng diseases.
UPDATE `leafAnalyses` la
JOIN `diseases` d ON d.`id` = la.`diseaseId`
SET la.`diseaseName` = COALESCE(la.`diseaseName`, d.`nameVi`, d.`nameEn`, d.`modelLabel`),
    la.`modelLabel`  = COALESCE(la.`modelLabel`, d.`modelLabel`);

UPDATE `leafAnalyses` SET `diseaseName` = 'Chưa xác định' WHERE `diseaseName` IS NULL;

ALTER TABLE `leafAnalyses` MODIFY `diseaseName` VARCHAR(180) NOT NULL;

-- Tên ràng buộc khác nhau tùy cách tạo bảng (file schema hoặc sequelize.sync).
ALTER TABLE `leafAnalyses` DROP FOREIGN KEY IF EXISTS `fk_leafAnalyses_disease`;
ALTER TABLE `leafAnalyses` DROP FOREIGN KEY IF EXISTS `2`;
ALTER TABLE `leafAnalyses` DROP FOREIGN KEY IF EXISTS `leafAnalyses_ibfk_2`;
ALTER TABLE `leafAnalyses` DROP COLUMN IF EXISTS `diseaseId`;
