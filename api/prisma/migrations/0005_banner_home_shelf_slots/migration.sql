-- AlterTable
ALTER TABLE `banners`
    ADD COLUMN `homeShelfId` VARCHAR(80) NULL,
    ADD COLUMN `shelfPlacement` VARCHAR(16) NULL,
    ADD COLUMN `sizePreset` VARCHAR(24) NULL,
    ADD COLUMN `width` INT NULL,
    ADD COLUMN `height` INT NULL;

-- CreateIndex
CREATE INDEX `banners_position_homeShelfId_shelfPlacement_active_sortOrder_idx`
    ON `banners`(`position`, `homeShelfId`, `shelfPlacement`, `active`, `sortOrder`);
