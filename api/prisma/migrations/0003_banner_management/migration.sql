-- AlterTable
ALTER TABLE `banners` ADD COLUMN `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    ADD COLUMN `ctaLabel` VARCHAR(80) NULL,
    ADD COLUMN `position` VARCHAR(32) NOT NULL DEFAULT 'HOME_TOP',
    ADD COLUMN `updatedAt` DATETIME(3) NOT NULL;

-- CreateIndex
CREATE INDEX `banners_position_active_sortOrder_idx` ON `banners`(`position`, `active`, `sortOrder`);
